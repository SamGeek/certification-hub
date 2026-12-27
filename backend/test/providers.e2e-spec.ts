import { INestApplication, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import * as request from 'supertest';
import { digest } from '../src/modules/auth/auth.security';
import { AuthService } from '../src/modules/auth/auth.service';
import { CsrfGuard, RolesGuard, SessionAuthGuard } from '../src/modules/auth/authz';
import { CertificationsService } from '../src/modules/certifications/certifications.service';
import { ProvidersController } from '../src/modules/certifications/providers.controller';
import { PrismaService } from '../src/modules/prisma/prisma.service';

describe('Provider management API (e2e)', () => {
  let app: INestApplication;
  const provider = { id: '00000000-0000-4000-8000-000000000001', code: 'example', name: 'Example' };
  const prisma = {
    certificationProvider: {
      findMany: jest.fn(),
      create: jest.fn(),
    },
  };
  const session = jest.fn(async (token?: string) => {
    if (!token || !['editor', 'admin', 'user'].includes(token)) throw new UnauthorizedException();
    return {
      userId: token,
      csrfHash: digest('csrf-token'),
      user: { roles: [{ role: { code: token === 'editor' ? 'CONTENT_EDITOR' : token.toUpperCase() } }] },
    };
  });
  const post = (role: string) => request(app.getHttpServer())
    .post('/api/admin/providers')
    .set('Cookie', `ch_session=${role}`)
    .set('Origin', 'http://localhost:3001')
    .set('X-Requested-With', 'certification-hub')
    .set('X-CSRF-Token', 'csrf-token');

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ProvidersController],
      providers: [
        CertificationsService,
        { provide: PrismaService, useValue: prisma },
        { provide: AuthService, useValue: { session } },
        SessionAuthGuard, RolesGuard, CsrfGuard,
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });
  afterAll(async () => { if (app) await app.close(); });
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.certificationProvider.findMany.mockResolvedValue([]);
    prisma.certificationProvider.create.mockResolvedValue(provider);
  });

  it('requires a valid session and editor or admin role for both endpoints', async () => {
    await request(app.getHttpServer()).get('/api/admin/providers').expect(401);
    await request(app.getHttpServer()).post('/api/admin/providers').send(provider).expect(401);
    await request(app.getHttpServer()).get('/api/admin/providers').set('Cookie', 'ch_session=user').expect(403);
    await post('user').send({ code: 'example', name: 'Example' }).expect(403);
    for (const role of ['editor', 'admin']) {
      await request(app.getHttpServer()).get('/api/admin/providers').set('Cookie', `ch_session=${role}`).expect(200).expect([]);
      await post(role).send({ code: 'example', name: 'Example' }).expect(201).expect(provider);
    }
    expect(prisma.certificationProvider.findMany).toHaveBeenCalledWith({
      select: { id: true, code: true, name: true }, orderBy: { name: 'asc' },
    });
  });

  it('creates a provider in the database with only requested fields, then lists it', async () => {
    await post('editor').send({ code: ' example ', name: ' Example ' }).expect(201).expect(provider);
    expect(prisma.certificationProvider.create).toHaveBeenCalledWith({
      data: { code: 'example', name: 'Example' },
      select: { id: true, code: true, name: true },
    });
    prisma.certificationProvider.findMany.mockResolvedValue([provider]);
    await request(app.getHttpServer()).get('/api/admin/providers').set('Cookie', 'ch_session=editor').expect(200).expect([provider]);
  });

  it('requires origin, requested-with and the session CSRF token for writes', async () => {
    await post('editor').unset('Origin').send({ code: 'example', name: 'Example' }).expect(403);
    await post('editor').set('Origin', 'http://evil.example').send({ code: 'example', name: 'Example' }).expect(403);
    await post('editor').unset('X-Requested-With').send({ code: 'example', name: 'Example' }).expect(403);
    await post('editor').unset('X-CSRF-Token').send({ code: 'example', name: 'Example' }).expect(401);
    await post('editor').set('X-CSRF-Token', 'wrong').send({ code: 'example', name: 'Example' }).expect(401);
    expect(prisma.certificationProvider.create).not.toHaveBeenCalled();
  });

  it('validates provider input and rejects unknown properties', async () => {
    for (const body of [
      {}, { code: '', name: 'Example' }, { code: 'EXAMPLE', name: 'Example' },
      { code: 'invalid code', name: 'Example' }, { code: 'x'.repeat(65), name: 'Example' },
      { code: 'example', name: '  ' }, { code: 'example', name: 'x'.repeat(201) },
      { code: 'example', name: 'Example', websiteUrl: 'https://example.com' },
    ]) {
      await post('editor').send(body).expect(400);
    }
    expect(prisma.certificationProvider.create).not.toHaveBeenCalled();
  });

  it('reports duplicate provider codes as a conflict', async () => {
    prisma.certificationProvider.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('duplicate', {
      code: 'P2002', clientVersion: '6.19.0',
    }));
    await post('editor').send({ code: 'example', name: 'Example' }).expect(409);
  });
});
