import { BadRequestException, ConflictException } from '@nestjs/common';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaService } from '../prisma/prisma.service';
import { ImportsService } from './imports.service';

describe('ImportsService', () => {
  let temporaryDirectory: string;

  beforeEach(async () => {
    temporaryDirectory = await mkdtemp(join(tmpdir(), 'certification-import-test-'));
  });

  afterEach(async () => {
    await rm(temporaryDirectory, { recursive: true, force: true });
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
