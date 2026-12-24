import { CanActivate, ExecutionContext, ForbiddenException, HttpException, Injectable } from '@nestjs/common';
import { Request } from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const randomToken = (): string => randomBytes(32).toString('base64url');
export const digest = (token: string): string => createHash('sha256').update(token).digest('hex');
export const equal = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

export function cookie(req: Request, name: string): string | undefined {
  const values = (req.headers.cookie ?? '').split(';').map((part) => part.trim()).filter((part) => part.startsWith(`${name}=`));
  return values.length === 1 ? values[0].slice(name.length + 1) : undefined;
}

@Injectable()
export class AuthRequestGuard implements CanActivate {
  private readonly attempts = new Map<string, { count: number; until: number }>();

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const allowed = (process.env.CORS_ORIGINS ?? 'http://localhost:3001').split(',').map((v) => v.trim()).filter(Boolean);
    if (!req.headers.origin || !allowed.includes(req.headers.origin) || req.get('X-Requested-With') !== 'certification-hub') {
      throw new ForbiddenException('Invalid request origin');
    }
    const now = Date.now();
    for (const [key, value] of this.attempts) if (value.until <= now) this.attempts.delete(key);
    const key = `${req.ip}:${String(req.route?.path ?? req.path).toLowerCase()}`;
    let entry = this.attempts.get(key);
    if (!entry) {
      if (this.attempts.size >= 10000) throw new HttpException('Too many requests', 429);
      entry = { count: 0, until: now + 15 * 60 * 1000 };
      this.attempts.set(key, entry);
    }
    if (++entry.count > 20) throw new HttpException('Too many requests', 429);
    return true;
  }
}
