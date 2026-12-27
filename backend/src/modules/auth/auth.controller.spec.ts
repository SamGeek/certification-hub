import { Request, Response } from 'express';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

describe('AuthController cookies', () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const expires = new Date('2030-01-01T00:00:00.000Z');
  const auth = {
    login: jest.fn().mockResolvedValue({ session: 'session-token', csrf: 'csrf-token', expires }),
    logout: jest.fn().mockResolvedValue(undefined),
  } as unknown as AuthService;
  const controller = new AuthController(auth);

  beforeAll(() => { process.env.NODE_ENV = 'test'; });
  afterAll(() => {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  });
  beforeEach(() => jest.clearAllMocks());

  it('sets session and CSRF cookies for browser pages and API routes', async () => {
    const response = { cookie: jest.fn() } as unknown as Response;
    await controller.login({ email: 'user@example.test', password: 'password' }, response);

    for (const [name, value] of [
      ['ch_session', 'session-token'],
      ['ch_csrf', 'csrf-token'],
    ]) {
      expect(response.cookie).toHaveBeenCalledWith(name, value, {
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
        expires,
      });
    }
  });

  it('clears both cookies on logout using the same scope', async () => {
    const response = { clearCookie: jest.fn() } as unknown as Response;
    const request = {
      headers: { cookie: 'ch_session=session-token; ch_csrf=csrf-token' },
      get: jest.fn().mockReturnValue('csrf-token'),
    } as unknown as Request;
    await controller.logout(request, response);

    expect(auth.logout).toHaveBeenCalledWith('session-token', 'csrf-token');
    expect(response.clearCookie).toHaveBeenCalledWith('ch_session', {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
    });
    expect(response.clearCookie).toHaveBeenCalledWith('ch_csrf', {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
    });
  });
});
