import { INestApplication, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AuthService } from '../src/modules/auth/auth.service';
import { RolesGuard, SessionAuthGuard } from '../src/modules/auth/authz';
import { AdminCertificationsController } from '../src/modules/certifications/admin-certifications.controller';
import { CertificationsService } from '../src/modules/certifications/certifications.service';
import { PrismaService } from '../src/modules/prisma/prisma.service';

describe('Admin certification lookup (e2e)', () => {
  let app: INestApplication;
  const certification = {
    id: '00000000-0000-4000-8000-000000000001',
    slug: 'example-cert',
    code: 'EXAMPLE',
    name: 'Example',
    providerId: '00000000-0000-4000-8000-000000000002',
    status: 'DRAFT',
    description: 'Description',
    level: 'Associate',
    freeQuestionQuota: 10,
    completePriceMinor: 1234n,
    currency: 'USD',
    availabilityMode: 'FREE_ONLY',
  };
  const response = { ...certification, completePriceMinor: '1234' };
  const prisma = { certification: { findUnique: jest.fn() } };
  const session = jest.fn(async (token?: string) => {
    if (!token || !['editor', 'admin', 'user'].includes(token)) throw new UnauthorizedException();
    return {
      userId: token,
      user: { roles: [{ role: { code: token === 'editor' ? 'CONTENT_EDITOR' : token.toUpperCase() } }] },
    };
  });
  const get = () => request(app.getHttpServer()).get('/api/admin/certifications/by-slug/example-cert');

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AdminCertificationsController],
      providers: [
        CertificationsService,
        { provide: PrismaService, useValue: prisma },
        { provide: AuthService, useValue: { session } },
        SessionAuthGuard, RolesGuard,
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });
  afterAll(async () => { if (app) await app.close(); });
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.certification.findUnique.mockResolvedValue(certification);
  });

  it('requires a valid editor or admin session', async () => {
    await get().expect(401);
    await get().set('Cookie', 'ch_session=invalid').expect(401);
    await get().set('Cookie', 'ch_session=user').expect(403);
    expect(prisma.certification.findUnique).not.toHaveBeenCalled();
    await get().set('Cookie', 'ch_session=editor').expect(200).expect(response);
    await get().set('Cookie', 'ch_session=admin').expect(200).expect(response);
    expect(prisma.certification.findUnique).toHaveBeenCalledWith({
      where: { slug: 'example-cert' },
      select: {
        id: true, slug: true, code: true, name: true, providerId: true,
        status: true, description: true, level: true, freeQuestionQuota: true,
        completePriceMinor: true, currency: true, availabilityMode: true,
      },
    });
  });

  it('preserves publication status and null optional fields', async () => {
    prisma.certification.findUnique.mockResolvedValue({
      ...certification, status: 'PUBLISHED', description: null, level: null,
      completePriceMinor: null, currency: null,
    });
    await get().set('Cookie', 'ch_session=editor').expect(200).expect({
      ...response, status: 'PUBLISHED', description: null, level: null,
      completePriceMinor: null, currency: null,
    });
  });

  it('returns 404 when no certification exists for the slug', async () => {
    prisma.certification.findUnique.mockResolvedValue(null);
    await get().set('Cookie', 'ch_session=editor').expect(404);
  });
});
