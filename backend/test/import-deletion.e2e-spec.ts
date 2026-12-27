import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
    packageId?: string;
    groupIds: string[];
  } = { groupIds: [] };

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
      if (ids.packageId) {
        await prisma.dumpQuestion.deleteMany({ where: { contentPackageId: ids.packageId } });
        await prisma.contentPackage.deleteMany({ where: { id: ids.packageId } });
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

  it('deletes only the selected group and its exclusive records, preserving shared files', async () => {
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
    ids.packageId = contentPackage.id;
    const groupToDelete = await prisma.importGroup.create({
      data: { contentPackageId: contentPackage.id, createdById: user.id },
    });
    const retainedGroup = await prisma.importGroup.create({
      data: { contentPackageId: contentPackage.id, createdById: user.id },
    });
    ids.groupIds.push(groupToDelete.id, retainedGroup.id);

    const exclusiveBlobKey = `${randomUUID()}.pdf`;
    const sharedBlobKey = `${randomUUID()}.pdf`;
    const createDocument = (originalFilename: string, blobKey: string) => prisma.sourceDocument.create({
      data: {
        contentPackageId: contentPackage.id,
        originalFilename,
        blobKey,
        mimeType: 'application/pdf',
        sizeBytes: 8n,
        sha256: randomBytes(32).toString('hex'),
        uploadedById: user.id,
      },
    });
    const exclusiveDocument = await createDocument('exclusive.pdf', exclusiveBlobKey);
    const sharedDocument = await createDocument('shared.pdf', sharedBlobKey);
    await writeFile(join(storage, exclusiveBlobKey), '%PDF-exclusive');
    await writeFile(join(storage, sharedBlobKey), '%PDF-shared');

    const createBatch = (importGroupId: string, sourceDocumentId: string) => prisma.importBatch.create({
      data: {
        importGroupId,
        sourceDocumentId,
        contentPackageId: contentPackage.id,
        status: 'IN_REVIEW',
      },
    });
    const exclusiveBatch = await createBatch(groupToDelete.id, exclusiveDocument.id);
    const sharedBatch = await createBatch(groupToDelete.id, sharedDocument.id);
    const retainedBatch = await createBatch(retainedGroup.id, sharedDocument.id);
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

    const result = await new ImportsService(prisma).deleteImportGroup(groupToDelete.id, user.id);

    expect(result).toEqual({ id: groupToDelete.id, status: 'DELETED' });
    expect((await new ImportsService(prisma).listImportGroups()).map((group) => group.id))
      .toEqual([retainedGroup.id]);
    expect(await prisma.importGroup.findUnique({ where: { id: groupToDelete.id } })).toBeNull();
    expect(await prisma.importBatch.findUnique({ where: { id: exclusiveBatch.id } })).toBeNull();
    expect(await prisma.importBatch.findUnique({ where: { id: sharedBatch.id } })).toBeNull();
    expect(await prisma.dumpQuestion.findUnique({ where: { id: question.id } })).toBeNull();
    expect(await prisma.importPageResult.count({ where: { importBatchId: exclusiveBatch.id } })).toBe(0);
    expect(await prisma.sourceDocument.findUnique({ where: { id: exclusiveDocument.id } })).toBeNull();
    expect(await prisma.sourceDocument.findUnique({ where: { id: sharedDocument.id } })).not.toBeNull();
    expect(await readFile(join(storage, sharedBlobKey))).toEqual(Buffer.from('%PDF-shared'));
    await expect(readFile(join(storage, exclusiveBlobKey))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await prisma.importBatch.findUnique({ where: { id: retainedBatch.id } })).not.toBeNull();
    expect(await prisma.auditEvent.count({
      where: { action: 'IMPORT_GROUP_DELETED', entityId: groupToDelete.id },
    })).toBe(1);
  });
});
