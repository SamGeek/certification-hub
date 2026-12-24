export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_PDF_PAGES = 1000;

export function pdfPageCount(info: string): number {
  const count = Number(info.match(/^Pages:\s+(\d+)/m)?.[1]);
  if (!Number.isInteger(count) || count < 1 || count > MAX_PDF_PAGES) {
    throw new Error(`PDF must contain between 1 and ${MAX_PDF_PAGES} pages`);
  }
  return count;
}
