import { INestApplication, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { digest } from '../src/modules/auth/auth.security';
import { AuthService } from '../src/modules/auth/auth.service';
import { CsrfGuard, RolesGuard, SessionAuthGuard } from '../src/modules/auth/authz';
import { PrismaService } from '../src/modules/prisma/prisma.service';
import { QuestionBuilderController } from '../src/modules/question-builder/question-builder.controller';
import { QuestionBuilderService } from '../src/modules/question-builder/question-builder.service';
import * as imageOcr from '../src/modules/question-builder/image-ocr';

describe('Question Builder routes (e2e)', () => {
  let app: INestApplication;
  let scratch: string;
  const csrf = 'q'.repeat(43);
  const builder = {
    listCertifications: jest.fn().mockResolvedValue([]),
    listPackages: jest.fn().mockResolvedValue([]),
    extractText: jest.fn().mockReturnValue({ questionText: 'extracted source', answerOptions: [], uncertain: true }),
  };
  const ocr = jest.spyOn(imageOcr, 'recognizeQuestionImage').mockResolvedValue('OCR source');

  beforeAll(async () => {
    scratch = await mkdtemp(join(tmpdir(), 'question-builder-memory-'));
    const moduleRef = await Test.createTestingModule({
      controllers: [QuestionBuilderController],
      providers: [
        { provide: QuestionBuilderService, useValue: builder },
        { provide: PrismaService, useValue: {} },
        {
          provide: AuthService,
          useValue: {
            session: async (id?: string) => {
              if (!id) throw new UnauthorizedException();
              const role = id === 'editor' ? 'CONTENT_EDITOR' : 'USER';
              return {
                id,
                userId: 'user-id',
                csrfHash: digest(csrf),
                user: { roles: [{ role: { code: role } }] },
              };
            },
          },
        },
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

  afterAll(async () => {
    await app?.close();
    ocr.mockRestore();
    await rm(scratch, { recursive: true, force: true });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    builder.extractText.mockReturnValue({ questionText: 'extracted source', answerOptions: [], uncertain: true });
    ocr.mockResolvedValue('OCR source');
  });

  it('requires an authenticated CONTENT_EDITOR session for builder reads and extraction', async () => {
    const path = '/api/admin/question-builder/certifications';
    await request(app.getHttpServer()).get(path).expect(401);
    await request(app.getHttpServer()).get(path).set('Cookie', 'ch_session=user').expect(403);
    await request(app.getHttpServer()).get(path).set('Cookie', 'ch_session=editor').expect(200);
    await request(app.getHttpServer()).post('/api/admin/question-builder/extract-text')
      .set('Cookie', 'ch_session=user')
      .set('Origin', 'http://localhost:3001')
      .set('X-Requested-With', 'certification-hub')
      .set('X-CSRF-Token', csrf)
      .send({ text: '1. prompt' })
      .expect(403);
    expect(builder.extractText).not.toHaveBeenCalled();
  });

  it('requires same-origin session CSRF validation for image and text mutations', async () => {
    const path = '/api/admin/question-builder/extract-text';
    await request(app.getHttpServer()).post(path)
      .set('Cookie', 'ch_session=editor')
      .set('Origin', 'http://localhost:3001')
      .set('X-Requested-With', 'certification-hub')
      .send({ text: '1. prompt' })
      .expect(401);
    await request(app.getHttpServer()).post(path)
      .set('Cookie', 'ch_session=editor')
      .set('Origin', 'http://attacker.example')
      .set('X-Requested-With', 'certification-hub')
      .set('X-CSRF-Token', csrf)
      .send({ text: '1. prompt' })
      .expect(403);
    await request(app.getHttpServer()).post(path)
      .set('Cookie', 'ch_session=editor')
      .set('Origin', 'http://localhost:3001')
      .set('X-Requested-With', 'certification-hub')
      .set('X-CSRF-Token', csrf)
      .send({ text: '1. prompt' })
      .expect(201);
  });

  it('returns structured OCR output without creating side files or logging the capture', async () => {
    const previousTmpDir = process.env.TMPDIR;
    process.env.TMPDIR = scratch;
    const before = await readdir(scratch);
    const logs = [jest.spyOn(console, 'log').mockImplementation(), jest.spyOn(console, 'warn').mockImplementation(), jest.spyOn(console, 'error').mockImplementation()];
    try {
      const output = await request(app.getHttpServer()).post('/api/admin/question-builder/extract-image')
        .set('Cookie', 'ch_session=editor')
        .set('Origin', 'http://localhost:3001')
        .set('X-Requested-With', 'certification-hub')
        .set('X-CSRF-Token', csrf)
        .attach('image', Buffer.from('fake image data'), { filename: 'capture.png', contentType: 'image/png' })
        .expect(201);
      expect(output.body).toMatchObject({ questionText: 'extracted source', uncertain: true });
      expect(ocr).toHaveBeenCalled();
      expect(builder.extractText).toHaveBeenCalledWith('OCR source');
      expect(await readdir(scratch)).toEqual(before);
      expect(logs.every((spy) => spy.mock.calls.length === 0)).toBe(true);
    } finally {
      logs.forEach((spy) => spy.mockRestore());
      if (previousTmpDir === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = previousTmpDir;
    }
  });

  it('rejects oversized image uploads before extraction', async () => {
    await request(app.getHttpServer()).post('/api/admin/question-builder/extract-image')
      .set('Cookie', 'ch_session=editor')
      .set('Origin', 'http://localhost:3001')
      .set('X-Requested-With', 'certification-hub')
      .set('X-CSRF-Token', csrf)
      .attach('image', Buffer.alloc(10 * 1024 * 1024 + 1), { filename: 'capture.png', contentType: 'image/png' })
      .expect(413);
    expect(ocr).not.toHaveBeenCalled();
    expect(builder.extractText).not.toHaveBeenCalled();
  }, 30_000);
});
