import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

/**
 * Fail-closed boundary until the Identity module supplies a verified principal
 * and ADMIN role. Never replace this with a client-provided role/header.
 */
@Injectable()
export class AdminOnlyGuard implements CanActivate {
  canActivate(_context: ExecutionContext): boolean {
    throw new ForbiddenException(
      'Administration is disabled until server-side Identity/RBAC is integrated.',
    );
  }
}
