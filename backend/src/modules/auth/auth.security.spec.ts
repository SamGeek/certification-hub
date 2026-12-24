import { ExecutionContext, ForbiddenException, HttpException } from '@nestjs/common';
import { Request } from 'express';
import { AuthRequestGuard, cookie, digest, equal, randomToken } from './auth.security';

describe('authentication request safeguards', () => {
  const originalOrigins = process.env.CORS_ORIGINS;
  let guard: AuthRequestGuard;
  const context = (origin: string | undefined, header = 'certification-hub', ip = '127.0.0.1', path = '/login') => ({
    switchToHttp: () => ({ getRequest: () => ({ headers: { origin }, get: () => header, ip, path, route: { path } }) }),
  }) as ExecutionContext;

  beforeEach(() => {
    process.env.CORS_ORIGINS = 'https://app.example.test, https://other.example.test:8443';
    guard = new AuthRequestGuard();
  });
  afterAll(() => {
    if (originalOrigins === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = originalOrigins;
  });

  it('requires an exact origin and the custom header', () => {
    expect(guard.canActivate(context('https://app.example.test'))).toBe(true);
    expect(guard.canActivate(context('https://other.example.test:8443'))).toBe(true);
    for (const origin of [undefined, 'null', 'http://app.example.test', 'https://app.example.test:8443', 'https://app.example.test.attacker.test', 'https://other.example.test']) {
      expect(() => guard.canActivate(context(origin))).toThrow(ForbiddenException);
    }
    expect(() => guard.canActivate(context('https://app.example.test', ''))).toThrow(ForbiddenException);
  });

  it('limits per IP and route, then resets after the window', () => {
    jest.useFakeTimers();
    try {
      const login = context('https://app.example.test');
      for (let i = 0; i < 20; i++) expect(guard.canActivate(login)).toBe(true);
      try {
        guard.canActivate(login);
        throw new Error('expected rate limit');
      } catch (error) {
        expect(error).toBeInstanceOf(HttpException);
        expect((error as HttpException).getStatus()).toBe(429);
      }
      expect(guard.canActivate(context('https://app.example.test', 'certification-hub', '127.0.0.2'))).toBe(true);
      expect(guard.canActivate(context('https://app.example.test', 'certification-hub', '127.0.0.1', '/register'))).toBe(true);
      jest.advanceTimersByTime(15 * 60 * 1000);
      expect(guard.canActivate(login)).toBe(true);
    } finally { jest.useRealTimers(); }
  });

  it('rejects duplicate cookies rather than choosing an attacker-supplied value', () => {
    const req = (header: string) => ({ headers: { cookie: header } }) as Request;
    expect(cookie(req('other=x; ch_session=abc'), 'ch_session')).toBe('abc');
    expect(cookie(req('ch_session=one; ch_session=two'), 'ch_session')).toBeUndefined();
    expect(cookie(req('ch_session_extra=abc'), 'ch_session')).toBeUndefined();
  });

  it('generates independent opaque tokens and compares digests safely', () => {
    const first = randomToken();
    const second = randomToken();
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second).not.toBe(first);
    expect(digest(first)).toMatch(/^[a-f0-9]{64}$/);
    expect(digest(first)).not.toBe(first);
    expect(equal(digest(first), digest(first))).toBe(true);
    expect(equal(digest(first), digest(second))).toBe(false);
    expect(equal('a', 'longer')).toBe(false);
  });
});
