import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards, UseInterceptors, UploadedFile } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { spawn } from 'node:child_process';
import { AuthenticatedRequest, CsrfGuard, Roles, RolesGuard, SessionAuthGuard } from '../auth/authz';
import { BuilderQuestionDto, CreateBuilderPackageDto, ReorderBuilderQuestionsDto } from './dto/question-builder.dto';
import { QuestionBuilderService } from './question-builder.service';

function actorId(request: AuthenticatedRequest): string {
  if (!request.authUserId) throw new BadRequestException('Authenticated actor is unavailable');
  return request.authUserId;
}

@Controller('admin/question-builder')
@UseGuards(SessionAuthGuard, RolesGuard, CsrfGuard)
@Roles('CONTENT_EDITOR')
export class QuestionBuilderController {
  constructor(private readonly builder: QuestionBuilderService) {}

  @Get('certifications')
  certifications() { return this.builder.listCertifications(); }

  @Get('packages')
  packages(@Query('certificationId', new ParseUUIDPipe()) certificationId: string) { return this.builder.listPackages(certificationId); }

  @Post('packages')
  createPackage(@Body() dto: CreateBuilderPackageDto, @Req() request: AuthenticatedRequest) {
    return this.builder.createPackage(dto.certificationId, dto.versionLabel, actorId(request));
  }

  @Get('packages/:packageId')
  getPackage(@Param('packageId', new ParseUUIDPipe()) packageId: string) { return this.builder.getPackage(packageId); }

  @Post('packages/:packageId/questions')
  addQuestion(@Param('packageId', new ParseUUIDPipe()) packageId: string, @Body() dto: BuilderQuestionDto) {
    return this.builder.addQuestion(packageId, dto);
  }

  @Put('packages/:packageId/questions/:questionId')
  updateQuestion(
    @Param('packageId', new ParseUUIDPipe()) packageId: string,
    @Param('questionId', new ParseUUIDPipe()) questionId: string,
    @Body() dto: BuilderQuestionDto,
  ) { return this.builder.updateQuestion(packageId, questionId, dto); }

  @Delete('packages/:packageId/questions/:questionId')
  deleteQuestion(
    @Param('packageId', new ParseUUIDPipe()) packageId: string,
    @Param('questionId', new ParseUUIDPipe()) questionId: string,
  ) { return this.builder.deleteQuestion(packageId, questionId); }

  @Put('packages/:packageId/reorder')
  reorder(
    @Param('packageId', new ParseUUIDPipe()) packageId: string,
    @Body() dto: ReorderBuilderQuestionsDto,
  ) { return this.builder.reorder(packageId, dto.questionIds); }

  @Post('packages/:packageId/validate')
  validatePackage(
    @Param('packageId', new ParseUUIDPipe()) packageId: string,
    @Req() request: AuthenticatedRequest,
  ) { return this.builder.validatePackage(packageId, actorId(request)); }

  @Post('packages/:packageId/publish')
  publishPackage(
    @Param('packageId', new ParseUUIDPipe()) packageId: string,
    @Req() request: AuthenticatedRequest,
  ) { return this.builder.publishPackage(packageId, actorId(request)); }

  @Post('extract-text')
  extractText(@Body('text') text: string) { return this.builder.extractText(text); }

  @Post('extract-image')
  @UseInterceptors(FileInterceptor('image', { storage: memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  async extractImage(@UploadedFile() file: { buffer: Buffer; mimetype: string } | undefined) {
    if (!file || !/^image\/(png|jpeg|webp)$/.test(file.mimetype)) throw new BadRequestException('A PNG, JPEG or WebP image is required');
    const text = await new Promise<string>((resolve, reject) => {
      const process = spawn('tesseract', ['stdin', 'stdout', '-l', 'eng'], { windowsHide: true });
      let stdout = '';
      let stderr = '';
      process.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
      process.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
      process.on('error', () => reject(new BadRequestException('OCR is unavailable')));
      process.on('close', (code) => code === 0 ? resolve(stdout) : reject(new BadRequestException(stderr.trim() || 'OCR could not process the image')));
      process.stdin.end(file.buffer);
    });
    return this.builder.extractText(text);
  }
}
