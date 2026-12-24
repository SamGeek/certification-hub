import { Injectable } from '@nestjs/common';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createTransport } from 'nodemailer';

@Injectable()
export class AuthMailer {
  async send(email: string, type: 'verify-email' | 'reset-password', token: string): Promise<void> {
    const base = process.env.AUTH_PUBLIC_URL;
    if (!base) throw new Error('AUTH_PUBLIC_URL is not configured');
    const url = new URL(base);
    if (url.protocol !== 'https:' && !(process.env.NODE_ENV === 'development' && url.protocol === 'http:')) {
      throw new Error('AUTH_PUBLIC_URL must use HTTPS');
    }
    url.pathname = `${url.pathname.replace(/\/$/, '')}/${type}`;
    url.search = '';
    url.hash = '';
    url.searchParams.set('token', token);
    const text = `Open this link to ${type === 'verify-email' ? 'verify your email' : 'reset your password'}: ${url.toString()}`;
    if (process.env.NODE_ENV === 'development' && process.env.AUTH_MAIL_DIR) {
      await mkdir(process.env.AUTH_MAIL_DIR, { recursive: true, mode: 0o700 });
      await writeFile(join(process.env.AUTH_MAIL_DIR, `${randomUUID()}.txt`), `To: ${email}\n${text}\n`, { mode: 0o600, flag: 'wx' });
      return;
    }
    if (!process.env.SMTP_URL || !process.env.SMTP_FROM) throw new Error('SMTP is not configured');
    const smtp = new URL(process.env.SMTP_URL);
    if (!['smtp:', 'smtps:'].includes(smtp.protocol)) throw new Error('Invalid SMTP protocol');
    const transport = createTransport({
      host: smtp.hostname,
      port: smtp.port ? Number(smtp.port) : smtp.protocol === 'smtps:' ? 465 : 587,
      secure: smtp.protocol === 'smtps:',
      requireTLS: true,
      auth: smtp.username ? { user: decodeURIComponent(smtp.username), pass: decodeURIComponent(smtp.password) } : undefined,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    await transport.sendMail({ from: process.env.SMTP_FROM, to: email, subject: 'Certification Hub account', text });
  }
}
