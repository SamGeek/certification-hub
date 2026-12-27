import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { promises as fs } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaService } from '../prisma/prisma.service';
import { ImportsService } from './imports.service';
import { MAX_FILE_BYTES, pdfPageCount } from './import-limits';

describe('ImportsService', () => {
  let temporaryDirectory: string;

  beforeEach(async () => {
    temporaryDirectory = await mkdtemp(join(tmpdir(), 'certification-import-test-'));
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await rm(temporaryDirectory, { recursive: true, force: true });
  });

  it('deletes an unprotected import group and its entire version, files and dependent parsing rows', async () => {
    const blobKey = '00000000-0000-4000-8000-000000000001.pdf';
    const sharedBlobKey = '00000000-0000-4000-8000-000000000004.pdf';
    const batchId = '00000000-0000-4000-8000-000000000002';
    const sharedBatchId = '00000000-0000-4000-8000-000000000005';
    const groupId = '00000000-0000-4000-8000-000000000003';
    const previousStorage = process.env.IMPORT_STORAGE_DIR;
    process.env.IMPORT_STORAGE_DIR = temporaryDirectory;
    await writeFile(join(temporaryDirectory, blobKey), '%PDF-test');
    await writeFile(join(temporaryDirectory, sharedBlobKey), '%PDF-shared');
    await mkdir(join(temporaryDirectory, 'staging'), { recursive: true });
    await writeFile(join(temporaryDirectory, 'staging', `${batchId}-1-image.png`), 'temporary');
    await writeFile(join(temporaryDirectory, 'staging', `${sharedBatchId}-1-image.png`), 'temporary');
    const packageRecord = {
      id: 'package-1',
      certificationId: 'certification-1',
      status: 'IN_REVIEW',
      documents: [
        { blobKey, importBatches: [{ id: batchId, status: 'IN_REVIEW' }] },
        { blobKey: sharedBlobKey, importBatches: [{ id: sharedBatchId, status: 'IN_REVIEW' }] },
      ],
      importGroups: [{ id: groupId }, { id: 'group-other' }],
      questions: [],
      _count: { orders: 0, entitlements: 0, practiceSessions: 0, examSessions: 0, pdfExports: 0 },
    };
    const tx = {
      $queryRaw: jest.fn(),
      contentPackage: {
        findUnique: jest.fn()
          .mockResolvedValueOnce(packageRecord)
          .mockResolvedValueOnce({ status: 'REJECTED', importGroups: [{ id: groupId }, { id: 'group-other' }] }),
        update: jest.fn(),
        delete: jest.fn(),
      },
      importGroup: {
        findUnique: jest.fn().mockResolvedValue({ contentPackageId: 'package-1' }),
        updateMany: jest.fn(),
      },
      dumpQuestion: { deleteMany: jest.fn() },
      auditEvent: { create: jest.fn() },
    };
    const prisma = {
      importGroup: { findUnique: jest.fn().mockResolvedValue({ contentPackageId: 'package-1' }) },
      contentPackage: {
        findUnique: jest.fn().mockResolvedValue({ certificationId: 'certification-1' }),
      },
      $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    try {
      const service = new ImportsService(prisma as unknown as PrismaService);
      await expect(service.deleteImportGroup(groupId, 'operator-1'))
        .resolves.toEqual({ id: groupId, status: 'DELETED' });
      await expect(readFile(join(temporaryDirectory, blobKey))).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(readFile(join(temporaryDirectory, sharedBlobKey))).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(readFile(join(temporaryDirectory, 'staging', `${batchId}-1-image.png`)))
        .rejects.toMatchObject({ code: 'ENOENT' });
      await expect(readFile(join(temporaryDirectory, 'staging', `${sharedBatchId}-1-image.png`)))
        .rejects.toMatchObject({ code: 'ENOENT' });
      expect(tx.importGroup.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { contentPackageId: 'package-1' },
        data: { deletionRequestedAt: expect.any(Date) },
      }));
      expect(tx.contentPackage.update).toHaveBeenCalledWith({ where: { id: 'package-1' }, data: { status: 'REJECTED' } });
      expect(tx.dumpQuestion.deleteMany).toHaveBeenCalledWith({ where: { contentPackageId: 'package-1' } });
      expect(tx.contentPackage.delete).toHaveBeenCalledWith({ where: { id: 'package-1' } });
      expect(tx.auditEvent.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ action: 'IMPORT_GROUP_DELETED', actorUserId: 'operator-1' }),
      }));
    } finally {
      if (previousStorage === undefined) delete process.env.IMPORT_STORAGE_DIR;
      else process.env.IMPORT_STORAGE_DIR = previousStorage;
    }
  });

  it('refuses deletion of active, approved or referenced import data', async () => {
    const basePackage = {
      id: 'package-1',
      certificationId: 'cert-1',
      status: 'DRAFT',
      documents: [{ blobKey: '00000000-0000-4000-8000-000000000001.pdf', importBatches: [{ id: 'batch-1', status: 'IN_REVIEW' }] }],
      importGroups: [{ id: 'group-1' }],
      questions: [],
      _count: { orders: 0, entitlements: 0, practiceSessions: 0, examSessions: 0, pdfExports: 0 },
    };
    for (const packageRecord of [
      { ...basePackage, documents: [{ ...basePackage.documents[0], importBatches: [{ id: 'batch-1', status: 'PROCESSING' }] }] },
      { ...basePackage, status: 'PUBLISHED' },
    ]) {
      const tx = {
        $queryRaw: jest.fn(),
        contentPackage: { findUnique: jest.fn().mockResolvedValue(packageRecord), update: jest.fn() },
        importGroup: { findUnique: jest.fn().mockResolvedValue({ contentPackageId: 'package-1' }), updateMany: jest.fn() },
      };
      const prisma = {
        importGroup: { findUnique: jest.fn().mockResolvedValue({ contentPackageId: 'package-1' }) },
        contentPackage: { findUnique: jest.fn().mockResolvedValue({ certificationId: 'cert-1' }) },
        $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
      };
      const service = new ImportsService(prisma as unknown as PrismaService);
      await expect(service.deleteImportGroup('group-1', 'operator-1')).rejects.toBeInstanceOf(ConflictException);
      expect(tx.contentPackage.update).not.toHaveBeenCalled();
    }

    const tx = {
      $queryRaw: jest.fn(),
      contentPackage: {
        findUnique: jest.fn().mockResolvedValue({
          ...basePackage,
          questions: [{
            id: 'question-1', isPublished: false, reviewStatus: 'APPROVED', freeSelections: [], sessionQuestions: [],
          }],
        }),
        update: jest.fn(),
      },
      importGroup: { findUnique: jest.fn().mockResolvedValue({ contentPackageId: 'package-1' }), updateMany: jest.fn() },
    };
    const prisma = {
      importGroup: { findUnique: jest.fn().mockResolvedValue({ contentPackageId: 'package-1' }) },
      contentPackage: { findUnique: jest.fn().mockResolvedValue({ certificationId: 'cert-1' }) },
      $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    await expect(new ImportsService(prisma as unknown as PrismaService).deleteImportGroup('group-1', 'operator-1'))
      .rejects.toBeInstanceOf(ConflictException);
    expect(tx.contentPackage.update).not.toHaveBeenCalled();
  });

  it('returns not found for an unknown import group', async () => {
    const prisma = { importGroup: { findUnique: jest.fn().mockResolvedValue(null) } };
    await expect(new ImportsService(prisma as unknown as PrismaService).deleteImportGroup('missing', 'operator-1'))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it('lists only versions without import groups and deletes an orphan version', async () => {
    const packageRecord = {
      id: 'orphan-package',
      certificationId: 'cert-1',
      status: 'DRAFT',
      documents: [],
      importGroups: [],
      questions: [],
      _count: { orders: 0, entitlements: 0, practiceSessions: 0, examSessions: 0, pdfExports: 0 },
    };
    const tx = {
      $queryRaw: jest.fn(),
      contentPackage: {
        findUnique: jest.fn()
          .mockResolvedValueOnce(packageRecord)
          .mockResolvedValueOnce({ status: 'REJECTED', importGroups: [] }),
        update: jest.fn(),
        delete: jest.fn(),
      },
      dumpQuestion: { deleteMany: jest.fn() },
      auditEvent: { create: jest.fn() },
    };
    const prisma = {
      contentPackage: {
        findMany: jest.fn().mockResolvedValue([packageRecord]),
        findUnique: jest.fn().mockResolvedValue({ certificationId: 'cert-1' }),
      },
      $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const service = new ImportsService(prisma as unknown as PrismaService);

    await expect(service.listOrphanPackages('cert-1')).resolves.toEqual([packageRecord]);
    expect(prisma.contentPackage.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { certificationId: 'cert-1', importGroups: { none: {} } },
    }));
    await expect(service.deleteOrphanPackage('orphan-package', 'operator-1')).resolves.toEqual({
      id: 'orphan-package', status: 'DELETED',
    });
    expect(tx.contentPackage.delete).toHaveBeenCalledWith({ where: { id: 'orphan-package' } });
    expect(tx.auditEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'ORPHAN_PACKAGE_DELETED', entityId: 'orphan-package' }),
    }));
  });

  it('filters import groups by their certification when a filter is provided', async () => {
    const prisma = { importGroup: { findMany: jest.fn().mockResolvedValue([]) } };
    const service = new ImportsService(prisma as unknown as PrismaService);
    await expect(service.listImportGroups('cert-1')).resolves.toEqual([]);
    expect(prisma.importGroup.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { contentPackage: { certificationId: 'cert-1' } },
    }));
  });

  it('keeps deletion retryable after a storage failure and a missing staging directory', async () => {
    const blobKey = '00000000-0000-4000-8000-000000000001.pdf';
    const groupId = '00000000-0000-4000-8000-000000000003';
    const previousStorage = process.env.IMPORT_STORAGE_DIR;
    process.env.IMPORT_STORAGE_DIR = temporaryDirectory;
    await writeFile(join(temporaryDirectory, blobKey), '%PDF-test');
    const packageRecord = {
      id: 'package-1',
      certificationId: 'cert-1',
      status: 'DRAFT',
      documents: [{ blobKey, importBatches: [{ id: 'batch-1', status: 'FAILED' }] }],
      importGroups: [{ id: groupId }],
      questions: [],
      _count: { orders: 0, entitlements: 0, practiceSessions: 0, examSessions: 0, pdfExports: 0 },
    };
    const tx = {
      $queryRaw: jest.fn(),
      contentPackage: {
        findUnique: jest.fn().mockImplementation(() => Promise.resolve({
          ...packageRecord,
          status: tx.contentPackage.update.mock.calls.length ? 'REJECTED' : 'DRAFT',
        })),
        update: jest.fn(),
        delete: jest.fn(),
      },
      importGroup: { findUnique: jest.fn().mockResolvedValue({ contentPackageId: 'package-1' }), updateMany: jest.fn() },
      dumpQuestion: { deleteMany: jest.fn() },
      auditEvent: { create: jest.fn() },
    };
    const prisma = {
      importGroup: { findUnique: jest.fn().mockResolvedValue({ contentPackageId: 'package-1' }) },
      contentPackage: { findUnique: jest.fn().mockResolvedValue({ certificationId: 'cert-1' }) },
      $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const removeFile = jest.spyOn(fs, 'rm').mockRejectedValueOnce(new Error('Storage unavailable'));
    try {
      const service = new ImportsService(prisma as unknown as PrismaService);
      await expect(service.deleteImportGroup(groupId, 'operator-1')).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(tx.importGroup.updateMany).toHaveBeenCalledTimes(1);
      removeFile.mockRestore();
      jest.spyOn(fs, 'readdir').mockRejectedValueOnce(
        Object.assign(new Error('Staging directory disappeared'), { code: 'ENOENT' }),
      );
      await expect(service.deleteImportGroup(groupId, 'operator-1'))
        .resolves.toEqual({ id: groupId, status: 'DELETED' });
      expect(tx.importGroup.updateMany).toHaveBeenCalledTimes(2);
    } finally {
      if (previousStorage === undefined) delete process.env.IMPORT_STORAGE_DIR;
      else process.env.IMPORT_STORAGE_DIR = previousStorage;
    }
  });

  it('rejects non-PDF content and removes its staged upload', async () => {
    const stagedPath = join(temporaryDirectory, 'invalid.upload');
    await writeFile(stagedPath, 'not a pdf');
    const prisma = {
      contentPackage: { findUnique: jest.fn().mockResolvedValue({ id: 'package-1', status: 'DRAFT' }) },
    };
    const service = new ImportsService(prisma as unknown as PrismaService);

    await expect(service.createImportGroup('package-1', 'operator-1', [{
      path: stagedPath,
      originalname: 'question-bank.pdf',
      mimetype: 'application/pdf',
      size: 9,
    }])).rejects.toBeInstanceOf(BadRequestException);
    await expect(readFile(stagedPath)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('accepts a 50 MiB upload boundary and rejects larger uploads', async () => {
    const prisma = {
      contentPackage: { findUnique: jest.fn().mockResolvedValue({ id: 'package-1', status: 'DRAFT' }) },
      sourceDocument: { findFirst: jest.fn().mockResolvedValue({ id: 'existing' }) },
    };
    const service = new ImportsService(prisma as unknown as PrismaService);
    const stagedPath = join(temporaryDirectory, 'boundary.upload');
    await writeFile(stagedPath, '%PDF-test');
    const upload = { path: stagedPath, originalname: 'test.pdf', mimetype: 'application/pdf', size: MAX_FILE_BYTES };
    await expect(service.createImportGroup('package-1', 'operator-1', [upload])).rejects.toBeInstanceOf(ConflictException);
    await writeFile(stagedPath, '%PDF-test');
    await expect(service.createImportGroup('package-1', 'operator-1', [{ ...upload, size: MAX_FILE_BYTES + 1 }]))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(pdfPageCount('Pages: 1000\n')).toBe(1000);
    expect(() => pdfPageCount('Pages: 1001\n')).toThrow('between 1 and 1000 pages');
    expect(() => pdfPageCount('Pages: 0\n')).toThrow();
  });

  it('requires both OCR languages before rasterizing a scanned page', async () => {
    const previousStorage = process.env.IMPORT_STORAGE_DIR;
    process.env.IMPORT_STORAGE_DIR = temporaryDirectory;
    const blobKey = '00000000-0000-4000-8000-000000000001.pdf';
    await writeFile(join(temporaryDirectory, blobKey), '%PDF-test');
    const tx = {
      dumpQuestion: { deleteMany: jest.fn() },
      importWarning: { deleteMany: jest.fn() },
      importPageResult: { deleteMany: jest.fn() },
    };
    const prisma = {
      importBatch: {
        findUnique: jest.fn().mockResolvedValue({ sourceDocument: { blobKey } }),
        update: jest.fn(),
      },
      $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const service = new ImportsService(prisma as unknown as PrismaService);
    const internal = service as unknown as {
      processBatch(id: string): Promise<void>;
      runTool(command: string, args: string[], timeout: number): Promise<{ stdout: string; stderr: string }>;
    };
    const runTool = jest.spyOn(internal, 'runTool').mockImplementation(async (command, args) => {
      if (command === 'pdfinfo') return { stdout: 'Pages: 1\n', stderr: '' };
      if (command === 'pdftotext' && args[0] === '-v') return { stdout: '', stderr: 'Poppler' };
      if (command === 'pdftotext') return { stdout: '', stderr: '' };
      if (command === 'tesseract') return { stdout: 'eng\n', stderr: '' };
      throw new Error('Unexpected tool');
    });
    try {
      await expect(internal.processBatch('batch-1')).rejects.toThrow('Missing Tesseract language data: fra');
      expect(runTool).toHaveBeenCalledWith('tesseract', ['--list-langs'], 10_000);
      expect(runTool.mock.calls.some(([command]) => command === 'pdftoppm')).toBe(false);
    } finally {
      if (previousStorage === undefined) delete process.env.IMPORT_STORAGE_DIR;
      else process.env.IMPORT_STORAGE_DIR = previousStorage;
    }
  });

  it('rejects an already-imported checksum and removes the staged copy', async () => {
    const stagedPath = join(temporaryDirectory, 'duplicate.upload');
    await writeFile(stagedPath, '%PDF-1.4\nsource bytes');
    const prisma = {
      contentPackage: { findUnique: jest.fn().mockResolvedValue({ id: 'package-1', status: 'DRAFT' }) },
      sourceDocument: { findFirst: jest.fn().mockResolvedValue({ id: 'document-1' }) },
    };
    const service = new ImportsService(prisma as unknown as PrismaService);

    await expect(service.createImportGroup('package-1', 'operator-1', [{
      path: stagedPath,
      originalname: 'duplicate.pdf',
      mimetype: 'application/pdf',
      size: 21,
    }])).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.sourceDocument.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ contentPackageId: 'package-1', sha256: expect.any(String) }),
    }));
    await expect(readFile(stagedPath)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('does not publish packages that have not completed explicit validation', async () => {
    const tx = {
      contentPackage: {
        findUnique: jest.fn()
          .mockResolvedValueOnce({ id: 'package-1', certificationId: 'cert-1' })
          .mockResolvedValueOnce({
            id: 'package-1',
            certificationId: 'cert-1',
            status: 'IN_REVIEW',
            questions: [{ id: 'question-1', reviewStatus: 'NEEDS_REVIEW' }],
          }),
        updateMany: jest.fn(),
        update: jest.fn(),
      },
      $queryRaw: jest.fn(),
      importBatch: { findMany: jest.fn().mockResolvedValue([]) },
      freeQuestionSelection: { deleteMany: jest.fn() },
      dumpQuestion: { updateMany: jest.fn() },
      certification: { update: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const service = new ImportsService(prisma as unknown as PrismaService);

    await expect(service.publishPackage('package-1', 'operator-1')).rejects.toBeInstanceOf(ConflictException);
    expect(tx.contentPackage.update).not.toHaveBeenCalled();
    expect(tx.dumpQuestion.updateMany).not.toHaveBeenCalled();
  });

  it('does not expose private storage keys from guarded batch details', async () => {
    const prisma = {
      importGroup: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'group-1',
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          contentPackage: {
            id: 'package-1',
            versionLabel: '1.0',
            status: 'IN_REVIEW',
            certification: { id: 'cert-1', code: 'X1', name: 'Example' },
          },
          batches: [{
            id: 'batch-1',
            status: 'IN_REVIEW',
            sourceDocument: {
              originalFilename: 'questions.pdf',
              sizeBytes: BigInt(123),
              blobKey: 'private-storage-key.pdf',
            },
            pageResults: [],
            questions: [],
            warnings: [],
          }],
        }),
      },
    };
    const service = new ImportsService(prisma as unknown as PrismaService);

    const result = await service.getImportGroup('group-1');
    expect(JSON.stringify(result)).not.toContain('blobKey');
    expect(JSON.stringify(result)).not.toContain('private-storage-key.pdf');
    expect(result.files[0].filename).toBe('questions.pdf');
  });

  it('refuses explicit batch validation when an approved question is incomplete', async () => {
    const tx = { contentPackage: { update: jest.fn() } };
    const prisma = {
      importGroup: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'group-1',
          batches: [{
            id: 'batch-1',
            status: 'IN_REVIEW',
            questions: [{
              id: 'question-1',
              reviewStatus: 'APPROVED',
              questionText: 'Question without choices',
              answerOptions: [],
            }],
            warnings: [],
            pageResults: [],
          }],
        }),
      },
      $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const service = new ImportsService(prisma as unknown as PrismaService);

    await expect(service.validateImportGroup('group-1', 'operator-1')).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('refuses explicit batch validation when an approved question has a blank choice', async () => {
    const tx = { contentPackage: { update: jest.fn() } };
    const prisma = {
      importGroup: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'group-1',
          batches: [{
            id: 'batch-1',
            status: 'IN_REVIEW',
            questions: [{
              id: 'question-1',
              reviewStatus: 'APPROVED',
              questionText: 'Question with a blank choice',
              answerOptions: [
                { isCorrect: true, optionText: ' ' },
                { isCorrect: false, optionText: 'A valid choice' },
              ],
            }],
            warnings: [],
            pageResults: [],
          }],
        }),
      },
      $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const service = new ImportsService(prisma as unknown as PrismaService);

    await expect(service.validateImportGroup('group-1', 'operator-1')).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('uses the exact source page and stable key when a manual-review save is repeated', async () => {
    const reviewGroup = {
      id: 'group-1',
      contentPackage: { id: 'package-1', certificationId: 'cert-1', status: 'IN_REVIEW' },
      batches: [
        {
          id: 'batch-1',
          status: 'IN_REVIEW',
          questions: [],
          pageResults: [{ id: 'page-a', pageNumber: 1 }],
        },
        {
          id: 'batch-2',
          status: 'IN_REVIEW',
          questions: [],
          pageResults: [{ id: 'page-b', pageNumber: 1 }],
        },
      ],
    };
    const detailGroup = {
      ...reviewGroup,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      contentPackage: {
        ...reviewGroup.contentPackage,
        versionLabel: '1.0',
        certification: { id: 'cert-1', code: 'X1', name: 'Example' },
      },
      batches: reviewGroup.batches.map((batch) => ({
        ...batch,
        sourceDocument: { originalFilename: `${batch.id}.pdf`, sizeBytes: BigInt(100) },
        warnings: [],
        questions: [],
      })),
    };
    const tx = {
      $queryRaw: jest.fn(),
      importGroup: { findUnique: jest.fn().mockResolvedValue({ deletionRequestedAt: null }) },
      contentPackage: { findUnique: jest.fn().mockResolvedValue({ status: 'IN_REVIEW' }) },
      importBatch: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'batch-1', status: 'IN_REVIEW' },
          { id: 'batch-2', status: 'IN_REVIEW' },
        ]),
      },
      dumpQuestion: {
        findUnique: jest.fn().mockResolvedValue({ id: 'question-existing' }),
        update: jest.fn(),
      },
      dumpAnswerOption: { deleteMany: jest.fn(), createMany: jest.fn() },
      dumpExplanation: { deleteMany: jest.fn() },
      importPageResult: { findMany: jest.fn(), updateMany: jest.fn() },
      importWarning: { findMany: jest.fn(), updateMany: jest.fn() },
    };
    const prisma = {
      importGroup: { findUnique: jest.fn().mockResolvedValueOnce(reviewGroup).mockResolvedValueOnce(detailGroup) },
      $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const service = new ImportsService(prisma as unknown as PrismaService);

    await service.reviewImportGroup('group-1', 'operator-1', {
      questions: [{
        sourcePageId: 'page-b',
        idempotencyKey: '00000000-0000-4000-8000-000000000001',
        reviewStatus: 'NEEDS_REVIEW',
        questionText: 'Manually transcribed prompt',
        answerOptions: [
          { optionKey: 'A', optionText: 'First', isCorrect: true },
          { optionKey: 'B', optionText: 'Second', isCorrect: false },
        ],
      }],
    });

    expect(tx.dumpQuestion.findUnique).toHaveBeenCalledWith({
      where: {
        importBatchId_reviewIdempotencyKey: {
          importBatchId: 'batch-2',
          reviewIdempotencyKey: '00000000-0000-4000-8000-000000000001',
        },
      },
      select: { id: true },
    });
    expect(tx.dumpQuestion.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'question-existing' },
    }));
    expect(tx.dumpAnswerOption.deleteMany).toHaveBeenCalledWith({ where: { questionId: 'question-existing' } });
  });

  it('rejects review writes when validation closes the package before the transaction acquires its lock', async () => {
    const tx = {
      $queryRaw: jest.fn(),
      importGroup: { findUnique: jest.fn().mockResolvedValue({ deletionRequestedAt: null }) },
      contentPackage: { findUnique: jest.fn().mockResolvedValue({ status: 'APPROVED' }) },
    };
    const prisma = {
      importGroup: {
        findUnique: jest.fn().mockResolvedValue({
          contentPackage: { id: 'package-1', certificationId: 'cert-1', status: 'IN_REVIEW' },
          batches: [{ id: 'batch-1', status: 'IN_REVIEW', questions: [], pageResults: [] }],
        }),
      },
      $transaction: jest.fn((callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const service = new ImportsService(prisma as unknown as PrismaService);

    await expect(service.reviewImportGroup('group-1', 'operator-1', { questions: [] }))
      .rejects.toBeInstanceOf(ConflictException);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
  });
});
