import { BadRequestException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { AuthTokenType, Prisma, RoleCode } from '@prisma/client';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service';
import { AuthMailer } from './auth.mailer';
import { digest, equal, randomToken } from './auth.security';
import { LoginDto, RegisterDto } from './auth.dto';

const options = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
const tokenLife = 60 * 60 * 1000;
const verificationLife = 24 * tokenLife;
const generic = { message: 'If eligible, you will receive an email.' };

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly dummyHash = argon2.hash(randomToken(), options);
  constructor(private readonly prisma: PrismaService, private readonly mailer: AuthMailer) {}

  private async lock(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
  }

  private async issue(tx: Prisma.TransactionClient, userId: string, type: AuthTokenType): Promise<string> {
    const token = randomToken();
    await tx.authToken.deleteMany({ where: { userId, type } });
    await tx.authToken.create({ data: { userId, type, tokenHash: digest(token), expiresAt: new Date(Date.now() + (type === 'VERIFY_EMAIL' ? verificationLife : tokenLife)) } });
    return token;
  }

  private async deliver(email: string, type: 'verify-email' | 'reset-password', token: string): Promise<void> {
    await this.mailer.send(email, type, token);
  }

  private logDeliveryFailure(error: unknown, type: 'verify-email' | 'reset-password', email: string, token: string): void {
    const details = error instanceof Error ? error : new Error('Unknown delivery error');
    const code = typeof (error as { code?: unknown } | null)?.code === 'string'
      ? (error as { code: string }).code
      : '';
    const knownCodes = new Set([
      'EAUTH', 'ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'ENOTFOUND', 'ECONNREFUSED',
      'EENVELOPE', 'EMESSAGE', 'EPIPE', 'EAI_AGAIN', 'EHOSTUNREACH', 'EACCES',
      'ENOENT', 'EEXIST', 'ENOTDIR', 'EINVAL',
    ]);
    const knownErrorNames = new Set(['Error', 'TypeError', 'RangeError', 'URIError', 'SyntaxError']);
    const category = knownCodes.has(code)
      ? code
      : knownErrorNames.has(details.name) ? details.name : 'DeliveryError';
    let smtpUsername: string | undefined;
    let smtpPassword: string | undefined;
    try {
      const smtp = process.env.SMTP_URL ? new URL(process.env.SMTP_URL) : undefined;
      smtpUsername = smtp?.username;
      smtpPassword = smtp?.password;
    } catch {
      smtpUsername = undefined;
      smtpPassword = undefined;
    }
    const secrets = [
      token,
      email,
      process.env.SMTP_URL,
      process.env.SMTP_FROM,
      smtpUsername,
      smtpPassword,
    ].filter((value): value is string => !!value && value.length >= 3);
    const sanitize = (value: string) => {
      let safe = value;
      for (const secret of secrets) {
        safe = safe.replaceAll(secret, '[redacted]');
        let decoded = secret;
        try {
          decoded = decodeURIComponent(secret);
        } catch {
          decoded = secret;
        }
        if (decoded !== secret) safe = safe.replaceAll(decoded, '[redacted]');
      }
      return safe
        .replace(/(?:https?|smtps?):\/\/[^\s"'<>]+/gi, '[redacted-url]')
        .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[redacted-email]')
        .replace(/\b(password|passwd|pass|token|authorization|username|user|credentials?)\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]')
        .replace(/[\r\n\t]+/g, ' ')
        .slice(0, 1000);
    };
    const message = sanitize(details.message || 'No error message');
    const stack = details.stack ? sanitize(details.stack) : undefined;
    this.logger.error(JSON.stringify({ category, type, message, ...(stack ? { stack } : {}) }));
  }

  private queueDelivery(email: string, type: 'verify-email' | 'reset-password', token: string): void {
    void this.deliver(email, type, token).catch((error: unknown) => {
      this.logDeliveryFailure(error, type, email, token);
    });
  }

  async register(dto: RegisterDto): Promise<typeof generic> {
    const passwordHash = await argon2.hash(dto.password, options);
    try {
      const token = await this.prisma.$transaction(async (tx) => {
        const role = await tx.role.upsert({ where: { code: 'USER' }, create: { code: 'USER', name: 'User' }, update: {} });
        const user = await tx.user.create({ data: { email: dto.email, displayName: dto.displayName.trim(), passwordHash, roles: { create: { roleId: role.id } } } });
        return this.issue(tx, user.id, 'VERIFY_EMAIL');
      });
      this.queueDelivery(dto.email, 'verify-email', token);
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
    }
    return generic;
  }

  async requestToken(email: string, type: AuthTokenType): Promise<typeof generic> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user) {
      const token = await this.prisma.$transaction(async (tx) => {
        await this.lock(tx, user.id);
        const current = await tx.user.findUnique({ where: { id: user.id } });
        const eligible = type === 'VERIFY_EMAIL'
          ? current?.status === 'PENDING_VERIFICATION' && !current.emailVerifiedAt && !!current.passwordHash
          : current?.status === 'ACTIVE' && !!current.emailVerifiedAt && !!current.passwordHash;
        return eligible ? this.issue(tx, user.id, type) : null;
      });
      if (token) this.queueDelivery(email, type === 'VERIFY_EMAIL' ? 'verify-email' : 'reset-password', token);
    }
    return generic;
  }

  async consume(token: string, type: AuthTokenType, password?: string): Promise<void> {
    const passwordHash = password === undefined ? undefined : await argon2.hash(password, options);
    const found = await this.prisma.authToken.findUnique({ where: { tokenHash: digest(token) } });
    if (!found || found.type !== type) throw new BadRequestException('Invalid or expired token');
    const success = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, found.userId);
      const user = await tx.user.findUnique({ where: { id: found.userId } });
      const eligible = type === 'VERIFY_EMAIL'
        ? user?.status === 'PENDING_VERIFICATION' && !user.emailVerifiedAt && !!user.passwordHash
        : user?.status === 'ACTIVE' && !!user.emailVerifiedAt && !!user.passwordHash;
      if (!eligible) return false;
      const consumed = await tx.authToken.deleteMany({ where: { id: found.id, type, expiresAt: { gt: new Date() } } });
      if (consumed.count !== 1) return false;
      if (type === 'VERIFY_EMAIL') {
        await tx.user.update({ where: { id: found.userId }, data: { status: 'ACTIVE', emailVerifiedAt: new Date() } });
      } else {
        await tx.user.update({ where: { id: found.userId }, data: { passwordHash } });
        await tx.userSession.deleteMany({ where: { userId: found.userId } });
        await tx.authToken.deleteMany({ where: { userId: found.userId, type: 'PASSWORD_RESET' } });
      }
      return true;
    });
    if (!success) throw new BadRequestException('Invalid or expired token');
  }

  sessionLifetime(): number {
    const seconds = Number(process.env.AUTH_SESSION_TTL_SECONDS ?? 604800);
    if (!Number.isInteger(seconds) || seconds < 300 || seconds > 2592000) throw new Error('Invalid AUTH_SESSION_TTL_SECONDS');
    return seconds * 1000;
  }

  async login(dto: LoginDto): Promise<{ session: string; csrf: string; expires: Date }> {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (!user) {
      await argon2.verify(await this.dummyHash, dto.password);
      throw new UnauthorizedException('Invalid credentials');
    }
    const result = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, user.id);
      const current = await tx.user.findUnique({ where: { id: user.id } });
      const matches = await argon2.verify(current?.passwordHash ?? await this.dummyHash, dto.password).catch(() => false);
      if (!matches || current?.status !== 'ACTIVE' || !current.emailVerifiedAt || !current.passwordHash) return null;
      const session = randomToken();
      const csrf = randomToken();
      const expires = new Date(Date.now() + this.sessionLifetime());
      await tx.userSession.create({ data: { userId: current.id, tokenHash: digest(session), csrfHash: digest(csrf), expiresAt: expires } });
      return { session, csrf, expires };
    });
    if (!result) throw new UnauthorizedException('Invalid credentials');
    return result;
  }

  async session(token?: string) {
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new UnauthorizedException();
    const session = await this.prisma.userSession.findUnique({ where: { tokenHash: digest(token) }, include: { user: { include: { roles: { include: { role: true } } } } } });
    if (!session || session.expiresAt <= new Date() || session.user.status !== 'ACTIVE' || !session.user.emailVerifiedAt) throw new UnauthorizedException();
    return session;
  }

  async me(token?: string) {
    const { user } = await this.session(token);
    const roles = new Set<RoleCode>(user.roles.map((item) => item.role.code));
    if (roles.has('ADMIN')) roles.add('CONTENT_EDITOR');
    const permissions = ['account:read'];
    if (roles.has('CONTENT_EDITOR')) permissions.push('content:edit');
    if (roles.has('ADMIN')) permissions.push('admin:access');
    return { id: user.id, email: user.email, displayName: user.displayName, roles: [...roles], permissions };
  }

  async logout(token: string | undefined, csrf: string | undefined): Promise<void> {
    const session = await this.session(token);
    if (!csrf || !equal(digest(csrf), session.csrfHash)) throw new UnauthorizedException();
    await this.prisma.userSession.deleteMany({ where: { id: session.id } });
  }
}
