import { Prisma, PrismaClient } from '@prisma/client';
import { bootstrapFirstAdmin, bootstrapTarget } from './bootstrap-admin';

export async function main(): Promise<void> {
  const email = bootstrapTarget(process.env.BOOTSTRAP_ADMIN_CONFIRM, process.env.BOOTSTRAP_ADMIN_EMAIL);
  const prisma = new PrismaClient();
  try {
    await prisma.$transaction(
      (tx) => bootstrapFirstAdmin(tx, email),
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    process.stdout.write('Administrator bootstrap completed.\n');
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : 'Bootstrap failed'}\n`);
    process.exitCode = 1;
  });
}
