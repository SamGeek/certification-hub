import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CertificationsModule } from './modules/certifications/certifications.module';
import { HealthModule } from './modules/health/health.module';
import { PrismaModule } from './modules/prisma/prisma.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env', '../.env'] }),
    PrismaModule,
    HealthModule,
    CertificationsModule,
  ],
})
export class AppModule {}
