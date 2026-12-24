import {
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AdminOnlyGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const token = process.env.ADMIN_DEV_TOKEN;
    const operatorEmail = process.env.ADMIN_DEV_OPERATOR_EMAIL?.trim().toLowerCase();
    if (
      process.env.NODE_ENV !== 'development'
      || !token
      || Buffer.byteLength(token) < 32
      || !operatorEmail
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(operatorEmail)
    ) {
      return false;
    }

    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string | string[] | undefined>;
      adminUserId?: string;
    }>();
    const authorization = request.headers.authorization;
    if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) {
      return false;
    }

    const providedToken = authorization.slice('Bearer '.length);
    const expected = Buffer.from(token);
    const provided = Buffer.from(providedToken);
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
      return false;
    }

    try {
      const operatorId = await this.prisma.$transaction(async (tx) => {
        const role = await tx.role.upsert({
          where: { code: 'ADMIN' },
          create: { code: 'ADMIN', name: 'Administrator' },
          update: {},
        });
        const operator = await tx.user.upsert({
          where: { email: operatorEmail },
          create: {
            email: operatorEmail,
            displayName: 'Local development administrator',
            status: 'ACTIVE',
          },
          update: {},
        });
        if (operator.status !== 'ACTIVE') return null;
        await tx.userRole.upsert({
          where: { userId_roleId: { userId: operator.id, roleId: role.id } },
          create: { userId: operator.id, roleId: role.id },
          update: {},
        });
        return operator.id;
      });
      if (!operatorId) return false;
      request.adminUserId = operatorId;
      return true;
    } catch {
      return false;
    }
  }
}
