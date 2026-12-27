import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/modules/prisma/prisma.service';
import { PrismaModule } from '../src/modules/prisma/prisma.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { AuthMailer } from '../src/modules/auth/auth.mailer';
import { AdminModule } from '../src/modules/admin/admin.module';
import { CertificationsModule } from '../src/modules/certifications/certifications.module';

const database = process.env.AUTH_TEST_DATABASE_URL;
if (process.env.CI && !database) throw new Error('AUTH_TEST_DATABASE_URL must be set in CI');
(database ? describe : describe.skip)('identity with PostgreSQL', () => {
  let app: INestApplication;
  let db: PrismaService;
  let email: string;
  let additionalEmails: string[];
  let messages: { email: string; type: string; token: string }[];
  const password = 'correct horse battery staple';
  const origin = 'http://localhost:3001';
  const post = (path: string) => request(app.getHttpServer()).post(`/api/auth/${path}`).set('Origin', origin).set('X-Requested-With', 'certification-hub');
  const sent = (type: string) => messages.filter((m) => m.type === type).at(-1)!.token;

  beforeAll(async () => {
    process.env.DATABASE_URL = database;
    process.env.NODE_ENV = 'test';
    messages = [];
    const module = await Test.createTestingModule({ imports: [PrismaModule, AuthModule, AdminModule, CertificationsModule] })
      .overrideProvider(AuthMailer).useValue({ send: async (recipient: string, type: string, token: string) => { messages.push({ email: recipient, type, token }); } })
      .compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    db = module.get(PrismaService);
    await app.init();
    if (await db.userRole.count({ where: { role: { code: 'ADMIN' } } })) {
      throw new Error('AUTH_TEST_DATABASE_URL must point to a dedicated database without ADMIN assignments.');
    }
  });
  beforeEach(() => { email = `${randomUUID()}@example.test`; additionalEmails = []; messages = []; });
  afterEach(async () => {
    const users = await db.user.findMany({ where: { email: { in: [email, ...additionalEmails] } }, select: { id: true } });
    await db.auditEvent.deleteMany({ where: { entityType: 'USER_ROLE', entityId: { in: users.map((user) => user.id) } } });
    await db.user.deleteMany({ where: { id: { in: users.map((user) => user.id) } } });
  });
  afterAll(async () => { await app.close(); });

  async function registerAndVerify() {
    await post('register').send({ email, displayName: 'Test User', password }).expect(200);
    const token = sent('verify-email');
    await post('verify-email').send({ token }).expect(200);
    return token;
  }
  async function login() {
    const response = await post('login').send({ email, password }).expect(200);
    return { cookies: response.headers['set-cookie'] as unknown as string[], csrf: response.body.csrfToken as string };
  }

  it('normalizes, hashes, keeps generic duplicate responses, and forbids privilege fields', async () => {
    const one = await post('register').send({ email: ` ${email.toUpperCase()} `, displayName: '  Test  ', password }).expect(200);
    const two = await post('register').send({ email, displayName: 'Test', password }).expect(200);
    expect(one.body).toEqual(two.body);
    expect(messages).toHaveLength(1);
    const user = await db.user.findUniqueOrThrow({ where: { email }, include: { roles: { include: { role: true } } } });
    expect(user.status).toBe('PENDING_VERIFICATION');
    expect(user.displayName).toBe('Test');
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user.roles.map((r) => r.role.code)).toEqual(['USER']);
    const storedToken = await db.authToken.findFirstOrThrow({ where: { userId: user.id } });
    expect(storedToken.tokenHash).not.toContain(sent('verify-email'));
    await post('register').send({ email, displayName: 'Test', password, role: 'ADMIN' }).expect(400);
    await post('register').send({ email, displayName: '  ', password }).expect(400);
    await post('login').send({ email, password }).expect(401);
  });

  it('enforces expiry, single use and account state for verification', async () => {
    await post('register').send({ email, displayName: 'Test', password }).expect(200);
    const first = sent('verify-email');
    await db.authToken.updateMany({ where: { user: { email } }, data: { expiresAt: new Date(0) } });
    await post('verify-email').send({ token: first }).expect(400);
    await post('resend-verification').send({ email }).expect(200);
    const second = sent('verify-email');
    await db.user.update({ where: { email }, data: { status: 'SUSPENDED' } });
    await post('verify-email').send({ token: second }).expect(400);
    await db.user.update({ where: { email }, data: { status: 'PENDING_VERIFICATION' } });
    const results = await Promise.all([post('verify-email').send({ token: second }), post('verify-email').send({ token: second })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  });

  it('sets secure cookies, protects logout, revokes sessions and computes roles', async () => {
    await registerAndVerify();
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    const role = await db.role.upsert({ where: { code: 'ADMIN' }, create: { code: 'ADMIN', name: 'Admin' }, update: {} });
    await db.userRole.create({ data: { userId: user.id, roleId: role.id } });
    const { cookies, csrf } = await login();
    expect(cookies).toHaveLength(2);
    for (const cookie of cookies) {
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/Secure/);
      expect(cookie).toMatch(/SameSite=Lax/);
      expect(cookie).toMatch(/Path=\/(?:;|$)/);
      expect(cookie).toMatch(/Expires=/);
    }
    const storedSession = await db.userSession.findFirstOrThrow({ where: { userId: user.id } });
    expect(storedSession.tokenHash).not.toContain(cookies[0].split(';')[0].split('=')[1]);
    const me = await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', cookies).expect(200);
    expect(me.body.csrfToken).toBe(csrf);
    expect(me.body.roles).toEqual(expect.arrayContaining(['USER', 'ADMIN', 'CONTENT_EDITOR']));
    expect(me.body.permissions).toContain('content:edit');
    expect(me.body.passwordHash).toBeUndefined();
    await post('logout').set('Cookie', cookies).expect(401);
    await request(app.getHttpServer()).post('/api/auth/logout').set('Origin', 'http://localhost:3002').set('X-Requested-With', 'certification-hub').set('X-CSRF-Token', csrf).set('Cookie', cookies).expect(403);
    const logout = await post('logout').set('Cookie', cookies).set('X-CSRF-Token', csrf).expect(200);
    for (const cookie of logout.headers['set-cookie'] as unknown as string[]) {
      expect(cookie).toMatch(/Path=\/(?:;|$)/);
      expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970/);
    }
    await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', cookies).expect(401);
    const next = await login();
    await db.userSession.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(0) } });
    await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', next.cookies).expect(401);
  });

  it('atomically resets once and revokes concurrent old-password logins', async () => {
    await registerAndVerify();
    const { cookies } = await login();
    await post('forgot-password').send({ email }).expect(200);
    const token = sent('reset-password');
    const [reset] = await Promise.all([
      post('reset-password').send({ token, password: 'new long password 123' }),
      post('login').send({ email, password }),
    ]);
    expect(reset.status).toBe(200);
    expect(await db.userSession.count({ where: { user: { email } } })).toBe(0);
    await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', cookies).expect(401);
    await post('reset-password').send({ token, password: 'another password 123' }).expect(400);
    await post('login').send({ email, password }).expect(401);
    await post('login').send({ email, password: 'new long password 123' }).expect(200);
    await db.user.update({ where: { email }, data: { status: 'DELETED' } });
    await post('login').send({ email, password: 'new long password 123' }).expect(401);
  });

  it('consumes reset tokens once under concurrent requests', async () => {
    await registerAndVerify();
    await post('forgot-password').send({ email }).expect(200);
    const token = sent('reset-password');
    const responses = await Promise.all([
      post('reset-password').send({ token, password: 'replacement password 111' }),
      post('reset-password').send({ token, password: 'replacement password 222' }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 400]);
  });

  it('does not allow expired or suspended reset tokens and limits editor privileges', async () => {
    await registerAndVerify();
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    const role = await db.role.upsert({ where: { code: 'CONTENT_EDITOR' }, create: { code: 'CONTENT_EDITOR', name: 'Editor' }, update: {} });
    await db.userRole.create({ data: { userId: user.id, roleId: role.id } });
    const { cookies } = await login();
    const me = await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', cookies).expect(200);
    expect(me.body.roles).toContain('CONTENT_EDITOR');
    expect(me.body.roles).not.toContain('ADMIN');
    const existing = await post('forgot-password').send({ email }).expect(200);
    const missing = await post('forgot-password').send({ email: `missing-${email}` }).expect(200);
    expect(existing.body).toEqual(missing.body);
    const expired = sent('reset-password');
    await db.authToken.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(0) } });
    await post('reset-password').send({ token: expired, password: 'another password 123' }).expect(400);
    await post('forgot-password').send({ email }).expect(200);
    const active = sent('reset-password');
    await db.user.update({ where: { email }, data: { status: 'SUSPENDED' } });
    await post('reset-password').send({ token: active, password: 'another password 123' }).expect(400);
    await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', cookies).expect(401);
  });

  it('does not allow passwordless accounts to request recovery tokens', async () => {
    await db.user.create({ data: { email, status: 'ACTIVE' } });
    await post('resend-verification').send({ email }).expect(200);
    await db.user.update({ where: { email }, data: { emailVerifiedAt: new Date() } });
    await post('forgot-password').send({ email }).expect(200);
    await post('login').send({ email, password }).expect(401);
    expect(await db.authToken.count({ where: { user: { email } } })).toBe(0);
    expect(messages).toHaveLength(0);
  });

  it('limits role changes to ADMIN, audits changes and protects the last administrator', async () => {
    await registerAndVerify();
    const actor = await db.user.findUniqueOrThrow({ where: { email } });
    const adminRole = await db.role.upsert({ where: { code: 'ADMIN' }, create: { code: 'ADMIN', name: 'Admin' }, update: {} });
    await db.userRole.create({ data: { userId: actor.id, roleId: adminRole.id } });

    const targetEmail = `${randomUUID()}@example.test`;
    additionalEmails.push(targetEmail);
    await post('register').send({ email: targetEmail, displayName: 'Target User', password }).expect(200);
    await post('verify-email').send({ token: messages.find((message) => message.email === targetEmail)!.token }).expect(200);
    const target = await db.user.findUniqueOrThrow({ where: { email: targetEmail } });
    const actorSession = await login();
    const adminRequest = (
      method: 'post' | 'delete',
      userId: string,
      role: string,
      cookies: string[],
      csrf?: string,
      requestOrigin = origin,
    ) => {
      const call = request(app.getHttpServer())[method](`/api/admin/users/${userId}/roles/${role}`)
        .set('Origin', requestOrigin)
        .set('X-Requested-With', 'certification-hub')
        .set('Cookie', cookies);
      return csrf ? call.set('X-CSRF-Token', csrf) : call;
    };

    await adminRequest('post', target.id, 'CONTENT_EDITOR', actorSession.cookies).expect(401);
    await adminRequest('post', target.id, 'CONTENT_EDITOR', actorSession.cookies, actorSession.csrf, 'http://localhost:3002').expect(403);
    await adminRequest('post', target.id, 'CONTENT_EDITOR', actorSession.cookies, actorSession.csrf).expect(201);
    const editor = await loginAs(targetEmail);
    const persistedEditor = await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', editor.cookies).expect(200);
    expect(persistedEditor.body.roles).toContain('CONTENT_EDITOR');
    expect(persistedEditor.body.roles).not.toContain('ADMIN');
    await adminRequest('post', target.id, 'ADMIN', editor.cookies, editor.csrf).expect(403);
    await adminRequest('post', target.id, 'ADMIN', actorSession.cookies, actorSession.csrf).expect(201);
    const promotedSession = await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', editor.cookies).expect(200);
    expect(promotedSession.body.roles).toEqual(expect.arrayContaining(['ADMIN', 'CONTENT_EDITOR']));
    await adminRequest('post', target.id, 'CONTENT_EDITOR', editor.cookies, editor.csrf).expect(201);
    const revocations = await Promise.all([
      adminRequest('delete', target.id, 'ADMIN', actorSession.cookies, actorSession.csrf),
      adminRequest('delete', actor.id, 'ADMIN', actorSession.cookies, actorSession.csrf),
    ]);
    expect(revocations.filter((response) => response.status === 200)).toHaveLength(1);
    expect(revocations.some((response) => response.status === 400 || response.status === 403)).toBe(true);
    expect(await db.userRole.count({ where: { role: { code: 'ADMIN' } } })).toBe(1);
    const remaining = await db.userRole.findFirstOrThrow({ where: { role: { code: 'ADMIN' } } });
    const remainingSession = remaining.userId === actor.id ? actorSession : editor;
    await adminRequest('delete', remaining.userId, 'ADMIN', remainingSession.cookies, remainingSession.csrf).expect(400);
    expect(await db.userRole.count({ where: { role: { code: 'ADMIN' } } })).toBe(1);

    const audit = await db.auditEvent.findMany({
      where: { entityId: { in: [target.id, actor.id] }, entityType: 'USER_ROLE' },
    });
    expect(audit.map((event) => event.action).sort()).toEqual(['ROLE_GRANTED', 'ROLE_GRANTED', 'ROLE_REVOKED']);
    expect(audit.every((event) => event.actorUserId === actor.id)).toBe(true);
  });

  async function loginAs(accountEmail: string) {
    const response = await post('login').send({ email: accountEmail, password }).expect(200);
    return {
      cookies: response.headers['set-cookie'] as unknown as string[],
      csrf: response.body.csrfToken as string,
    };
  }

  it('enforces persisted roles and session-bound CSRF on real certification writes', async () => {
    await registerAndVerify();
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    const adminRole = await db.role.upsert({ where: { code: 'ADMIN' }, create: { code: 'ADMIN', name: 'Admin' }, update: {} });
    await db.userRole.create({ data: { userId: user.id, roleId: adminRole.id } });
    const admin = await login();
    const targetEmail = `${randomUUID()}@example.test`;
    additionalEmails.push(targetEmail);
    await post('register').send({ email: targetEmail, displayName: 'Target', password }).expect(200);
    await post('verify-email').send({ token: messages.find((message) => message.email === targetEmail)!.token }).expect(200);
    const target = await db.user.findUniqueOrThrow({ where: { email: targetEmail } });
    const targetSession = await loginAs(targetEmail);
    const provider = await db.certificationProvider.create({ data: { code: randomUUID(), name: 'Integration test' } });
    const slug = `integration-${randomUUID()}`;
    const create = (cookies: string[], csrf?: string, code = 'TEST') => {
      const call = request(app.getHttpServer()).post('/api/certifications')
        .set('Origin', origin).set('X-Requested-With', 'certification-hub').set('Cookie', cookies)
        .send({ providerId: provider.id, code, slug: code === 'TEST' ? slug : `${slug}-admin`, name: 'Integration test', freeQuestionQuota: 10 });
      return csrf ? call.set('X-CSRF-Token', csrf) : call;
    };
    const role = (method: 'post' | 'delete') => request(app.getHttpServer())[method](`/api/admin/users/${target.id}/roles/CONTENT_EDITOR`)
      .set('Origin', origin).set('X-Requested-With', 'certification-hub')
      .set('Cookie', admin.cookies).set('X-CSRF-Token', admin.csrf);
    try {
      await create(targetSession.cookies, targetSession.csrf).expect(403);
      await create(admin.cookies, admin.csrf, 'ADMIN').expect(201);
      await role('post').expect(201);
      expect(await db.userRole.count({ where: { userId: target.id, role: { code: 'CONTENT_EDITOR' } } })).toBe(1);
      await create(targetSession.cookies).expect(401);
      await create(targetSession.cookies, admin.csrf).expect(401);
      expect(await db.certification.count({ where: { slug } })).toBe(0);
      await create(targetSession.cookies, targetSession.csrf).expect(201);
      expect(await db.certification.count({ where: { slug } })).toBe(1);
      await role('delete').expect(200);
      expect(await db.userRole.count({ where: { userId: target.id, role: { code: 'CONTENT_EDITOR' } } })).toBe(0);
      await create(targetSession.cookies, targetSession.csrf).expect(403);
      await post('logout').set('Cookie', admin.cookies).set('X-CSRF-Token', admin.csrf).expect(200);
      await create(admin.cookies, admin.csrf).expect(401);
    } finally {
      await db.certification.deleteMany({ where: { providerId: provider.id } });
      await db.certificationProvider.delete({ where: { id: provider.id } });
    }
  });

  it('rate limits repeated requests regardless of account existence', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) statuses.push((await post('forgot-password').send({ email })).status);
    expect(statuses).toContain(429);
  });
});
