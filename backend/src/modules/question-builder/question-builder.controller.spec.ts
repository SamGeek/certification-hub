import { BadRequestException } from '@nestjs/common';
import { QuestionBuilderController } from './question-builder.controller';
import * as imageOcr from './image-ocr';

describe('QuestionBuilderController image extraction', () => {
  it('releases the in-memory image buffer after extraction and returns editable fields', async () => {
    const buffer = Buffer.from('pasted image');
    const recognize = jest.spyOn(imageOcr, 'recognizeQuestionImage').mockResolvedValue('OCR source');
    const builder = { extractText: jest.fn().mockReturnValue({ questionText: 'OCR source', answerOptions: [], uncertain: true }) };
    const controller = new QuestionBuilderController(builder as never);

    await expect(controller.extractImage({ buffer, mimetype: 'image/png' })).resolves.toMatchObject({
      questionText: 'OCR source',
      uncertain: true,
    });
    expect(recognize).toHaveBeenCalledWith(buffer);
    expect(builder.extractText).toHaveBeenCalledWith('OCR source');
    expect(buffer).toEqual(Buffer.alloc(buffer.length));
    recognize.mockRestore();
  });

  it('releases image bytes even when image validation or OCR fails', async () => {
    const buffer = Buffer.from('invalid image');
    const controller = new QuestionBuilderController({ extractText: jest.fn() } as never);
    await expect(controller.extractImage({ buffer, mimetype: 'image/gif' })).rejects.toBeInstanceOf(BadRequestException);
    expect(buffer).toEqual(Buffer.alloc(buffer.length));
  });

  it('clears the image buffer when the OCR process rejects', async () => {
    const buffer = Buffer.from('image bytes');
    const recognize = jest.spyOn(imageOcr, 'recognizeQuestionImage').mockRejectedValue(new BadRequestException('OCR failed'));
    const controller = new QuestionBuilderController({ extractText: jest.fn() } as never);
    await expect(controller.extractImage({ buffer, mimetype: 'image/png' })).rejects.toThrow('OCR failed');
    expect(buffer).toEqual(Buffer.alloc(buffer.length));
    recognize.mockRestore();
  });
});
