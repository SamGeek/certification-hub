import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthModule } from './modules/health/health.module';
import { PrismaModule } from './modules/prisma/prisma.module';
import { CertificationsModule } from './modules/certifications/certifications.module';
import { ImportsModule } from './modules/imports/imports.module';
import { AuthModule } from './modules/auth/auth.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env', '../.env'] }),
    PrismaModule,
    HealthModule,
    CertificationsModule,
    ImportsModule,
    AuthModule,
  ],
})
export class AppModule {}