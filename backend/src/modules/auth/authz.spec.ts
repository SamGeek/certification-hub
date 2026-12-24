import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CsrfGuard, RolesGuard } from './authz';
import { digest } from './auth.security';

describe('authorization guards', () => {
  const csrf = 'c'.repeat(43);
  const originalOrigins = process.env.CORS_ORIGINS;
  const request = (method: string, values: Partial<{
    authRoles: ('USER' | 'CONTENT_EDITOR' | 'ADMIN')[];
    authCsrfHash: string;
    origin: string;
    marker: string;
    token: string;
  }> = {}) => ({
    method,
    authRoles: values.authRoles,
    authCsrfHash: values.authCsrfHash,
    headers: values.origin === undefined ? {} : { origin: values.origin },
    get: (name: string) => name === 'X-Requested-With' ? values.marker : name === 'X-CSRF-Token' ? values.token : undefined,
  });
  const context = (req: ReturnType<typeof request>, handler = {}, controller = {}) => ({
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => handler,
    getClass: () => controller,
  }) as unknown as ExecutionContext;

  afterAll(() => {
    if (originalOrigins === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = originalOrigins;
  });

  it('requires declared roles and makes ADMIN inherit CONTENT_EDITOR without promoting editors', () => {
    const requiredRoles = jest.fn().mockReturnValue(['CONTENT_EDITOR']);
    const reflector = { getAllAndOverride: requiredRoles } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(context(request('GET', { authRoles: ['ADMIN'] })))).toBe(true);
    expect(guard.canActivate(context(request('GET', { authRoles: ['CONTENT_EDITOR'] })))).toBe(true);
    expect(() => guard.canActivate(context(request('GET', { authRoles: ['USER'] })))).toThrow(ForbiddenException);
    requiredRoles.mockReturnValue(undefined);
    expect(() => guard.canActivate(context(request('GET', { authRoles: ['ADMIN'] })))).toThrow(ForbiddenException);
  });

  it('requires exact Origin, marker and session-bound CSRF token for mutations only', () => {
    process.env.CORS_ORIGINS = 'https://app.example.test';
    const guard = new CsrfGuard();
    expect(guard.canActivate(context(request('GET')))).toBe(true);
    const valid = request('POST', {
      origin: 'https://app.example.test',
      marker: 'certification-hub',
      token: csrf,
      authCsrfHash: digest(csrf),
    });
    expect(guard.canActivate(context(valid))).toBe(true);
    expect(() => guard.canActivate(context(request('POST', { ...valid, origin: 'https://attacker.example' })))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context(request('POST', { ...valid, marker: undefined })))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context(request('POST', {
      origin: 'https://app.example.test',
      marker: 'certification-hub',
      token: 'wrong',
      authCsrfHash: digest(csrf),
    })))).toThrow(UnauthorizedException);
  });
});
