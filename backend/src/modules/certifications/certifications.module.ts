import { Module } from '@nestjs/common';
import { AdminOnlyGuard } from './admin-only.guard';
import { CertificationsController } from './certifications.controller';
import { CertificationsService } from './certifications.service';

@Module({
  controllers: [CertificationsController],
  providers: [CertificationsService, AdminOnlyGuard],
  exports: [CertificationsService],
})
export class CertificationsModule {}
