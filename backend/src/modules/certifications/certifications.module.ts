import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CertificationsController } from './certifications.controller';
import { CertificationsService } from './certifications.service';
import { ProvidersController } from './providers.controller';
import { AdminCertificationsController } from './admin-certifications.controller';

@Module({
  imports: [AuthModule],
  controllers: [CertificationsController, ProvidersController, AdminCertificationsController],
  providers: [CertificationsService],
})
export class CertificationsModule {}
