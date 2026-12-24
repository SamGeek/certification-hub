import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard, SessionAuthGuard, CsrfGuard, REQUIRED_ROLES } from './authz';
import { AuthService } from './auth.service';
import { digest } from './auth.security';

function context(request: any, handler: object = {}) {
  return { switchToHttp: () => ({ getRequest: () => request }), getHandler: () => handler, getClass: () => ({}) } as any;
}
describe('session RBAC guards', () => {
  it('requires a valid server session and attaches identity and persisted roles', async () => {
    const session = { id: 's1', userId: 'u1', user: { roles: [{ role: { code: 'CONTENT_EDITOR' } }] } };
    const auth = { session: jest.fn().mockResolvedValue(session) };
    const req: any = { headers: { cookie: 'ch_session=' + 'x'.repeat(43) } };
    await expect(new SessionAuthGuard(auth as unknown as AuthService).canActivate(context(req))).resolves.toBe(true);
    expect(req.authUserId).toBe('u1');
    expect(req.authRoles).toEqual(['CONTENT_EDITOR']);
  });
  it('lets ADMIN inherit editor permissions but never elevates an editor to ADMIN', () => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(['CONTENT_EDITOR']) };
    const guard = new RolesGuard(reflector as unknown as Reflector);
    expect(guard.canActivate(context({ authRoles: ['ADMIN'] }))).toBe(true);
    reflector.getAllAndOverride.mockReturnValue(['ADMIN']);
    expect(() => guard.canActivate(context({ authRoles: ['CONTENT_EDITOR'] }))).toThrow(ForbiddenException);
  });
  it('denies routes with no explicit role policy', () => {
    const guard = new RolesGuard({ getAllAndOverride: () => undefined } as unknown as Reflector);
    expect(() => guard.canActivate(context({ authRoles: ['ADMIN'] }))).toThrow(ForbiddenException);
  });
  it('requires a matching CSRF token and trusted origin', async () => {
    const csrf = 'c'.repeat(43);
    const auth = { session: jest.fn().mockResolvedValue({ csrfHash: digest(csrf) }) };
    process.env.CORS_ORIGINS = 'http://localhost:3001';
    const req: any = { headers: { origin: 'http://localhost:3001', cookie: 'ch_session=' + 'x'.repeat(43), 'x-requested-with': 'certification-hub', 'x-csrf-token': csrf }, get(name: string) { return this.headers[name.toLowerCase()]; } };
    await expect(new CsrfGuard(auth as unknown as AuthService).canActivate(context(req))).resolves.toBe(true);
    req.headers['x-csrf-token'] = 'wrong';
    await expect(new CsrfGuard(auth as unknown as AuthService).canActivate(context(req))).rejects.toBeInstanceOf(UnauthorizedException);
    req.headers.origin = 'https://evil.example';
    await expect(new CsrfGuard(auth as unknown as AuthService).canActivate(context(req))).rejects.toBeInstanceOf(ForbiddenException);
  });
});
