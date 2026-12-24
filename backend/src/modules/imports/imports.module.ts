import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AdminOnlyGuard } from '../certifications/admin-only.guard';
import { ImportsController } from './imports.controller';
import { ImportsService } from './imports.service';

@Module({
  imports: [PrismaModule],
  controllers: [ImportsController],
  providers: [ImportsService, AdminOnlyGuard],
})
export class ImportsModule {}
