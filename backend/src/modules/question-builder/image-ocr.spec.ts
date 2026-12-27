import { BadRequestException } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { recognizeQuestionImage } from './image-ocr';

function fakeSpawn(onStart: (child: EventEmitter, stdin: PassThrough) => void) {
  let child: EventEmitter;
  let stdin: PassThrough;
  const spawnProcess = jest.fn(() => {
    child = new EventEmitter();
    stdin = new PassThrough();
    const process = Object.assign(child, {
      stdin,
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      kill: jest.fn(),
    });
    onStart(child, stdin);
    return process;
  });
  return { spawnProcess, getChild: () => child!, getStdin: () => stdin! };
}

describe('recognizeQuestionImage', () => {
  it('passes image bytes through stdin using French and English OCR without file storage', async () => {
    const received: Buffer[] = [];
    const process = fakeSpawn((child, stdin) => {
      stdin.on('data', (chunk) => received.push(Buffer.from(chunk)));
      setImmediate(() => {
        (child as EventEmitter & { stdout: PassThrough }).stdout.write('Question reconnue');
        child.emit('close', 0);
      });
    });
    const image = Buffer.from('image bytes');

    await expect(recognizeQuestionImage(image, process.spawnProcess as never)).resolves.toBe('Question reconnue');
    expect(process.spawnProcess).toHaveBeenCalledWith(
      'tesseract',
      ['stdin', 'stdout', '-l', 'fra+eng'],
      { windowsHide: true },
    );
    expect(Buffer.concat(received)).toEqual(image);
    expect(process.getStdin()).toBeDefined();
  });

  it('returns an OCR error without exposing a file path or persisting bytes', async () => {
    const process = fakeSpawn((child, stdin) => {
      stdin.resume();
      setImmediate(() => {
        (child as EventEmitter & { stderr: PassThrough }).stderr.write('unreadable image');
        child.emit('close', 1);
      });
    });

    await expect(recognizeQuestionImage(Buffer.from('image'), process.spawnProcess as never))
      .rejects.toThrow(new BadRequestException('unreadable image'));
  });

  it('stops OCR when output exceeds the supported memory limit', async () => {
    const process = fakeSpawn((child) => {
      setImmediate(() => {
        (child as EventEmitter & { stdout: PassThrough }).stdout.write(Buffer.alloc(1_000_001, 'x'));
      });
    });

    await expect(recognizeQuestionImage(Buffer.from('image'), process.spawnProcess as never))
      .rejects.toThrow('OCR output exceeds the supported limit');
    expect((process.getChild() as EventEmitter & { kill: jest.Mock }).kill).toHaveBeenCalled();
  });

  it('terminates OCR that exceeds its processing time limit', async () => {
    jest.useFakeTimers();
    try {
      const process = fakeSpawn(() => undefined);
      const result = recognizeQuestionImage(Buffer.from('image'), process.spawnProcess as never);
      jest.advanceTimersByTime(30_000);
      await expect(result).rejects.toThrow('OCR exceeded its processing time limit');
      expect((process.getChild() as EventEmitter & { kill: jest.Mock }).kill).toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});
