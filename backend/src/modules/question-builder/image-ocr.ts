import { BadRequestException } from '@nestjs/common';
import { spawn } from 'node:child_process';

type SpawnProcess = typeof spawn;

export function recognizeQuestionImage(buffer: Buffer, spawnProcess: SpawnProcess = spawn): Promise<string> {
  return new Promise((resolve, reject) => {
    let child: ReturnType<SpawnProcess>;
    try {
      child = spawnProcess('tesseract', ['stdin', 'stdout', '-l', 'fra+eng'], { windowsHide: true });
    } catch {
      reject(new BadRequestException('OCR is unavailable'));
      return;
    }

    let stdout = '';
    let stderr = '';
    let settled = false;
    const finishWithError = (error: BadRequestException) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      reject(error);
    };
    const timer = setTimeout(() => {
      finishWithError(new BadRequestException('OCR exceeded its processing time limit'));
    }, 30_000);

    child.stdout!.on('data', (chunk: Buffer | string) => {
      stdout += chunk.toString();
      if (stdout.length > 1_000_000) {
        finishWithError(new BadRequestException('OCR output exceeds the supported limit'));
      }
    });
    child.stderr!.on('data', (chunk: Buffer | string) => {
      if (stderr.length < 8192) stderr += chunk.toString().slice(0, 8192 - stderr.length);
    });
    child.on('error', () => finishWithError(new BadRequestException('OCR is unavailable')));
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new BadRequestException(stderr.trim() || 'OCR could not process the image'));
    });
    child.stdin!.on('error', () => {
      finishWithError(new BadRequestException('OCR could not process the image'));
    });
    child.stdin!.end(buffer);
  });
}
