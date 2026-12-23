import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CertificationsService } from './certifications.service';
import { CatalogQueryDto } from './dto/catalog-query.dto';
import { CreateCertificationDto, SetPublicationDto, UpdateCertificationDto } from './dto/create-certification.dto';
import { AdminOnlyGuard } from './admin-only.guard';

@Controller('certifications')
export class CertificationsController {
  constructor(private readonly certifications: CertificationsService) {}

  @Get()
  findPublic(@Query() query: CatalogQueryDto) { return this.certifications.findPublic(query); }

  @Get(':slug')
  findPublicBySlug(@Param('slug') slug: string) { return this.certifications.findPublicBySlug(slug); }

  @Post()
  @UseGuards(AdminOnlyGuard)
  create(@Body() dto: CreateCertificationDto) { return this.certifications.create(dto); }

  @Patch(':id')
  @UseGuards(AdminOnlyGuard)
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateCertificationDto) {
    return this.certifications.update(id, dto);
  }

  @Patch(':id/publication')
  @UseGuards(AdminOnlyGuard)
  setPublished(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: SetPublicationDto) {
    return this.certifications.setPublished(id, dto.published);
  }
}
