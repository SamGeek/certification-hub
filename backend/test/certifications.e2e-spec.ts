import { INestApplication, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { CsrfGuard, RolesGuard, SessionAuthGuard } from '../src/modules/auth/authz';
import { CertificationsController } from '../src/modules/certifications/certifications.controller';
import { CertificationsService } from '../src/modules/certifications/certifications.service';
import { PrismaService } from '../src/modules/prisma/prisma.service';

describe('Certifications API (e2e)', () => {
  let app: INestApplication;
  const service = {
    findPublic: jest.fn().mockResolvedValue({ data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }),
    findPublicBySlug: jest.fn().mockResolvedValue({ slug: 'gh-600', name: 'GH-600' }),
    create: jest.fn(), update: jest.fn(), setPublished: jest.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [CertificationsController],
      providers: [
        { provide: CertificationsService, useValue: service },
        { provide: PrismaService, useValue: {} },
        { provide: SessionAuthGuard, useValue: { canActivate: () => { throw new UnauthorizedException(); } } },
        { provide: RolesGuard, useValue: { canActivate: () => true } },
        { provide: CsrfGuard, useValue: { canActivate: () => true } },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => app.close());
  beforeEach(() => jest.clearAllMocks());

  it('GET /api/certifications returns paginated public catalogue', async () => {
    await request(app.getHttpServer()).get('/api/certifications?page=1&limit=20').expect(200)
      .expect({ data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } });
    expect(service.findPublic).toHaveBeenCalledWith(expect.objectContaining({ page: 1, limit: 20 }));
  });

  it('GET /api/certifications/:slug returns a public detail', async () => {
    await request(app.getHttpServer()).get('/api/certifications/gh-600').expect(200)
      .expect({ slug: 'gh-600', name: 'GH-600' });
  });

  it('rejects invalid pagination input', async () => {
    await request(app.getHttpServer()).get('/api/certifications?page=0').expect(400);
  });

  it('rejects unknown query parameters', async () => {
    await request(app.getHttpServer()).get('/api/certifications?admin=true').expect(400);
  });

  it('rejects certification writes without an authenticated session', async () => {
    await request(app.getHttpServer()).post('/api/certifications').send({
      providerId: 'provider', code: 'GH-600', slug: 'gh-600', name: 'GH-600', freeQuestionQuota: 10,
    }).expect(401);
    expect(service.create).not.toHaveBeenCalled();
  });

  it('rejects updates without an authenticated session', async () => {
    await request(app.getHttpServer()).patch('/api/certifications/00000000-0000-4000-8000-000000000000')
      .send({ name: 'New name' }).expect(403);
    expect(service.update).not.toHaveBeenCalled();
  });

  it('rejects publication changes without an authenticated session', async () => {
    await request(app.getHttpServer())
      .patch('/api/certifications/00000000-0000-4000-8000-000000000000/publication')
      .send({ status: 'PUBLISHED' }).expect(403);
    expect(service.setPublished).not.toHaveBeenCalled();
  });
});
