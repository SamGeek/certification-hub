import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { PrismaService } from '../src/modules/prisma/prisma.service';
import { QuestionBuilderService } from '../src/modules/question-builder/question-builder.service';

const database = process.env.DATABASE_URL;
if (process.env.CI && !database) throw new Error('DATABASE_URL must be set for Question Builder persistence tests');
(database ? describe : describe.skip)('Question Builder persistence with PostgreSQL', () => {
  let prisma: PrismaService;
  let builder: QuestionBuilderService;
  let userId: string;
  let providerId: string;
  let certificationId: string;
  let packageId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    const user = await prisma.user.create({
      data: { email: `${randomUUID()}@example.test`, status: 'ACTIVE' },
    });
    userId = user.id;
    const provider = await prisma.certificationProvider.create({
      data: { code: randomUUID(), name: 'Question Builder persistence test' },
    });
    providerId = provider.id;
    const certification = await prisma.certification.create({
      data: {
        providerId,
        code: randomUUID(),
        slug: randomUUID(),
        name: 'Question Builder persistence test',
      },
    });
    certificationId = certification.id;
    builder = new QuestionBuilderService(prisma);
  });

  afterAll(async () => {
    if (packageId) await prisma.contentPackage.delete({ where: { id: packageId } });
    if (certificationId) await prisma.certification.delete({ where: { id: certificationId } });
    if (providerId) await prisma.certificationProvider.delete({ where: { id: providerId } });
    if (userId) await prisma.user.delete({ where: { id: userId } });
    if (prisma) await prisma.$disconnect();
  });

  it('creates, edits, deletes, orders, reloads, validates and publishes manual questions', async () => {
    const createdPackage = await builder.createPackage(certificationId, `manual-${randomUUID()}`, userId);
    packageId = createdPackage.id;
    expect(createdPackage.status).toBe('DRAFT');

    const first = await builder.addQuestion(packageId, {
      questionText: 'Original prompt',
      answerOptions: [
        { optionKey: 'A', optionText: 'Incorrect', isCorrect: false },
        { optionKey: 'B', optionText: 'Correct', isCorrect: true },
      ],
      explanationText: 'Source explanation',
    });
    const second = await builder.addQuestion(packageId, {
      questionText: 'Second prompt',
      answerOptions: [
        { optionKey: 'A', optionText: 'Correct', isCorrect: true },
        { optionKey: 'B', optionText: 'Incorrect', isCorrect: false },
      ],
    });
    expect(first.importBatchId).toBeNull();

    await builder.updateQuestion(packageId, first.id, {
      questionText: 'Edited prompt',
      answerOptions: [
        { optionKey: 'A', optionText: 'Correct', isCorrect: true },
        { optionKey: 'B', optionText: 'Also correct', isCorrect: true },
      ],
      explanationText: 'Edited explanation',
    });
    await builder.reorder(packageId, [second.id, first.id]);
    const reloaded = await builder.getPackage(packageId);
    expect(reloaded.questions.map(({ id }) => id)).toEqual([second.id, first.id]);
    expect(reloaded.questions.map(({ displayOrder }) => displayOrder)).toEqual([0, 1]);
    expect(reloaded.questions[1].answerOptions.map(({ isCorrect }) => isCorrect)).toEqual([true, true]);
    expect(reloaded.questions[1].explanationText).toBe('Edited explanation');

    await builder.deleteQuestion(packageId, second.id);
    const afterDelete = await builder.getPackage(packageId);
    expect(afterDelete.questions.map(({ id, displayOrder }) => [id, displayOrder])).toEqual([[first.id, 0]]);
    await builder.validatePackage(packageId, userId);
    expect((await prisma.contentPackage.findUniqueOrThrow({ where: { id: packageId } })).status).toBe('APPROVED');
    await builder.publishPackage(packageId, userId);
    const published = await builder.getPackage(packageId);
    expect(published.status).toBe('PUBLISHED');
    expect(await prisma.dumpQuestion.count({ where: { contentPackageId: packageId, isPublished: true } })).toBe(1);
    await expect(builder.updateQuestion(packageId, first.id, {
      questionText: 'Published prompt',
      answerOptions: [
        { optionKey: 'A', optionText: 'Correct', isCorrect: true },
        { optionKey: 'B', optionText: 'Incorrect', isCorrect: false },
      ],
    })).rejects.toBeInstanceOf(ConflictException);
  });
});
