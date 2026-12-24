import { ExecutionContext } from '@nestjs/common';
import { AdminOnlyGuard } from './admin-only.guard';
import { PrismaService } from '../prisma/prisma.service';

describe('AdminOnlyGuard', () => {
  const originalEnvironment = {
    nodeEnv: process.env.NODE_ENV,
    token: process.env.ADMIN_DEV_TOKEN,
    email: process.env.ADMIN_DEV_OPERATOR_EMAIL,
  };
  const transactionContext = {
    role: { upsert: jest.fn().mockResolvedValue({ id: 'role-1' }) },
    user: { upsert: jest.fn().mockResolvedValue({ id: 'user-1', status: 'ACTIVE' }) },
    userRole: { upsert: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    ...transactionContext,
    $transaction: jest.fn(async (
      callback: (tx: typeof transactionContext) => Promise<unknown>,
    ) => callback(transactionContext)),
  };
  const request: { headers: Record<string, string>; adminUserId?: string } = {
    headers: {},
  };
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  } as ExecutionContext;
  const guard = new AdminOnlyGuard(prisma as unknown as PrismaService);

  beforeEach(() => {
    process.env.NODE_ENV = 'development';
    process.env.ADMIN_DEV_TOKEN = 'x'.repeat(32);
    process.env.ADMIN_DEV_OPERATOR_EMAIL = 'ADMIN@example.test';
    request.headers = {};
    jest.clearAllMocks();
  });

  afterAll(() => {
    if (originalEnvironment.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnvironment.nodeEnv;
    if (originalEnvironment.token === undefined) delete process.env.ADMIN_DEV_TOKEN;
    else process.env.ADMIN_DEV_TOKEN = originalEnvironment.token;
    if (originalEnvironment.email === undefined) delete process.env.ADMIN_DEV_OPERATOR_EMAIL;
    else process.env.ADMIN_DEV_OPERATOR_EMAIL = originalEnvironment.email;
  });

  it('denies access outside development even when the token is correct', async () => {
    process.env.NODE_ENV = 'production';
    request.headers.authorization = ['Bearer ', process.env.ADMIN_DEV_TOKEN].join('');
    await expect(guard.canActivate(context)).resolves.toBe(false);
    expect(prisma.user.upsert).not.toHaveBeenCalled();
  });

  it('denies missing and incorrect tokens without provisioning an identity', async () => {
    await expect(guard.canActivate(context)).resolves.toBe(false);
    request.headers.authorization = ['Bea', 'rer ', 'wrong', '-', 'value'].join('');
    await expect(guard.canActivate(context)).resolves.toBe(false);
    expect(prisma.user.upsert).not.toHaveBeenCalled();
  });

  it('provisions and attaches only the server-configured operator', async () => {
    request.headers.authorization = ['Bearer ', process.env.ADMIN_DEV_TOKEN].join('');
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(prisma.user.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { email: 'admin@example.test' },
    }));
    expect(prisma.userRole.upsert).toHaveBeenCalled();
    expect(request.adminUserId).toBe('user-1');
  });

  it('rejects a development token that is too short', async () => {
    process.env.ADMIN_DEV_TOKEN = 'short';
    request.headers.authorization = ['Bea', 'rer ', 'short'].join('');
    await expect(guard.canActivate(context)).resolves.toBe(false);
    expect(prisma.user.upsert).not.toHaveBeenCalled();
  });
});
