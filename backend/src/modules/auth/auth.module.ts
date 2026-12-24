import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthMailer } from './auth.mailer';
import { AuthRequestGuard } from './auth.security';
import { AuthService } from './auth.service';

@Module({ controllers: [AuthController], providers: [AuthMailer, AuthRequestGuard, AuthService] })
export class AuthModule {}
