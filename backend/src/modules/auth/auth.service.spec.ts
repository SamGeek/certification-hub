import { UnauthorizedException } from '@nestjs/common';
import { AuthMailer } from './auth.mailer';
import { AuthService } from './auth.service';
import { digest } from './auth.security';
import { PrismaService } from '../prisma/prisma.service';

describe('AuthService session security', () => {
  const token = 'a'.repeat(43);
  const csrf = 'b'.repeat(43);
  const prisma = {
    userSession: { findUnique: jest.fn(), deleteMany: jest.fn() },
  };
  const service = new AuthService(prisma as unknown as PrismaService, {} as AuthMailer);
  const validSession = () => ({
    id: 'session', csrfHash: digest(csrf), expiresAt: new Date(Date.now() + 60000),
    user: { id: 'user', email: 'user@example.test', displayName: 'User', status: 'ACTIVE', emailVerifiedAt: new Date(), roles: [] },
  });

  beforeEach(() => { jest.resetAllMocks(); });

  it('rejects malformed, expired, suspended and unverified sessions', async () => {
    await expect(service.session('invalid')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.userSession.findUnique).not.toHaveBeenCalled();
    const session = validSession();
    prisma.userSession.findUnique.mockResolvedValue({ ...session, expiresAt: new Date(0) });
    await expect(service.session(token)).rejects.toBeInstanceOf(UnauthorizedException);
    prisma.userSession.findUnique.mockResolvedValue({ ...session, user: { ...session.user, status: 'SUSPENDED' } });
    await expect(service.session(token)).rejects.toBeInstanceOf(UnauthorizedException);
    prisma.userSession.findUnique.mockResolvedValue({ ...session, user: { ...session.user, emailVerifiedAt: null } });
    await expect(service.session(token)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('only revokes a session when the CSRF token matches', async () => {
    prisma.userSession.findUnique.mockResolvedValue(validSession());
    await expect(service.logout(token, 'wrong')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.userSession.deleteMany).not.toHaveBeenCalled();
    await service.logout(token, csrf);
    expect(prisma.userSession.deleteMany).toHaveBeenCalledWith({ where: { id: 'session' } });
  });

  it('derives editor permissions from ADMIN but never grants ADMIN to editors', async () => {
    const session = validSession();
    prisma.userSession.findUnique.mockResolvedValue({ ...session, user: { ...session.user, roles: [{ role: { code: 'ADMIN' } }] } });
    const admin = await service.me(token);
    expect(admin.roles).toEqual(expect.arrayContaining(['ADMIN', 'CONTENT_EDITOR']));
    expect(admin.permissions).toEqual(expect.arrayContaining(['admin:access', 'content:edit']));
    prisma.userSession.findUnique.mockResolvedValue({ ...session, user: { ...session.user, roles: [{ role: { code: 'CONTENT_EDITOR' } }] } });
    const editor = await service.me(token);
    expect(editor.roles).not.toContain('ADMIN');
    expect(editor.permissions).not.toContain('admin:access');
  });
});
