import { BadRequestException, ConflictException } from '@nestjs/common';
import { QuestionBuilderService } from './question-builder.service';

describe('QuestionBuilderService', () => {
  function service(prisma: any) {
    return new QuestionBuilderService(prisma);
  }

  it('extracts pasted text into editable fields without inventing content', () => {
    const builder = service({});
    const extracted = builder.extractText(
      '1. Which color is blue?\nA. Red\nB. Blue\nAnswer: B\nExplanation: Blue is the named color.',
    );

    expect(extracted.questionText).toContain('Which color is blue');
    expect(extracted.answerOptions.map((option) => option.optionText)).toEqual(['Red', 'Blue']);
    expect(extracted.answerOptions.find((option) => option.isCorrect)?.optionKey).toBe('B');
  });

  it('leaves uncertain text as editable source text instead of guessing choices', () => {
    const builder = service({});
    expect(builder.extractText('A source paragraph that contains no question markers')).toEqual({
      questionText: 'A source paragraph that contains no question markers',
      answerOptions: [],
      explanationText: null,
      uncertain: true,
    });
  });

  it('rejects invalid questions and publication before validation', async () => {
    const prisma = {
      contentPackage: {
        findUnique: jest.fn()
          .mockResolvedValueOnce({ id: 'package-1', status: 'DRAFT' })
          .mockResolvedValueOnce({
            id: 'package-1',
            certificationId: 'cert-1',
            status: 'DRAFT',
            questions: [{ id: 'q-1', reviewStatus: 'NEEDS_REVIEW' }],
          }),
      },
    };
    const builder = service(prisma);

    await expect(builder.addQuestion('package-1', {
      questionText: 'Question',
      answerOptions: [{ optionText: 'Only choice', isCorrect: true }],
    })).rejects.toBeInstanceOf(BadRequestException);
    await expect(builder.publishPackage('package-1', 'actor-1')).rejects.toBeInstanceOf(ConflictException);
  });
});
