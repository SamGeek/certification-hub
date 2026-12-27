import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { Roles, RolesGuard, SessionAuthGuard } from '../auth/authz';
import { CertificationsService } from './certifications.service';

@Controller('admin/certifications')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('CONTENT_EDITOR')
export class AdminCertificationsController {
  constructor(private readonly certificationsService: CertificationsService) {}

  @Get('by-slug/:slug')
  findBySlug(@Param('slug') slug: string) {
    return this.certificationsService.findAdminBySlug(slug);
  }
}
