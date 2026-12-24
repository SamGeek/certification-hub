export function selectOcrLanguages(output: string): string {
  const available = new Set(output.split(/\r?\n/).map((line) => line.trim()));
  const missing = ['eng', 'fra'].filter((language) => !available.has(language));
  if (missing.length) {
    throw new Error(
      `Missing Tesseract language data: ${missing.join(', ')}. Install tesseract-ocr-eng and tesseract-ocr-fra, and check TESSDATA_PREFIX.`,
    );
  }
  return 'eng+fra';
}
