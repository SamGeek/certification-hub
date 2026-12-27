import { Logger } from '@nestjs/common';
import { AuthMailer } from './auth.mailer';
import { AuthService } from './auth.service';
import { PrismaService } from '../prisma/prisma.service';

describe('AuthService email delivery diagnostics', () => {
  it('logs delivery failures with useful diagnostics but without sensitive values', async () => {
    const originalSmtpUrl = process.env.SMTP_URL;
    const originalSmtpFrom = process.env.SMTP_FROM;
    const username = ['smtp', 'user'].join('-');
    const password = ['smtp', 'password'].join('-');
    process.env.SMTP_URL = `smtp://${encodeURIComponent(username)}:${encodeURIComponent(password)}@mail.example.test`;
    process.env.SMTP_FROM = 'sender@example.test';
    let sentToken = '';
    const mailer = {
      send: jest.fn(async (_email: string, _type: string, token: string) => {
        sentToken = token;
        const verificationUrl = `http://localhost:3001/verify-email?token=${token}`;
        throw Object.assign(
          new Error(`Failed for user@example.test ${token} ${verificationUrl} ${process.env.SMTP_URL} pass=${password}`),
          { code: 'EAUTH' },
        );
      }),
    };
    const transaction = {
      role: { upsert: jest.fn().mockResolvedValue({ id: 'role-id' }) },
      user: { create: jest.fn().mockResolvedValue({ id: 'user-id' }) },
      authToken: { deleteMany: jest.fn(), create: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn((callback: (tx: typeof transaction) => unknown) => callback(transaction)),
    };
    const service = new AuthService(prisma as unknown as PrismaService, mailer as unknown as AuthMailer);
    const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    try {
      await expect(service.register({
        email: 'user@example.test',
        displayName: 'User',
        password: 'correct-horse-battery-staple',
      })).resolves.toEqual({ message: 'If eligible, you will receive an email.' });
      await new Promise((resolve) => setImmediate(resolve));

      expect(logged).toHaveBeenCalledTimes(1);
      const record = String(logged.mock.calls[0][0]);
      expect(record).toContain('"category":"EAUTH"');
      expect(record).toContain('Failed for');
      for (const secret of [
        'user@example.test',
        'sender@example.test',
        username,
        password,
        process.env.SMTP_URL,
        sentToken,
        'http://localhost:3001/verify-email?token=',
      ]) expect(record).not.toContain(secret);
      expect(mailer.send).toHaveBeenCalledTimes(1);
    } finally {
      logged.mockRestore();
      if (originalSmtpUrl === undefined) delete process.env.SMTP_URL;
      else process.env.SMTP_URL = originalSmtpUrl;
      if (originalSmtpFrom === undefined) delete process.env.SMTP_FROM;
      else process.env.SMTP_FROM = originalSmtpFrom;
    }
  });
});
