import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RoleCode } from '@prisma/client';
import { Request } from 'express';
import { AuthService } from './auth.service';
import { cookie, digest, equal } from './auth.security';

export const REQUIRED_ROLES = 'certification-hub:required-roles';
export const Roles = (...roles: RoleCode[]) => SetMetadata(REQUIRED_ROLES, roles);

export type AuthenticatedRequest = Request & {
  authUserId?: string;
  authRoles?: RoleCode[];
  authCsrfHash?: string;
};

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const session = await this.auth.session(cookie(request, 'ch_session'));
    request.authUserId = session.userId;
    request.authRoles = session.user.roles.map(({ role }) => role.code);
    request.authCsrfHash = session.csrfHash;
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<RoleCode[]>(REQUIRED_ROLES, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required?.length) throw new ForbiddenException('No authorization policy configured');

    const roles = new Set(context.switchToHttp().getRequest<AuthenticatedRequest>().authRoles ?? []);
    if (roles.has('ADMIN')) roles.add('CONTENT_EDITOR');
    if (!required.some((role) => roles.has(role))) throw new ForbiddenException('Insufficient permissions');
    return true;
  }
}

@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return true;

    const allowedOrigins = (process.env.CORS_ORIGINS ?? 'http://localhost:3001')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
    if (
      !request.headers.origin
      || !allowedOrigins.includes(request.headers.origin)
      || request.get('X-Requested-With') !== 'certification-hub'
    ) {
      throw new ForbiddenException('Invalid request origin');
    }

    const csrf = request.get('X-CSRF-Token');
    if (!csrf || !request.authCsrfHash || !equal(digest(csrf), request.authCsrfHash)) {
      throw new UnauthorizedException('Invalid CSRF token');
    }
    return true;
  }
}
