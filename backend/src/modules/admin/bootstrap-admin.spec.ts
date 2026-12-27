import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { bootstrapFirstAdmin, bootstrapTarget } from './bootstrap-admin';

describe('bootstrapFirstAdmin', () => {
  const target = {
    id: 'target-id',
    email: 'admin@example.test',
    status: 'ACTIVE',
    emailVerifiedAt: new Date(),
    passwordHash: '$argon2id$hash',
  };
  const tx = {
    user: { findUnique: jest.fn() },
    role: { upsert: jest.fn().mockResolvedValue({ id: 'admin-role' }) },
    userRole: { count: jest.fn().mockResolvedValue(0), create: jest.fn() },
    auditEvent: { create: jest.fn(), findFirst: jest.fn().mockResolvedValue(null) },
    $queryRaw: jest.fn(),
  } as unknown as Prisma.TransactionClient;

  beforeEach(() => {
    jest.resetAllMocks();
    (tx.user.findUnique as jest.Mock)
      .mockResolvedValueOnce({ id: target.id })
      .mockResolvedValueOnce(target);
    (tx.role.upsert as jest.Mock).mockResolvedValue({ id: 'admin-role' });
    (tx.userRole.count as jest.Mock).mockResolvedValue(0);
    (tx.auditEvent.findFirst as jest.Mock).mockResolvedValue(null);
  });

  it('keeps command bootstrap closed unless explicitly enabled and validates the target', () => {
    expect(() => bootstrapTarget(undefined, 'admin@example.test')).toThrow(/BOOTSTRAP_ADMIN_CONFIRM/);
    expect(() => bootstrapTarget('YES', 'invalid')).toThrow(/BOOTSTRAP_ADMIN_EMAIL/);
    expect(bootstrapTarget('YES', ' Admin@Example.test ')).toBe('admin@example.test');
  });

  it('grants the first role only to an active verified account and audits it', async () => {
    await bootstrapFirstAdmin(tx, 'admin@example.test');
    expect(tx.userRole.create).toHaveBeenCalledWith({
      data: { userId: target.id, roleId: 'admin-role' },
    });
    expect(tx.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'ADMIN_BOOTSTRAPPED',
        entityId: target.id,
        metadata: { role: 'ADMIN', targetUserId: target.id },
      }),
    });
  });

  it.each([
    ['missing', null],
    ['unverified', { ...target, emailVerifiedAt: null }],
    ['inactive', { ...target, status: 'SUSPENDED' }],
    ['without a password', { ...target, passwordHash: null }],
    ['whose email changed before locking', { ...target, email: 'other@example.test' }],
  ])('rejects a target %s', async (_label, lockedTarget) => {
    (tx.user.findUnique as jest.Mock).mockReset()
      .mockResolvedValueOnce({ id: target.id })
      .mockResolvedValueOnce(lockedTarget);
    await expect(bootstrapFirstAdmin(tx, 'admin@example.test')).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.userRole.create).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });

  it('rejects a missing account before creating the role', async () => {
    (tx.user.findUnique as jest.Mock).mockReset().mockResolvedValue(null);
    await expect(bootstrapFirstAdmin(tx, 'admin@example.test')).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.role.upsert).not.toHaveBeenCalled();
  });

  it('refuses bootstrap if an administrator already exists', async () => {
    (tx.userRole.count as jest.Mock).mockResolvedValue(1);
    await expect(bootstrapFirstAdmin(tx, 'admin@example.test')).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.userRole.create).not.toHaveBeenCalled();
  });

  it('refuses to rerun after the first bootstrap even if no administrator remains', async () => {
    (tx.auditEvent.findFirst as jest.Mock).mockResolvedValue({ id: 'bootstrap-audit' });
    await expect(bootstrapFirstAdmin(tx, 'admin@example.test')).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.userRole.create).not.toHaveBeenCalled();
  });
});
