import { PrismaClient } from '@prisma/client';

async function main() {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  if (process.env.BOOTSTRAP_ADMIN_CONFIRM !== 'YES') throw new Error('Set BOOTSTRAP_ADMIN_CONFIRM=YES to explicitly enable the one-time bootstrap.');
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('BOOTSTRAP_ADMIN_EMAIL must be a valid email address.');
  const prisma = new PrismaClient();
  try {
    await prisma.$transaction(async (tx) => {
      const existingAdmins = await tx.userRole.count({ where: { role: { code: 'ADMIN' } } });
      if (existingAdmins > 0) throw new Error('An administrator already exists; bootstrap is disabled.');
      const user = await tx.user.findUnique({ where: { email } });
      if (!user || user.status !== 'ACTIVE' || !user.emailVerifiedAt || !user.passwordHash) {
        throw new Error('The target must be an existing active, email-verified account with a password. Register and verify it first.');
      }
      const role = await tx.role.upsert({ where: { code: 'ADMIN' }, create: { code: 'ADMIN', name: 'Administrator' }, update: {} });
      await tx.$queryRaw`SELECT id FROM roles WHERE id = ${role.id}::uuid FOR UPDATE`;
      await tx.userRole.create({ data: { userId: user.id, roleId: role.id } });
      await tx.auditEvent.create({ data: { actorUserId: user.id, action: 'ADMIN_BOOTSTRAPPED', entityType: 'USER', entityId: user.id, metadata: { email } } });
    });
    process.stdout.write(`Administrator bootstrapped for ${email}. Remove BOOTSTRAP_ADMIN_CONFIRM from the environment.\n`);
  } finally { await prisma.$disconnect(); }
}
void main().catch((error: unknown) => { process.stderr.write(`${error instanceof Error ? error.message : 'Bootstrap failed'}\n`); process.exitCode = 1; });
