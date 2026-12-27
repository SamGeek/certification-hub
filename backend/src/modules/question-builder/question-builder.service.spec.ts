import { BadRequestException, ConflictException } from '@nestjs/common';
import { QuestionBuilderService } from './question-builder.service';

describe('QuestionBuilderService', () => {
  function setup() {
    const certification = { id: 'cert-1', status: 'PUBLISHED', code: 'CERT', name: 'Certification' };
    const contentPackage = {
      id: 'package-1',
      certificationId: certification.id,
      versionLabel: 'v1',
      status: 'DRAFT',
      createdById: 'editor-1',
      createdAt: new Date('2026-01-01T00:00:00Z'),
    };
    const questions: any[] = [];
    let importBatchCount = 0;
    let sourceDocumentCount = 0;
    let sequence = 0;
    const selectedQuestions = { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) };
    const prisma: any = {
      certification: {
        findUnique: jest.fn().mockImplementation(async () => certification),
        update: jest.fn().mockImplementation(async ({ data }) => Object.assign(certification, data)),
      },
      contentPackage: {
        findUnique: jest.fn().mockImplementation(async ({ where, include }) => {
          if (where.id !== contentPackage.id) return null;
          if (!include) return { id: contentPackage.id, status: contentPackage.status };
          return {
            ...contentPackage,
            certification: { id: certification.id, code: certification.code, name: certification.name },
            questions: questions
              .filter((question) => question.contentPackageId === where.id)
              .sort((a, b) => a.displayOrder - b.displayOrder)
              .map((question) => ({ ...question })),
          };
        }),
        create: jest.fn().mockImplementation(async ({ data }) => {
          Object.assign(contentPackage, data);
          return { ...contentPackage, _count: { documents: 0, questions: 0 } };
        }),
        update: jest.fn().mockImplementation(async ({ data }) => Object.assign(contentPackage, data)),
        updateMany: jest.fn().mockImplementation(async ({ where, data }) => {
          if (contentPackage.certificationId === where.certificationId
            && contentPackage.status === where.status
            && contentPackage.id !== where.id?.not) Object.assign(contentPackage, data);
          return { count: 1 };
        }),
      },
      importBatch: { count: jest.fn().mockImplementation(async () => importBatchCount) },
      sourceDocument: { count: jest.fn().mockImplementation(async () => sourceDocumentCount) },
      dumpQuestion: {
        aggregate: jest.fn().mockImplementation(async () => ({
          _max: { displayOrder: questions.length ? Math.max(...questions.map((question) => question.displayOrder)) : null },
        })),
        create: jest.fn().mockImplementation(async ({ data }) => {
          const question = {
            id: `question-${++sequence}`,
            contentPackageId: data.contentPackageId,
            importBatchId: data.importBatchId,
            questionText: data.questionText,
            questionType: data.questionType,
            displayOrder: data.displayOrder,
            reviewStatus: data.reviewStatus,
            isPublished: false,
            answerOptions: data.answerOptions.create.map((option: any) => ({ ...option, id: `option-${sequence}` })),
            explanation: data.explanation?.create ?? null,
          };
          questions.push(question);
          return { ...question };
        }),
        findFirst: jest.fn().mockImplementation(async ({ where }) =>
          questions.find((question) => question.id === where.id && question.contentPackageId === where.contentPackageId) ?? null),
        findUnique: jest.fn().mockImplementation(async ({ where }) =>
          questions.find((question) => question.id === where.id) ?? null),
        findMany: jest.fn().mockImplementation(async ({ where }) => questions
          .filter((question) => !where?.contentPackageId || question.contentPackageId === where.contentPackageId)
          .sort((a, b) => a.displayOrder - b.displayOrder)
          .map((question) => ({ ...question }))),
        update: jest.fn().mockImplementation(async ({ where, data }) => {
          const question = questions.find((item) => item.id === where.id);
          Object.assign(question, data);
          return question;
        }),
        updateMany: jest.fn().mockImplementation(async ({ where, data }) => {
          const matches = questions.filter((question) => question.contentPackageId === where.contentPackageId);
          for (const question of matches) {
            if (data.displayOrder?.increment) question.displayOrder += data.displayOrder.increment;
            else Object.assign(question, data);
          }
          return { count: matches.length };
        }),
        delete: jest.fn().mockImplementation(async ({ where }) => {
          const index = questions.findIndex((question) => question.id === where.id);
          return questions.splice(index, 1)[0];
        }),
      },
      dumpAnswerOption: {
        deleteMany: jest.fn().mockImplementation(async ({ where }) => {
          const question = questions.find((item) => item.id === where.questionId);
          question.answerOptions = [];
          return { count: 0 };
        }),
        createMany: jest.fn().mockImplementation(async ({ data }) => {
          const question = questions.find((item) => item.id === data[0].questionId);
          question.answerOptions = data.map((option: any) => ({ ...option }));
          return { count: data.length };
        }),
      },
      dumpExplanation: {
        upsert: jest.fn().mockImplementation(async ({ where, create, update }) => {
          const question = questions.find((item) => item.id === where.questionId);
          question.explanation = { ...(question.explanation ?? create), ...update };
          return question.explanation;
        }),
        deleteMany: jest.fn().mockImplementation(async ({ where }) => {
          const question = questions.find((item) => item.id === where.questionId);
          question.explanation = null;
          return { count: 0 };
        }),
      },
      freeQuestionSelection: selectedQuestions,
      $queryRaw: jest.fn(),
      $transaction: jest.fn(async (operation: any) =>
        typeof operation === 'function' ? operation(prisma) : Promise.all(operation)),
    };
    return {
      builder: new QuestionBuilderService(prisma),
      certification,
      contentPackage,
      questions,
      prisma,
      selectedQuestions,
      setImportBatchCount: (count: number) => { importBatchCount = count; },
      setSourceDocumentCount: (count: number) => { sourceDocumentCount = count; },
    };
  }

  it('extracts pasted text into editable fields without inventing content', () => {
    const { builder } = setup();
    const extracted = builder.extractText(
      '1. Which color is blue?\nA. Red\nB. Blue\nAnswer: B\nExplanation: Blue is the named color.',
    );

    expect(extracted.questionText).toContain('Which color is blue');
    expect(extracted.answerOptions.map((option) => option.optionText)).toEqual(['Red', 'Blue']);
    expect(extracted.answerOptions.find((option) => option.isCorrect)?.optionKey).toBe('B');
    expect(extracted.uncertain).toBe(false);
  });

  it('leaves uncertain text as editable source text instead of guessing choices', () => {
    const { builder } = setup();
    expect(builder.extractText('A source paragraph that contains no question markers')).toEqual({
      questionText: 'A source paragraph that contains no question markers',
      answerOptions: [],
      explanationText: null,
      uncertain: true,
    });
  });

  it('associates the package with a certification and version and supports question CRUD', async () => {
    const context = setup();
    const createdPackage = await context.builder.createPackage('cert-1', 'v1', 'editor-1');
    expect(createdPackage.id).toBe('package-1');
    expect(context.contentPackage).toMatchObject({
      certificationId: 'cert-1',
      versionLabel: 'v1',
      createdById: 'editor-1',
    });

    await expect(context.builder.addQuestion('package-1', {
      questionText: 'Question',
      answerOptions: [{ optionText: 'Only choice', isCorrect: true }],
    })).rejects.toBeInstanceOf(BadRequestException);

    const first = await context.builder.addQuestion('package-1', {
      questionText: 'Original prompt',
      answerOptions: [
        { optionKey: 'A', optionText: 'First', isCorrect: false },
        { optionKey: 'B', optionText: 'Second', isCorrect: true },
      ],
      explanationText: 'Source explanation',
    });
    expect(first.importBatchId).toBeNull();
    expect(first.answerOptions.map((option: any) => option.isCorrect)).toEqual([false, true]);
    expect(first.explanation?.explanationText).toBe('Source explanation');

    const edited = await context.builder.updateQuestion('package-1', first.id, {
      questionText: 'Edited prompt',
      answerOptions: [
        { optionKey: 'A', optionText: 'First edited', isCorrect: true },
        { optionKey: 'B', optionText: 'Second edited', isCorrect: true },
      ],
    });
    expect(edited?.questionType).toBe('MULTIPLE_CHOICE');
    expect(edited?.answerOptions.map((option: any) => option.isCorrect)).toEqual([true, true]);
    expect(edited?.explanation).toBeNull();

    const second = await context.builder.addQuestion('package-1', {
      questionText: 'Second prompt',
      answerOptions: [
        { optionKey: 'A', optionText: 'Alpha', isCorrect: true },
        { optionKey: 'B', optionText: 'Beta', isCorrect: false },
      ],
    });
    const third = await context.builder.addQuestion('package-1', {
      questionText: 'Third prompt',
      answerOptions: [
        { optionKey: 'A', optionText: 'One', isCorrect: true },
        { optionKey: 'B', optionText: 'Two', isCorrect: false },
      ],
    });

    await context.builder.reorder('package-1', [third.id, first.id, second.id]);
    const loaded = await context.builder.getPackage('package-1');
    expect(loaded.questions.map((question) => question.id)).toEqual([third.id, first.id, second.id]);
    expect(loaded.questions.map((question) => question.displayOrder)).toEqual([0, 1, 2]);

    await context.builder.deleteQuestion('package-1', first.id);
    const afterDelete = await context.builder.getPackage('package-1');
    expect(afterDelete.questions.map((question) => question.id)).toEqual([third.id, second.id]);
    expect(afterDelete.questions.map((question) => question.displayOrder)).toEqual([0, 1]);
  });

  it('validates and publishes manual packages but prevents bypassing Bulk Import', async () => {
    const context = setup();
    const question = await context.builder.addQuestion('package-1', {
      questionText: 'Complete prompt',
      answerOptions: [
        { optionKey: 'A', optionText: 'Correct', isCorrect: true },
        { optionKey: 'B', optionText: 'Incorrect', isCorrect: false },
      ],
    });
    await expect(context.builder.publishPackage('package-1', 'editor-1')).rejects.toBeInstanceOf(ConflictException);
    await context.builder.validatePackage('package-1', 'editor-1');
    expect(context.contentPackage).toMatchObject({ status: 'APPROVED', approvedById: 'editor-1' });
    await expect(context.builder.updateQuestion('package-1', question.id, {
      questionText: 'Cannot update approved',
      answerOptions: [
        { optionKey: 'A', optionText: 'A', isCorrect: true },
        { optionKey: 'B', optionText: 'B', isCorrect: false },
      ],
    })).rejects.toBeInstanceOf(ConflictException);

    await context.builder.publishPackage('package-1', 'editor-1');
    expect(context.contentPackage.status).toBe('PUBLISHED');
    expect(context.questions[0].isPublished).toBe(true);
    expect(context.certification.status).toBe('PUBLISHED');
    expect(context.selectedQuestions.deleteMany).toHaveBeenCalled();
    await expect(context.builder.deleteQuestion('package-1', question.id)).rejects.toBeInstanceOf(ConflictException);
  });

  it('keeps packages with import sources on the Bulk Import lifecycle', async () => {
    const context = setup();
    await context.builder.addQuestion('package-1', {
      questionText: 'Question',
      answerOptions: [
        { optionKey: 'A', optionText: 'A', isCorrect: true },
        { optionKey: 'B', optionText: 'B', isCorrect: false },
      ],
    });
    context.setImportBatchCount(1);
    await expect(context.builder.validatePackage('package-1', 'editor-1')).rejects.toBeInstanceOf(ConflictException);
    expect(context.contentPackage.status).toBe('DRAFT');
    context.setImportBatchCount(0);
    context.setSourceDocumentCount(1);
    await expect(context.builder.validatePackage('package-1', 'editor-1')).rejects.toBeInstanceOf(ConflictException);
  });

  it('marks parsed but ambiguous answers uncertain so fields remain for manual review', () => {
    const { builder } = setup();
    const extracted = builder.extractText('1. Select the correct item\nA. First\nB. Second');
    expect(extracted.uncertain).toBe(true);
    expect(extracted.answerOptions.every((option) => !option.isCorrect)).toBe(true);
  });
});
