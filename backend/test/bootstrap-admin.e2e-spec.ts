import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import * as request from 'supertest';
import { bootstrapFirstAdmin } from '../src/modules/admin/bootstrap-admin';
import { AuthMailer } from '../src/modules/auth/auth.mailer';
import { AuthModule } from '../src/modules/auth/auth.module';
import { PrismaModule } from '../src/modules/prisma/prisma.module';
import { PrismaService } from '../src/modules/prisma/prisma.service';

const database = process.env.BOOTSTRAP_TEST_DATABASE_URL;
if (process.env.CI && !database) throw new Error('BOOTSTRAP_TEST_DATABASE_URL must be set in CI');
if (database && new URL(database).pathname !== '/certification_hub_bootstrap_test') {
  throw new Error('BOOTSTRAP_TEST_DATABASE_URL must use the dedicated disposable database named certification_hub_bootstrap_test.');
}
if (database && [process.env.DATABASE_URL, process.env.AUTH_TEST_DATABASE_URL].some(
  (other) => other && new URL(other).pathname === new URL(database).pathname,
)) {
  throw new Error('BOOTSTRAP_TEST_DATABASE_URL must name a different database from DATABASE_URL and AUTH_TEST_DATABASE_URL.');
}
(database ? describe : describe.skip)('first administrator bootstrap with PostgreSQL', () => {
  let app: INestApplication;
  let db: PrismaService;
  const emails = [`${randomUUID()}@example.test`, `${randomUUID()}@example.test`];
  const ids: string[] = [];
  const password = 'correct horse battery staple';
  const run = (email: string) => db.$transaction(
    (tx) => bootstrapFirstAdmin(tx, email),
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  );

  beforeAll(async () => {
    process.env.DATABASE_URL = database;
    process.env.NODE_ENV = 'test';
    const module = await Test.createTestingModule({ imports: [PrismaModule, AuthModule] })
      .overrideProvider(AuthMailer).useValue({ send: jest.fn() })
      .compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    db = module.get(PrismaService);
    await app.init();
    if (await db.userRole.count({ where: { role: { code: 'ADMIN' } } }) ||
        await db.auditEvent.count({ where: { action: 'ADMIN_BOOTSTRAPPED' } })) {
      throw new Error('BOOTSTRAP_TEST_DATABASE_URL must point to a dedicated database without any ADMIN or bootstrap audit.');
    }
    const passwordHash = await argon2.hash(password);
    for (const email of emails) {
      const user = await db.user.create({
        data: { email, passwordHash, status: 'ACTIVE', emailVerifiedAt: new Date() },
      });
      ids.push(user.id);
    }
  });

  afterAll(async () => {
    if (db && ids.length) {
      await db.auditEvent.deleteMany({ where: { action: 'ADMIN_BOOTSTRAPPED', entityId: { in: ids } } });
      await db.user.deleteMany({ where: { id: { in: ids } } });
    }
    if (app) await app.close();
  });

  it('rolls back failures, serializes competing attempts, and grants effective editor permissions', async () => {
    await db.user.update({ where: { id: ids[0] }, data: { status: 'SUSPENDED' } });
    await expect(run(emails[0])).rejects.toThrow(/must be active/);
    await db.user.update({ where: { id: ids[0] }, data: { status: 'ACTIVE', emailVerifiedAt: null } });
    await expect(run(emails[0])).rejects.toThrow(/must be active/);
    await db.user.update({ where: { id: ids[0] }, data: { emailVerifiedAt: new Date(), passwordHash: null } });
    await expect(run(emails[0])).rejects.toThrow(/must be active/);
    await db.user.update({ where: { id: ids[0] }, data: { passwordHash: await argon2.hash(password) } });
    await expect(run(`${randomUUID()}@example.test`)).rejects.toThrow(/must already exist/);
    await expect(db.$transaction(async (tx) => {
      await bootstrapFirstAdmin(tx, emails[0]);
      throw new Error('rollback');
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted })).rejects.toThrow('rollback');
    expect(await db.userRole.count({ where: { userId: { in: ids }, role: { code: 'ADMIN' } } })).toBe(0);
    expect(await db.auditEvent.count({ where: { action: 'ADMIN_BOOTSTRAPPED', entityId: { in: ids } } })).toBe(0);

    const results = await Promise.allSettled(emails.map(run));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const role = await db.userRole.findFirstOrThrow({ where: { userId: { in: ids }, role: { code: 'ADMIN' } } });
    expect(await db.userRole.count({ where: { userId: { in: ids }, role: { code: 'ADMIN' } } })).toBe(1);
    expect(await db.auditEvent.count({ where: { action: 'ADMIN_BOOTSTRAPPED', entityId: { in: ids } } })).toBe(1);

    const email = emails[ids.indexOf(role.userId)];
    const login = await request(app.getHttpServer()).post('/api/auth/login')
      .set('Origin', 'http://localhost:3001').set('X-Requested-With', 'certification-hub')
      .send({ email, password }).expect(200);
    const me = await request(app.getHttpServer()).get('/api/auth/me')
      .set('Cookie', login.headers['set-cookie'] as unknown as string[]).expect(200);
    expect(me.body.roles).toEqual(expect.arrayContaining(['ADMIN', 'CONTENT_EDITOR']));
    expect(me.body.permissions).toEqual(expect.arrayContaining(['admin:access', 'content:edit']));

    await expect(run(email)).rejects.toThrow(/administrator already exists/);
    await db.userRole.delete({ where: { userId_roleId: { userId: role.userId, roleId: role.roleId } } });
    await expect(run(email)).rejects.toThrow(/already been completed/);
    expect(await db.userRole.count({ where: { userId: { in: ids }, role: { code: 'ADMIN' } } })).toBe(0);
  });
});
