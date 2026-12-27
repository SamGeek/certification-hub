import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTransport } from 'nodemailer';
import { AuthMailer } from './auth.mailer';

jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));

describe('AuthMailer', () => {
  const originalEnvironment = {
    AUTH_PUBLIC_URL: process.env.AUTH_PUBLIC_URL,
    AUTH_MAIL_DIR: process.env.AUTH_MAIL_DIR,
    NODE_ENV: process.env.NODE_ENV,
    SMTP_URL: process.env.SMTP_URL,
    SMTP_FROM: process.env.SMTP_FROM,
    AUTH_MAIL_UID: process.env.AUTH_MAIL_UID,
    AUTH_MAIL_GID: process.env.AUTH_MAIL_GID,
  };
  const mailer = new AuthMailer();

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NODE_ENV = 'development';
    process.env.AUTH_PUBLIC_URL = 'http://localhost:3001';
    delete process.env.AUTH_MAIL_DIR;
    delete process.env.AUTH_MAIL_UID;
    delete process.env.AUTH_MAIL_GID;
    delete process.env.SMTP_URL;
    delete process.env.SMTP_FROM;
  });

  afterAll(() => {
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('writes verification mail with restrictive directory and file permissions', async () => {
    const root = await mkdtemp(join(tmpdir(), 'auth-mail-'));
    const directory = join(root, 'mail');
    process.env.AUTH_MAIL_DIR = directory;
    try {
      await mailer.send('user@example.test', 'verify-email', 'opaque-token');
      const [filename] = await readdir(directory);
      expect(filename).toMatch(/^[0-9a-f-]+\.txt$/);
      expect((await stat(directory)).mode & 0o777).toBe(0o700);
      expect((await stat(join(directory, filename))).mode & 0o777).toBe(0o600);
      expect(await readFile(join(directory, filename), 'utf8')).toContain(
        'http://localhost:3001/verify-email?token=opaque-token',
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('requires a local mail directory in development', async () => {
    await expect(mailer.send('user@example.test', 'verify-email', 'token')).rejects.toThrow('AUTH_MAIL_DIR');
  });

  it('assigns local mail to the configured host user', async () => {
    if (!process.getuid || !process.getgid) return;
    const uid = process.getuid();
    const gid = process.getgid();
    const root = await mkdtemp(join(tmpdir(), 'auth-mail-'));
    const directory = join(root, 'mail');
    process.env.AUTH_MAIL_DIR = directory;
    process.env.AUTH_MAIL_UID = String(uid);
    process.env.AUTH_MAIL_GID = String(gid);
    try {
      await mailer.send('user@example.test', 'verify-email', 'opaque-token');
      const [filename] = await readdir(directory);
      expect((await stat(directory)).uid).toBe(uid);
      expect((await stat(join(directory, filename))).uid).toBe(uid);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('rejects an incomplete local mail ownership configuration', async () => {
    process.env.AUTH_MAIL_DIR = join(tmpdir(), 'invalid-auth-mail');
    process.env.AUTH_MAIL_UID = '1000';
    await expect(mailer.send('user@example.test', 'verify-email', 'token')).rejects.toThrow('AUTH_MAIL_UID');
  });

  it('rejects invalid public URL configuration without using SMTP', async () => {
    process.env.AUTH_MAIL_DIR = join(tmpdir(), 'unused-auth-mail');
    process.env.AUTH_PUBLIC_URL = 'not a URL';
    await expect(mailer.send('user@example.test', 'verify-email', 'token')).rejects.toThrow();
    expect(createTransport).not.toHaveBeenCalled();
  });

  it('surfaces local directory write failures', async () => {
    const root = await mkdtemp(join(tmpdir(), 'auth-mail-'));
    const filePath = join(root, 'not-a-directory');
    await writeFile(filePath, 'file');
    process.env.AUTH_MAIL_DIR = filePath;
    try {
      await expect(mailer.send('user@example.test', 'verify-email', 'token')).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('continues to send through TLS SMTP outside development', async () => {
    const sendMail = jest.fn().mockResolvedValue({});
    (createTransport as jest.Mock).mockReturnValue({ sendMail });
    process.env.NODE_ENV = 'production';
    process.env.AUTH_MAIL_DIR = join(tmpdir(), 'must-not-be-used');
    process.env.AUTH_PUBLIC_URL = 'https://app.example.test';
    const username = ['smtp', 'user'].join('-');
    const password = ['smtp', 'password'].join('-');
    process.env.SMTP_URL = `smtps://${encodeURIComponent(username)}:${encodeURIComponent(password)}@mail.example.test`;
    process.env.SMTP_FROM = 'noreply@example.test';

    await mailer.send('user@example.test', 'reset-password', 'opaque-token');

    expect(createTransport).toHaveBeenCalledWith(expect.objectContaining({
      host: 'mail.example.test',
      secure: true,
      requireTLS: true,
      auth: { user: username, pass: password },
      disableFileAccess: true,
      disableUrlAccess: true,
    }));
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: 'user@example.test' }));
  });
});
