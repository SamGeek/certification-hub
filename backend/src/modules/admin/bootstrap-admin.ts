import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export function bootstrapTarget(confirmation: string | undefined, rawEmail: string | undefined): string {
  if (confirmation !== 'YES') {
    throw new Error('Set BOOTSTRAP_ADMIN_CONFIRM=YES to explicitly enable this one-time command.');
  }
  const email = rawEmail?.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('BOOTSTRAP_ADMIN_EMAIL must be a valid email address.');
  }
  return email;
}

export async function bootstrapFirstAdmin(tx: Prisma.TransactionClient, email: string): Promise<void> {
  const targetIdentity = await tx.user.findUnique({ where: { email }, select: { id: true } });
  if (!targetIdentity) {
    throw new BadRequestException('The target account must already exist and be email-verified.');
  }

  const role = await tx.role.upsert({
    where: { code: 'ADMIN' },
    create: { code: 'ADMIN', name: 'Administrator' },
    update: {},
  });
  await tx.$queryRaw`SELECT id FROM roles WHERE id = ${role.id}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${targetIdentity.id}::uuid FOR UPDATE`;

  const target = await tx.user.findUnique({ where: { id: targetIdentity.id } });
  if (!target || target.email !== email || target.status !== 'ACTIVE' || !target.emailVerifiedAt || !target.passwordHash) {
    throw new BadRequestException('The target account must be active, email-verified, and have a password.');
  }
  if (await tx.userRole.count({ where: { role: { code: 'ADMIN' } } }) > 0) {
    throw new BadRequestException('An administrator already exists; bootstrap is disabled.');
  }
  if (await tx.auditEvent.findFirst({ where: { action: 'ADMIN_BOOTSTRAPPED' }, select: { id: true } })) {
    throw new BadRequestException('Administrator bootstrap has already been completed.');
  }

  await tx.userRole.create({ data: { userId: target.id, roleId: role.id } });
  await tx.auditEvent.create({
    data: {
      actorUserId: target.id,
      action: 'ADMIN_BOOTSTRAPPED',
      entityType: 'USER_ROLE',
      entityId: target.id,
      metadata: { role: 'ADMIN', targetUserId: target.id },
    },
  });
}
