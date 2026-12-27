import { INestApplication, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { digest } from '../src/modules/auth/auth.security';
import { AuthService } from '../src/modules/auth/auth.service';
import { AdminUsersController } from '../src/modules/admin/admin-users.controller';
import { CertificationsController } from '../src/modules/certifications/certifications.controller';
import { CertificationsService } from '../src/modules/certifications/certifications.service';
import { ImportsController } from '../src/modules/imports/imports.controller';
import { ImportsService } from '../src/modules/imports/imports.service';
import { QuestionBuilderController } from '../src/modules/question-builder/question-builder.controller';
import { QuestionBuilderService } from '../src/modules/question-builder/question-builder.service';
import { PrismaService } from '../src/modules/prisma/prisma.service';

describe('Backend authorization matrix (e2e)', () => {
  let app: INestApplication;
  const actorId = '00000000-0000-4000-8000-000000000001';
  const targetId = '00000000-0000-4000-8000-000000000002';
  const editorId = '00000000-0000-4000-8000-000000000003';
  const csrf = 'c'.repeat(43);
  const sessionIds = {
    USER: 'user-session',
    CONTENT_EDITOR: 'editor-session',
    ADMIN: 'admin-session',
  } as const;
  const roleAssignments = new Map<string, string[]>([
    [actorId, ['ADMIN']],
    [targetId, ['USER']],
    [editorId, ['USER', 'CONTENT_EDITOR']],
  ]);
  const sessions = new Map<string, { id: string; userId: string; csrfHash: string }>(Object.entries(sessionIds).map(([role, id]) => [
    id,
    { id, userId: role === 'ADMIN' ? actorId : role === 'CONTENT_EDITOR' ? editorId : targetId, csrfHash: digest(csrf) },
  ]));

  const certifications = {
    findPublic: jest.fn().mockResolvedValue({ data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }),
    findPublicBySlug: jest.fn().mockResolvedValue({ slug: 'gh-600' }),
    create: jest.fn().mockResolvedValue({ id: 'created' }),
    update: jest.fn().mockResolvedValue({ id: 'updated' }),
    setPublished: jest.fn().mockResolvedValue({ id: 'published' }),
  };
  const imports = {
    listCertifications: jest.fn().mockResolvedValue([]),
    listPackages: jest.fn().mockResolvedValue([]),
    createPackage: jest.fn().mockResolvedValue({ id: 'package' }),
    createImportGroup: jest.fn().mockResolvedValue({ id: 'batch' }),
    listImportGroups: jest.fn().mockResolvedValue([]),
    getImportGroup: jest.fn().mockResolvedValue({ id: 'batch' }),
    retryImportGroup: jest.fn().mockResolvedValue({ id: 'batch' }),
    deleteImportGroup: jest.fn().mockResolvedValue({ id: 'batch', status: 'DELETED' }),
    reviewImportGroup: jest.fn().mockResolvedValue({ id: 'batch' }),
    validateImportGroup: jest.fn().mockResolvedValue({ id: 'batch' }),
    publishPackage: jest.fn().mockResolvedValue({ id: 'package' }),
  };
  const questionBuilder = {
    listCertifications: jest.fn().mockResolvedValue([]),
    listPackages: jest.fn().mockResolvedValue([]),
    createPackage: jest.fn().mockResolvedValue({ id: targetId }),
    getPackage: jest.fn().mockResolvedValue({ id: targetId }),
    addQuestion: jest.fn().mockResolvedValue({ id: targetId }),
    updateQuestion: jest.fn().mockResolvedValue({ id: targetId }),
    deleteQuestion: jest.fn().mockResolvedValue({ status: 'DELETED' }),
    reorder: jest.fn().mockResolvedValue({ status: 'UPDATED' }),
    validatePackage: jest.fn().mockResolvedValue({ id: targetId }),
    publishPackage: jest.fn().mockResolvedValue({ id: targetId, status: 'PUBLISHED' }),
    extractText: jest.fn().mockReturnValue({ questionText: 'Question' }),
  };
  const adminRole = { id: 'admin-role' };
  const editorRole = { id: 'editor-role' };
  const transaction = {
    $queryRaw: jest.fn(),
    role: {
      findUnique: jest.fn().mockResolvedValue(adminRole),
      upsert: jest.fn().mockResolvedValue(editorRole),
    },
    user: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
      })),
    },
    userRole: {
      findUnique: jest.fn(async ({ where }: { where: { userId_roleId: { userId: string; roleId: string } } }) => {
        const { userId, roleId } = where.userId_roleId;
        const expectedRole = roleId === adminRole.id ? 'ADMIN' : 'CONTENT_EDITOR';
        return roleAssignments.get(userId)?.includes(expectedRole) ? { userId, roleId } : null;
      }),
      create: jest.fn(async ({ data }: { data: { userId: string; roleId: string } }) => {
        const assigned = roleAssignments.get(data.userId) ?? ['USER'];
        const code = data.roleId === adminRole.id ? 'ADMIN' : 'CONTENT_EDITOR';
        if (!assigned.includes(code)) assigned.push(code);
        roleAssignments.set(data.userId, assigned);
        return { ...data };
      }),
      delete: jest.fn(async ({ where }: { where: { userId_roleId: { userId: string; roleId: string } } }) => {
        const { userId, roleId } = where.userId_roleId;
        const code = roleId === adminRole.id ? 'ADMIN' : 'CONTENT_EDITOR';
        roleAssignments.set(userId, (roleAssignments.get(userId) ?? []).filter((assigned) => assigned !== code));
        return {};
      }),
      count: jest.fn().mockResolvedValue(2),
    },
    auditEvent: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    $transaction: jest.fn((callback: (tx: typeof transaction) => unknown) => callback(transaction)),
  };

  const api = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, role?: keyof typeof sessionIds) => {
    let call = request(app.getHttpServer())[method](`/api${path}`)
      .set('Origin', 'http://localhost:3001')
      .set('X-Requested-With', 'certification-hub');
    if (role) call = call.set('Cookie', `ch_session=${sessionIds[role]}`);
    if (role) call = call.set('X-CSRF-Token', csrf);
    return call;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [CertificationsController, ImportsController, QuestionBuilderController, AdminUsersController],
      providers: [
        { provide: CertificationsService, useValue: certifications },
        { provide: ImportsService, useValue: imports },
        { provide: QuestionBuilderService, useValue: questionBuilder },
        { provide: PrismaService, useValue: prisma },
        {
          provide: AuthService,
          useValue: {
            session: async (id?: string) => {
              const stored = id ? sessions.get(id) : undefined;
              if (!stored) throw new UnauthorizedException();
              return {
                ...stored,
                user: {
                  roles: (roleAssignments.get(stored.userId) ?? []).map((code) => ({ role: { code } })),
                },
              };
            },
          },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => { await app.close(); });

  beforeEach(() => {
    jest.clearAllMocks();
    roleAssignments.set(actorId, ['ADMIN']);
    roleAssignments.set(targetId, ['USER']);
    roleAssignments.set(editorId, ['USER', 'CONTENT_EDITOR']);
  });

  const editorRoutes: Array<{
    method: 'get' | 'post' | 'put' | 'patch' | 'delete';
    path: string;
    body?: Record<string, unknown>;
    query?: string;
  }> = [
    { method: 'post', path: '/certifications', body: {
      providerId: targetId, code: 'GH-600', slug: 'gh-600', name: 'GH-600', freeQuestionQuota: 10,
    } },
    { method: 'patch', path: `/certifications/${targetId}`, body: { name: 'Updated' } },
    { method: 'patch', path: `/certifications/${targetId}/publication`, body: { status: 'PUBLISHED' } },
    { method: 'get', path: '/admin/imports/certifications' },
    { method: 'get', path: `/admin/imports/packages?certificationId=${targetId}` },
    { method: 'post', path: '/admin/imports/packages', body: { certificationId: targetId, versionLabel: 'v1' } },
    { method: 'post', path: `/admin/imports/packages/${targetId}/files` },
    { method: 'get', path: '/admin/imports/batches' },
    { method: 'get', path: `/admin/imports/batches/${targetId}` },
    { method: 'delete', path: `/admin/imports/batches/${targetId}` },
    { method: 'post', path: `/admin/imports/batches/${targetId}/retry` },
    { method: 'post', path: `/admin/imports/batches/${targetId}/review`, body: { questions: [] } },
    { method: 'post', path: `/admin/imports/batches/${targetId}/validate` },
    { method: 'post', path: `/admin/imports/packages/${targetId}/publish` },
    { method: 'get', path: '/admin/question-builder/certifications' },
    { method: 'get', path: `/admin/question-builder/packages?certificationId=${targetId}` },
    { method: 'post', path: '/admin/question-builder/packages', body: { certificationId: targetId, versionLabel: 'v1' } },
    { method: 'get', path: `/admin/question-builder/packages/${targetId}` },
    { method: 'post', path: `/admin/question-builder/packages/${targetId}/questions`, body: {
      questionText: 'Question', answerOptions: [
        { optionKey: 'A', optionText: 'Correct', isCorrect: true },
        { optionKey: 'B', optionText: 'Incorrect', isCorrect: false },
      ],
    } },
    { method: 'put', path: `/admin/question-builder/packages/${targetId}/questions/${targetId}`, body: {
      questionText: 'Question', answerOptions: [
        { optionKey: 'A', optionText: 'Correct', isCorrect: true },
        { optionKey: 'B', optionText: 'Incorrect', isCorrect: false },
      ],
    } },
    { method: 'delete', path: `/admin/question-builder/packages/${targetId}/questions/${targetId}` },
    { method: 'put', path: `/admin/question-builder/packages/${targetId}/reorder`, body: { questionIds: [targetId] } },
    { method: 'post', path: `/admin/question-builder/packages/${targetId}/validate` },
    { method: 'post', path: `/admin/question-builder/packages/${targetId}/publish` },
    { method: 'post', path: '/admin/question-builder/extract-text', body: { text: '1. Question' } },
    { method: 'post', path: '/admin/question-builder/extract-image' },
  ];

  const send = (
    route: (typeof editorRoutes)[number],
    role?: keyof typeof sessionIds,
  ) => {
    const queryStart = route.path.indexOf('?');
    const path = queryStart === -1 ? route.path : route.path.slice(0, queryStart);
    let call = api(route.method, path, role);
    if (queryStart !== -1) call = call.query(route.path.slice(queryStart + 1));
    if (route.body) call = call.send(route.body);
    return call;
  };

  it('enforces USER, CONTENT_EDITOR and ADMIN permissions across content and import endpoints', async () => {
    for (const route of editorRoutes) {
      await send(route, 'USER').expect(403);
      await send(route, 'CONTENT_EDITOR').expect((response) => {
        expect(response.status).not.toBe(401);
        expect(response.status).not.toBe(403);
      });
      await send(route, 'ADMIN').expect((response) => {
        expect(response.status).not.toBe(401);
        expect(response.status).not.toBe(403);
      });
    }
  });

  it('limits role administration to ADMIN and requires a live session and CSRF checks', async () => {
    const grant = () => api('post', `/admin/users/${targetId}/roles/CONTENT_EDITOR`, 'ADMIN');
    await request(app.getHttpServer()).post(`/api/admin/users/${targetId}/roles/CONTENT_EDITOR`)
      .set('Origin', 'http://localhost:3001').set('X-Requested-With', 'certification-hub').expect(401);
    await api('post', `/admin/users/${targetId}/roles/CONTENT_EDITOR`, 'USER').expect(403);
    await api('post', `/admin/users/${targetId}/roles/CONTENT_EDITOR`, 'CONTENT_EDITOR').expect(403);
    await api('delete', `/admin/users/${targetId}/roles/CONTENT_EDITOR`, 'USER').expect(403);
    await api('delete', `/admin/users/${targetId}/roles/CONTENT_EDITOR`, 'CONTENT_EDITOR').expect(403);

    const missingCsrf = request(app.getHttpServer()).post(`/api/admin/users/${targetId}/roles/CONTENT_EDITOR`)
      .set('Origin', 'http://localhost:3001').set('X-Requested-With', 'certification-hub')
      .set('Cookie', `ch_session=${sessionIds.ADMIN}`);
    await missingCsrf.expect(401);
    await grant().set('Origin', 'http://localhost:3002').expect(403);
    await grant().expect(201);

    expect(roleAssignments.get(targetId)).toContain('CONTENT_EDITOR');
    expect(transaction.auditEvent.create).toHaveBeenCalledTimes(1);
    await api('get', '/admin/imports/certifications', 'USER').expect(200);

    await api('delete', `/admin/users/${targetId}/roles/CONTENT_EDITOR`, 'ADMIN').expect(200);
    expect(roleAssignments.get(targetId)).not.toContain('CONTENT_EDITOR');
    await api('get', '/admin/imports/certifications', 'USER').expect(403);
  });

  it('rejects import-group deletion without a valid session-bound CSRF token', async () => {
    const path = `/api/admin/imports/batches/${targetId}`;
    await request(app.getHttpServer()).delete(path)
      .set('Origin', 'http://localhost:3001')
      .set('X-Requested-With', 'certification-hub')
      .set('Cookie', `ch_session=${sessionIds.CONTENT_EDITOR}`)
      .set('X-CSRF-Token', 'invalid-token')
      .expect(401);
    expect(imports.deleteImportGroup).not.toHaveBeenCalled();
  });
});
