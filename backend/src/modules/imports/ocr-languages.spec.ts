import { selectOcrLanguages } from './ocr-languages';

describe('selectOcrLanguages', () => {
  it('selects English and French when both are available', () => {
    expect(selectOcrLanguages('List of available languages in "/data" (3):\neng\nfra\nosd\n')).toBe('eng+fra');
  });

  it('reports missing language packs without using a partial OCR configuration', () => {
    expect(() => selectOcrLanguages('List of available languages:\neng\n'))
      .toThrow('Missing Tesseract language data: fra. Install tesseract-ocr-eng and tesseract-ocr-fra');
    expect(() => selectOcrLanguages('')).toThrow('eng, fra');
  });
});
