import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConflictException } from '@nestjs/common';
import { PrismaService } from '../src/modules/prisma/prisma.service';
import { ImportsService } from '../src/modules/imports/imports.service';

const database = process.env.DATABASE_URL;
if (process.env.CI && !database) throw new Error('DATABASE_URL must be set for import deletion integration tests');
(database ? describe : describe.skip)('import deletion with PostgreSQL', () => {
  let prisma: PrismaService;
  let storage: string;
  const previousStorage = process.env.IMPORT_STORAGE_DIR;
  const ids: {
    userId?: string;
    providerId?: string;
    certificationId?: string;
    packageIds: string[];
    groupIds: string[];
  } = { packageIds: [], groupIds: [] };

  beforeAll(async () => {
    process.env.DATABASE_URL = database;
    storage = await mkdtemp(join(tmpdir(), 'import-deletion-postgres-'));
    process.env.IMPORT_STORAGE_DIR = storage;
    prisma = new PrismaService();
    await prisma.$connect();
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.auditEvent.deleteMany({ where: { entityId: { in: ids.groupIds } } });
      if (ids.packageIds.length) {
        await prisma.dumpQuestion.deleteMany({ where: { contentPackageId: { in: ids.packageIds } } });
        await prisma.contentPackage.deleteMany({ where: { id: { in: ids.packageIds } } });
      }
      if (ids.certificationId) await prisma.certification.deleteMany({ where: { id: ids.certificationId } });
      if (ids.providerId) await prisma.certificationProvider.deleteMany({ where: { id: ids.providerId } });
      if (ids.userId) await prisma.user.deleteMany({ where: { id: ids.userId } });
      await prisma.$disconnect();
    }
    if (storage) await rm(storage, { recursive: true, force: true });
    if (previousStorage === undefined) delete process.env.IMPORT_STORAGE_DIR;
    else process.env.IMPORT_STORAGE_DIR = previousStorage;
  });

  it('deletes the entire version and all its groups while preserving an independent version and its files', async () => {
    const user = await prisma.user.create({
      data: { email: `${randomUUID()}@example.test`, status: 'ACTIVE' },
    });
    ids.userId = user.id;
    const provider = await prisma.certificationProvider.create({
      data: { code: randomUUID(), name: 'Deletion test provider' },
    });
    ids.providerId = provider.id;
    const certification = await prisma.certification.create({
      data: {
        providerId: provider.id,
        code: randomUUID(),
        slug: randomUUID(),
        name: 'Deletion test certification',
      },
    });
    ids.certificationId = certification.id;
    const contentPackage = await prisma.contentPackage.create({
      data: {
        certificationId: certification.id,
        versionLabel: randomUUID(),
        status: 'IN_REVIEW',
        createdById: user.id,
      },
    });
    ids.packageIds.push(contentPackage.id);
    const groupToDelete = await prisma.importGroup.create({
      data: { contentPackageId: contentPackage.id, createdById: user.id },
    });
    const secondGroup = await prisma.importGroup.create({
      data: { contentPackageId: contentPackage.id, createdById: user.id },
    });
    const retainedPackage = await prisma.contentPackage.create({
      data: {
        certificationId: certification.id,
        versionLabel: randomUUID(),
        status: 'IN_REVIEW',
        createdById: user.id,
      },
    });
    ids.packageIds.push(retainedPackage.id);
    const retainedGroup = await prisma.importGroup.create({
      data: { contentPackageId: retainedPackage.id, createdById: user.id },
    });
    ids.groupIds.push(groupToDelete.id, secondGroup.id, retainedGroup.id);

    const exclusiveBlobKey = `${randomUUID()}.pdf`;
    const sharedBlobKey = `${randomUUID()}.pdf`;
    const retainedBlobKey = `${randomUUID()}.pdf`;
    const createDocument = (packageId: string, originalFilename: string, blobKey: string) => prisma.sourceDocument.create({
      data: {
        contentPackageId: packageId,
        originalFilename,
        blobKey,
        mimeType: 'application/pdf',
        sizeBytes: 8n,
        sha256: randomBytes(32).toString('hex'),
        uploadedById: user.id,
      },
    });
    const exclusiveDocument = await createDocument(contentPackage.id, 'exclusive.pdf', exclusiveBlobKey);
    const sharedDocument = await createDocument(contentPackage.id, 'shared.pdf', sharedBlobKey);
    const retainedDocument = await createDocument(retainedPackage.id, 'retained.pdf', retainedBlobKey);
    await writeFile(join(storage, exclusiveBlobKey), '%PDF-exclusive');
    await writeFile(join(storage, sharedBlobKey), '%PDF-shared');
    await writeFile(join(storage, retainedBlobKey), '%PDF-retained');

    const createBatch = (packageId: string, importGroupId: string, sourceDocumentId: string) => prisma.importBatch.create({
      data: {
        importGroupId,
        sourceDocumentId,
        contentPackageId: packageId,
        status: 'IN_REVIEW',
      },
    });
    const exclusiveBatch = await createBatch(contentPackage.id, groupToDelete.id, exclusiveDocument.id);
    const sharedBatch = await createBatch(contentPackage.id, groupToDelete.id, sharedDocument.id);
    const secondBatch = await createBatch(contentPackage.id, secondGroup.id, sharedDocument.id);
    const retainedBatch = await createBatch(retainedPackage.id, retainedGroup.id, retainedDocument.id);
    const question = await prisma.dumpQuestion.create({
      data: {
        contentPackageId: contentPackage.id,
        importBatchId: exclusiveBatch.id,
        questionType: 'SINGLE_CHOICE',
        questionText: 'Question preserved exactly from source?',
        displayOrder: 1,
        reviewStatus: 'NEEDS_REVIEW',
        answerOptions: {
          create: [{ optionKey: 'A', optionText: 'Source option', displayOrder: 1 }],
        },
        explanation: { create: { explanationText: 'Supplied source explanation.' } },
      },
    });
    await prisma.importPageResult.create({
      data: {
        importBatchId: exclusiveBatch.id,
        pageNumber: 1,
        extractionMethod: 'PDF_TEXT',
        extractedText: 'Original extracted source page.',
      },
    });
    const retainedQuestion = await prisma.dumpQuestion.create({
      data: {
        contentPackageId: retainedPackage.id,
        importBatchId: retainedBatch.id,
        questionType: 'SINGLE_CHOICE',
        questionText: 'Retained question?',
        displayOrder: 1,
        reviewStatus: 'NEEDS_REVIEW',
        answerOptions: { create: [{ optionKey: 'A', optionText: 'Retained option', displayOrder: 1 }] },
        explanation: { create: { explanationText: 'Retained explanation.' } },
      },
    });
    const retainedPage = await prisma.importPageResult.create({
      data: {
        importBatchId: retainedBatch.id,
        pageNumber: 1,
        extractionMethod: 'PDF_TEXT',
        extractedText: 'Retained source page.',
      },
    });

    const result = await new ImportsService(prisma).deleteImportGroup(groupToDelete.id, user.id);

    expect(result).toEqual({ id: groupToDelete.id, status: 'DELETED' });
    expect((await new ImportsService(prisma).listImportGroups()).map((group) => group.id))
      .toEqual([retainedGroup.id]);
    expect(await prisma.importGroup.findUnique({ where: { id: groupToDelete.id } })).toBeNull();
    expect(await prisma.importGroup.findUnique({ where: { id: secondGroup.id } })).toBeNull();
    expect(await prisma.contentPackage.findUnique({ where: { id: contentPackage.id } })).toBeNull();
    expect(await prisma.importBatch.findUnique({ where: { id: exclusiveBatch.id } })).toBeNull();
    expect(await prisma.importBatch.findUnique({ where: { id: sharedBatch.id } })).toBeNull();
    expect(await prisma.importBatch.findUnique({ where: { id: secondBatch.id } })).toBeNull();
    expect(await prisma.dumpQuestion.findUnique({ where: { id: question.id } })).toBeNull();
    expect(await prisma.dumpAnswerOption.count({ where: { questionId: question.id } })).toBe(0);
    expect(await prisma.dumpExplanation.count({ where: { questionId: question.id } })).toBe(0);
    expect(await prisma.importPageResult.count({ where: { importBatchId: exclusiveBatch.id } })).toBe(0);
    expect(await prisma.sourceDocument.findUnique({ where: { id: exclusiveDocument.id } })).toBeNull();
    expect(await prisma.sourceDocument.findUnique({ where: { id: sharedDocument.id } })).toBeNull();
    await expect(readFile(join(storage, sharedBlobKey))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(join(storage, exclusiveBlobKey))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await prisma.contentPackage.findUnique({ where: { id: retainedPackage.id } })).not.toBeNull();
    expect(await prisma.importBatch.findUnique({ where: { id: retainedBatch.id } })).not.toBeNull();
    expect(await prisma.sourceDocument.findUnique({ where: { id: retainedDocument.id } })).not.toBeNull();
    expect(await readFile(join(storage, retainedBlobKey))).toEqual(Buffer.from('%PDF-retained'));
    expect(await prisma.dumpQuestion.findUnique({
      where: { id: retainedQuestion.id }, include: { answerOptions: true, explanation: true },
    })).toMatchObject({
      questionText: 'Retained question?',
      answerOptions: [{ optionText: 'Retained option' }],
      explanation: { explanationText: 'Retained explanation.' },
    });
    expect(await prisma.importPageResult.findUnique({ where: { id: retainedPage.id } }))
      .toMatchObject({ extractedText: 'Retained source page.' });
    expect(await prisma.certification.findUnique({ where: { id: certification.id } })).not.toBeNull();
    expect(await prisma.certificationProvider.findUnique({ where: { id: provider.id } })).not.toBeNull();
    expect(await prisma.user.findUnique({ where: { id: user.id } })).not.toBeNull();
    expect(await prisma.auditEvent.count({
      where: { action: 'IMPORT_GROUP_DELETED', entityId: groupToDelete.id },
    })).toBe(1);

    await prisma.freeQuestionSelection.create({
      data: {
        certificationId: certification.id,
        contentPackageId: retainedPackage.id,
        questionId: retainedQuestion.id,
        displayOrder: 1,
      },
    });
    await expect(new ImportsService(prisma).deleteImportGroup(retainedGroup.id, user.id))
      .rejects.toBeInstanceOf(ConflictException);
    expect(await prisma.importGroup.findUnique({ where: { id: retainedGroup.id } })).not.toBeNull();
    expect(await prisma.freeQuestionSelection.count({ where: { questionId: retainedQuestion.id } })).toBe(1);
    expect(await prisma.dumpQuestion.findUnique({ where: { id: retainedQuestion.id } })).not.toBeNull();
    expect(await readFile(join(storage, retainedBlobKey))).toEqual(Buffer.from('%PDF-retained'));
  });
});
