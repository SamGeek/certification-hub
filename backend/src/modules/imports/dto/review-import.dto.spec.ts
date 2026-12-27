import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ReviewImportDto } from './review-import.dto';

describe('ReviewImportDto', () => {
  it('rejects question text that is empty or whitespace-only', async () => {
    for (const questionText of ['', '   \n\t']) {
      const dto = plainToInstance(ReviewImportDto, {
        questions: [{ reviewStatus: 'APPROVED', questionText, answerOptions: [] }],
      });
      const errors = await validate(dto);
      expect(errors[0]?.children?.[0]?.children?.map(({ property }) => property))
        .toContain('questionText');
    }
  });
});
