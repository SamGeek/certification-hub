import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AdminOnlyGuard } from './admin-only.guard';
import { CatalogueQueryDto } from './dto/catalogue-query.dto';
import { CreateCertificationDto } from './dto/create-certification.dto';
import { UpdateCertificationDto } from './dto/update-certification.dto';
import { UpdatePublicationDto } from './dto/update-publication.dto';
import { CertificationsService } from './certifications.service';

@Controller('certifications')
export class CertificationsController {
  constructor(private readonly certificationsService: CertificationsService) {}

  @Get()
  findPublic(@Query() query: CatalogueQueryDto) {
    return this.certificationsService.findPublic(query);
  }

  @Get(':slug')
  findPublicBySlug(@Param('slug') slug: string) {
    return this.certificationsService.findPublicBySlug(slug);
  }

  @Post()
  @UseGuards(AdminOnlyGuard)
  create(@Body() dto: CreateCertificationDto) {
    return this.certificationsService.create(dto);
  }

  @Patch(':id')
  @UseGuards(AdminOnlyGuard)
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateCertificationDto,
  ) {
    return this.certificationsService.update(id, dto);
  }

  @Patch(':id/publication')
  @UseGuards(AdminOnlyGuard)
  setPublished(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdatePublicationDto,
  ) {
    return this.certificationsService.setPublished(id, dto.status);
  }
}
