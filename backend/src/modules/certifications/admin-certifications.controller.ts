import { Body, Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { CsrfGuard, Roles, RolesGuard, SessionAuthGuard } from '../auth/authz';
import { CertificationsService } from './certifications.service';
import { UpdateCatalogueSettingsDto } from './dto/update-catalogue-settings.dto';

@Controller('admin/certifications')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('CONTENT_EDITOR')
export class AdminCertificationsController {
  constructor(private readonly certificationsService: CertificationsService) {}

  @Get('by-slug/:slug')
  findBySlug(@Param('slug') slug: string) {
    return this.certificationsService.findAdminBySlug(slug);
  }

  @Get('catalogue-settings')
  getCatalogueSettings() {
    return this.certificationsService.getCatalogueSettings();
  }

  @Patch('catalogue-settings')
  @UseGuards(CsrfGuard)
  updateCatalogueSettings(@Body() dto: UpdateCatalogueSettingsDto) {
    return this.certificationsService.updateCatalogueSettings(dto.defaultPriceMinor, dto.defaultCurrency);
  }
}
