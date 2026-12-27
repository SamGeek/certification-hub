import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { CsrfGuard, Roles, RolesGuard, SessionAuthGuard } from '../auth/authz';
import { CertificationsService } from './certifications.service';
import { CreateProviderDto } from './dto/create-provider.dto';

@Controller('admin/providers')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('CONTENT_EDITOR')
export class ProvidersController {
  constructor(private readonly certificationsService: CertificationsService) {}

  @Get()
  findAll() {
    return this.certificationsService.findProviders();
  }

  @Post()
  @UseGuards(CsrfGuard)
  create(@Body() dto: CreateProviderDto) {
    return this.certificationsService.createProvider(dto);
  }
}
