import {
  BadRequestException,
  Controller,
  Delete,
  ForbiddenException,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { RoleCode } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedRequest, CsrfGuard, Roles, RolesGuard, SessionAuthGuard } from '../auth/authz';

@Controller('admin/users')
@UseGuards(SessionAuthGuard, RolesGuard, CsrfGuard)
@Roles('ADMIN')
export class AdminUsersController {
  constructor(private readonly prisma: PrismaService) {}

  @Post(':userId/roles/:role')
  grant(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Param('role') role: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.changeRole(userId, role, request, true);
  }

  @Delete(':userId/roles/:role')
  revoke(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Param('role') role: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.changeRole(userId, role, request, false);
  }

  private async changeRole(
    userId: string,
    rawRole: string,
    request: AuthenticatedRequest,
    grant: boolean,
  ) {
    if (rawRole !== 'CONTENT_EDITOR' && rawRole !== 'ADMIN') {
      throw new BadRequestException('Unsupported role');
    }
    const actorUserId = request.authUserId;
    if (!actorUserId) throw new BadRequestException('Authenticated actor is unavailable');
    const role = rawRole as RoleCode;

    return this.prisma.$transaction(async (tx) => {
      const adminRole = await tx.role.findUnique({ where: { code: 'ADMIN' }, select: { id: true } });
      if (!adminRole) throw new ForbiddenException('Administrator role is unavailable');
      await tx.$queryRaw`SELECT id FROM roles WHERE id = ${adminRole.id}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${actorUserId}::uuid FOR UPDATE`;
      const actor = await tx.user.findUnique({
        where: { id: actorUserId },
        select: { status: true, emailVerifiedAt: true },
      });
      const actorRole = await tx.userRole.findUnique({
        where: { userId_roleId: { userId: actorUserId, roleId: adminRole.id } },
      });
      if (!actor || actor.status !== 'ACTIVE' || !actor.emailVerifiedAt || !actorRole) {
        throw new ForbiddenException('Administrator access is no longer available');
      }

      const roleRecord = role === 'ADMIN'
        ? adminRole
        : await tx.role.upsert({
          where: { code: role },
          create: { code: role, name: 'Content editor' },
          update: {},
        });
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const target = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, status: true, emailVerifiedAt: true },
      });
      if (!target) throw new NotFoundException('User not found');
      if (grant && (target.status !== 'ACTIVE' || !target.emailVerifiedAt)) {
        throw new BadRequestException('Target account must be active and verified');
      }

      const current = await tx.userRole.findUnique({
        where: { userId_roleId: { userId, roleId: roleRecord.id } },
      });
      let changed = false;
      if (grant && !current) {
        await tx.userRole.create({ data: { userId, roleId: roleRecord.id } });
        changed = true;
      } else if (!grant && current) {
        if (role === 'ADMIN') {
          const adminCount = await tx.userRole.count({ where: { roleId: roleRecord.id } });
          if (adminCount <= 1) throw new BadRequestException('Cannot revoke the last administrator');
        }
        await tx.userRole.delete({ where: { userId_roleId: { userId, roleId: roleRecord.id } } });
        changed = true;
      }

      if (changed) {
        await tx.auditEvent.create({
          data: {
            actorUserId,
            action: grant ? 'ROLE_GRANTED' : 'ROLE_REVOKED',
            entityType: 'USER_ROLE',
            entityId: userId,
            metadata: { role, targetUserId: userId },
          },
        });
      }
      return { userId, role, granted: grant };
    });
  }
}
