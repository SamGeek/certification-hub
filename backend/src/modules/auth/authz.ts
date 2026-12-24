import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { RoleCode } from '@prisma/client';
import { AuthService } from './auth.service';
import { cookie, digest, equal } from './auth.security';

export const REQUIRED_ROLES = 'certification-hub:required-roles';
export const Roles = (...roles: RoleCode[]) => SetMetadata(REQUIRED_ROLES, roles);

export type AuthenticatedRequest = Request & {
  authUserId?: string;
  authRoles?: RoleCode[];
  authSessionId?: string;
};

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const session = await this.auth.session(cookie(req, 'ch_session'));
    req.authUserId = session.userId;
    req.authSessionId = session.id;
    req.authRoles = session.user.roles.map((item) => item.role.code);
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<RoleCode[]>(REQUIRED_ROLES, [context.getHandler(), context.getClass()]);
    if (!required?.length) throw new ForbiddenException('No authorization policy configured');
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const roles = new Set(req.authRoles ?? []);
    if (roles.has('ADMIN')) roles.add('CONTENT_EDITOR');
    if (!required.some((role) => roles.has(role))) throw new ForbiddenException('Insufficient permissions');
    return true;
  }
}

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
    const allowed = (process.env.CORS_ORIGINS ?? 'http://localhost:3001').split(',').map((v) => v.trim()).filter(Boolean);
    if (!req.headers.origin || !allowed.includes(req.headers.origin) || req.get('X-Requested-With') !== 'certification-hub') {
      throw new ForbiddenException('Invalid request origin');
    }
    const session = await this.auth.session(cookie(req, 'ch_session'));
    const csrf = req.get('X-CSRF-Token');
    if (!csrf || !equal(digest(csrf), session.csrfHash)) throw new UnauthorizedException('Invalid CSRF token');
    return true;
  }
}
