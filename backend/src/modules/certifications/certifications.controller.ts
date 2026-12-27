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
import { CsrfGuard, Roles, RolesGuard, SessionAuthGuard } from '../auth/authz';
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

  @Get(':slug/questions')
  findPublicQuestions(@Param('slug') slug: string, @Query('page') page?: string) {
    return this.certificationsService.findPublicQuestions(slug, page);
  }

  @Get(':slug')
  findPublicBySlug(@Param('slug') slug: string) {
    return this.certificationsService.findPublicBySlug(slug);
  }

  @Post()
  @UseGuards(SessionAuthGuard, RolesGuard, CsrfGuard)
  @Roles('CONTENT_EDITOR')
  create(@Body() dto: CreateCertificationDto) {
    return this.certificationsService.create(dto);
  }

  @Patch(':id')
  @UseGuards(SessionAuthGuard, RolesGuard, CsrfGuard)
  @Roles('CONTENT_EDITOR')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateCertificationDto,
  ) {
    return this.certificationsService.update(id, dto);
  }

  @Patch(':id/publication')
  @UseGuards(SessionAuthGuard, RolesGuard, CsrfGuard)
  @Roles('CONTENT_EDITOR')
  setPublished(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdatePublicationDto,
  ) {
    return this.certificationsService.setPublished(id, dto.status);
  }
}
