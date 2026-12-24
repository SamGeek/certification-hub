import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AdminOnlyGuard } from '../src/modules/certifications/admin-only.guard';
import { ImportsController } from '../src/modules/imports/imports.controller';
import { ImportsService } from '../src/modules/imports/imports.service';
import { PrismaService } from '../src/modules/prisma/prisma.service';

describe('Protected PDF import routes (e2e)', () => {
  let app: INestApplication;
  const service = {
    listCertifications: jest.fn(),
    listPackages: jest.fn(),
    createPackage: jest.fn(),
    createImportGroup: jest.fn(),
    listImportGroups: jest.fn(),
    getImportGroup: jest.fn(),
    retryImportGroup: jest.fn(),
    reviewImportGroup: jest.fn(),
    validateImportGroup: jest.fn(),
    publishPackage: jest.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ImportsController],
      providers: [
        { provide: ImportsService, useValue: service },
        { provide: PrismaService, useValue: {} },
        AdminOnlyGuard,
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => app.close());

  it('keeps batch reads forbidden until authenticated admin access is available', async () => {
    await request(app.getHttpServer()).get('/api/admin/imports/batches').expect(403);
    expect(service.listImportGroups).not.toHaveBeenCalled();
  });

  it('keeps publication forbidden without a trusted local development token', async () => {
    await request(app.getHttpServer())
      .post('/api/admin/imports/packages/00000000-0000-4000-8000-000000000000/publish')
      .expect(403);
    expect(service.publishPackage).not.toHaveBeenCalled();
  });
});
