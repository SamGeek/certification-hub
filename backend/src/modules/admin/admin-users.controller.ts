import { BadRequestException, Controller, Delete, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards, Req } from '@nestjs/common';
import { RoleCode } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CsrfGuard, Roles, RolesGuard, SessionAuthGuard, AuthenticatedRequest } from '../auth/authz';

@Controller('admin/users')
@UseGuards(SessionAuthGuard, RolesGuard, CsrfGuard)
@Roles('ADMIN')
export class AdminUsersController {
  constructor(private readonly prisma: PrismaService) {}

  @Post(':userId/roles/:role')
  async grant(@Param('userId', new ParseUUIDPipe()) userId: string, @Param('role') role: string, @Req() req: AuthenticatedRequest) {
    return this.changeRole(userId, role, req, true);
  }

  @Delete(':userId/roles/:role')
  async revoke(@Param('userId', new ParseUUIDPipe()) userId: string, @Param('role') role: string, @Req() req: AuthenticatedRequest) {
    return this.changeRole(userId, role, req, false);
  }

  private async changeRole(userId: string, rawRole: string, req: AuthenticatedRequest, grant: boolean) {
    if (rawRole !== 'CONTENT_EDITOR' && rawRole !== 'ADMIN') throw new BadRequestException('Unsupported role');
    const role = rawRole as RoleCode;
    return this.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({ where: { id: userId }, select: { id: true, status: true, emailVerifiedAt: true } });
      if (!target) throw new NotFoundException('User not found');
      if (target.status !== 'ACTIVE' || !target.emailVerifiedAt) throw new BadRequestException('Target account must be active and verified');
      const roleRecord = await tx.role.upsert({ where: { code: role }, create: { code: role, name: role === 'ADMIN' ? 'Administrator' : 'Content editor' }, update: {} });
      await tx.$queryRaw`SELECT id FROM roles WHERE id = ${roleRecord.id}::uuid FOR UPDATE`;
      if (grant) {
        await tx.userRole.upsert({ where: { userId_roleId: { userId, roleId: roleRecord.id } }, create: { userId, roleId: roleRecord.id }, update: {} });
      } else {
        if (role === 'ADMIN') {
          const count = await tx.userRole.count({ where: { roleId: roleRecord.id } });
          if (count <= 1) throw new BadRequestException('Cannot revoke the last administrator');
        }
        await tx.userRole.deleteMany({ where: { userId, roleId: roleRecord.id } });
      }
      await tx.auditEvent.create({ data: {
        actorUserId: req.authUserId,
        action: grant ? 'ROLE_GRANTED' : 'ROLE_REVOKED',
        entityType: 'USER_ROLE',
        entityId: userId,
        metadata: { role, targetUserId: userId },
      } });
      return { userId, role, granted: grant };
    });
  }
}
