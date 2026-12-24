import { BadRequestException } from '@nestjs/common';
import { chmodSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

export function privateStorageRoot(): string {
  const configured = process.env.IMPORT_STORAGE_DIR;
  if (configured && !isAbsolute(configured)) {
    throw new BadRequestException('IMPORT_STORAGE_DIR must be an absolute path');
  }
  const root = resolve(configured ?? join(homedir(), '.certification-hub', 'private-imports'));
  const staging = join(root, 'staging');
  mkdirSync(staging, { recursive: true, mode: 0o700 });
  chmodSync(root, 0o700);
  chmodSync(staging, 0o700);
  return root;
}

export function privateDocumentPath(blobKey: string): string {
  if (!/^[0-9a-f-]{36}\.pdf$/i.test(blobKey)) {
    throw new Error('Invalid private document key');
  }
  return join(privateStorageRoot(), blobKey);
}
