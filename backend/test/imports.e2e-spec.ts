import { INestApplication, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CsrfGuard, RolesGuard, SessionAuthGuard } from '../src/modules/auth/authz';
import { AuthService } from '../src/modules/auth/auth.service';
import { digest } from '../src/modules/auth/auth.security';
import { ImportsController } from '../src/modules/imports/imports.controller';
import { ImportsService } from '../src/modules/imports/imports.service';
import { PrismaService } from '../src/modules/prisma/prisma.service';
import { MAX_FILE_BYTES } from '../src/modules/imports/import-limits';

describe('Protected PDF import routes (e2e)', () => {
  let app: INestApplication;
  const service = {
    listCertifications: jest.fn(),
    listPackages: jest.fn(),
    createPackage: jest.fn(),
    createImportGroup: jest.fn(),
    listImportGroups: jest.fn(),
    getImportGroup: jest.fn(),
    deleteImportGroup: jest.fn(),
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
        { provide: AuthService, useValue: { session: async () => { throw new UnauthorizedException(); } } },
        SessionAuthGuard,
        RolesGuard,
        CsrfGuard,
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  describe('Local PDF upload boundaries (e2e)', () => {
    let app: INestApplication;
    let storage: string;
    let previousStorage: string | undefined;
    const createImportGroup = jest.fn(async (_packageId: string, _actorId: string, files: Array<{ path: string; size: number }>) => {
      await Promise.all(files.map((file) => rm(file.path, { force: true })));
      return { files: files.map((file) => ({ size: file.size })) };
    });
    const csrf = 'c'.repeat(43);

    beforeAll(async () => {
      storage = await mkdtemp(join(tmpdir(), 'upload-boundary-'));
      previousStorage = process.env.IMPORT_STORAGE_DIR;
      process.env.IMPORT_STORAGE_DIR = storage;
      const moduleRef = await Test.createTestingModule({
        controllers: [ImportsController],
        providers: [
          { provide: ImportsService, useValue: { createImportGroup } },
          { provide: PrismaService, useValue: {} },
          {
            provide: AuthService,
            useValue: {
              session: async () => ({
                id: 'test-session',
                userId: 'test-user',
                csrfHash: digest(csrf),
                user: { roles: [{ role: { code: 'CONTENT_EDITOR' } }] },
              }),
            },
          },
          SessionAuthGuard,
          RolesGuard,
          CsrfGuard,
        ],
      }).compile();
      app = moduleRef.createNestApplication();
      await app.init();
    });

    afterAll(async () => {
      await app?.close();
      if (previousStorage === undefined) delete process.env.IMPORT_STORAGE_DIR;
      else process.env.IMPORT_STORAGE_DIR = previousStorage;
      await rm(storage, { recursive: true, force: true });
    });

    it('accepts 50 MiB and rejects a file one byte larger', async () => {
      const data = Buffer.alloc(MAX_FILE_BYTES + 1);
      data.write('%PDF-');
      const url = '/admin/imports/packages/00000000-0000-4000-8000-000000000000/files';
      await request(app.getHttpServer()).post(url)
        .set('Origin', 'http://localhost:3001')
        .set('X-Requested-With', 'certification-hub')
        .set('X-CSRF-Token', csrf)
        .set('Cookie', 'ch_session=test-session')
        .attach('files', data.subarray(0, MAX_FILE_BYTES), { filename: 'source.pdf', contentType: 'application/pdf' })
        .expect(202);
      await request(app.getHttpServer()).post(url)
        .set('Origin', 'http://localhost:3001')
        .set('X-Requested-With', 'certification-hub')
        .set('X-CSRF-Token', csrf)
        .set('Cookie', 'ch_session=test-session')
        .attach('files', data, { filename: 'source.pdf', contentType: 'application/pdf' })
        .expect(413);
      expect(createImportGroup).toHaveBeenCalledTimes(1);
    }, 30_000);
  });

  afterAll(async () => { if (app) await app.close(); });

  it('keeps batch reads forbidden until authenticated admin access is available', async () => {
    await request(app.getHttpServer()).get('/api/admin/imports/batches').expect(401);
    expect(service.listImportGroups).not.toHaveBeenCalled();
  });

  it('requires a valid server session before publication', async () => {
    await request(app.getHttpServer())
      .post('/api/admin/imports/packages/00000000-0000-4000-8000-000000000000/publish')
      .expect(401);
    expect(service.publishPackage).not.toHaveBeenCalled();
  });

  it('requires a valid server session before deleting an import group', async () => {
    await request(app.getHttpServer())
      .delete('/api/admin/imports/batches/00000000-0000-4000-8000-000000000000')
      .expect(401);
    expect(service.deleteImportGroup).not.toHaveBeenCalled();
  });
});
