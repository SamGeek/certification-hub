import { Prisma, PrismaClient } from '@prisma/client';
import { main } from './bootstrap-admin.cli';
import { bootstrapFirstAdmin } from './bootstrap-admin';

jest.mock('@prisma/client', () => {
  const actual = jest.requireActual<typeof import('@prisma/client')>('@prisma/client');
  return { ...actual, PrismaClient: jest.fn() };
});
jest.mock('./bootstrap-admin', () => ({
  ...jest.requireActual<typeof import('./bootstrap-admin')>('./bootstrap-admin'),
  bootstrapFirstAdmin: jest.fn(),
}));

describe('bootstrap command', () => {
  const transaction = jest.fn();
  const disconnect = jest.fn();
  const env = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...env, BOOTSTRAP_ADMIN_CONFIRM: 'YES', BOOTSTRAP_ADMIN_EMAIL: ' Admin@Example.test ' };
    (PrismaClient as jest.Mock).mockImplementation(() => ({ $transaction: transaction, $disconnect: disconnect }));
    transaction.mockImplementation(async (callback) => callback('transaction'));
    jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });
  afterEach(() => {
    process.env = env;
    jest.restoreAllMocks();
  });

  it('requires explicit confirmation before connecting', async () => {
    delete process.env.BOOTSTRAP_ADMIN_CONFIRM;
    await expect(main()).rejects.toThrow(/BOOTSTRAP_ADMIN_CONFIRM/);
    expect(PrismaClient).not.toHaveBeenCalled();
  });

  it('runs in a read-committed transaction and disconnects', async () => {
    await main();
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
    expect(bootstrapFirstAdmin).toHaveBeenCalledWith('transaction', 'admin@example.test');
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('disconnects and does not report success when the transaction fails', async () => {
    transaction.mockRejectedValue(new Error('transaction failed'));
    await expect(main()).rejects.toThrow('transaction failed');
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(process.stdout.write).not.toHaveBeenCalled();
  });
});
