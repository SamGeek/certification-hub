import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthMailer } from './auth.mailer';
import { AuthRequestGuard } from './auth.security';
import { AuthService } from './auth.service';
import { CsrfGuard, RolesGuard, SessionAuthGuard } from './authz';

@Module({
  controllers: [AuthController],
  providers: [AuthMailer, AuthRequestGuard, AuthService, SessionAuthGuard, RolesGuard, CsrfGuard],
  exports: [AuthService, SessionAuthGuard, RolesGuard, CsrfGuard],
})
export class AuthModule {}
