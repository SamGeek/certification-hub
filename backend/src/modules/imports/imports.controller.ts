import {
  BadRequestException,
  CallHandler,
  Controller,
  ExecutionContext,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Delete,
  NestInterceptor,
  Post,
  Query,
  Req,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
  Body,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { randomUUID } from 'node:crypto';
import { mkdirSync, promises as fs } from 'node:fs';
import { join } from 'node:path';
import { AuthenticatedRequest, CsrfGuard, Roles, RolesGuard, SessionAuthGuard } from '../auth/authz';
import { privateStorageRoot } from './private-storage';
import { CreatePackageDto } from './dto/create-package.dto';
import { ReviewImportDto } from './dto/review-import.dto';
import { ImportsService } from './imports.service';
import { MAX_FILE_BYTES } from './import-limits';
import { catchError, from, mergeMap, Observable, throwError } from 'rxjs';

type UploadedPdf = { path: string; originalname: string; mimetype: string; size: number };

class StagingCleanupInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(catchError((error: unknown) => {
      const request = context.switchToHttp().getRequest<{ files?: UploadedPdf[] }>();
      return from(Promise.all((request.files ?? []).map((file) =>
        fs.rm(file.path, { force: true }).catch(() => undefined),
      ))).pipe(mergeMap(() => throwError(() => error)));
    }));
  }
}

function actorId(request: AuthenticatedRequest): string {
  if (!request.authUserId) throw new BadRequestException('Authenticated actor is unavailable');
  return request.authUserId;
}

const pdfUpload = FilesInterceptor('files', 5, {
  storage: diskStorage({
    destination: (_request, _file, callback) => {
      try {
        const staging = join(privateStorageRoot(), 'staging');
        mkdirSync(staging, { recursive: true, mode: 0o700 });
        callback(null, staging);
      } catch (error) {
        callback(error as Error, '');
      }
    },
    filename: (_request, _file, callback) => callback(null, `${randomUUID()}.upload`),
  }),
  limits: { fileSize: MAX_FILE_BYTES, files: 5, fields: 0, parts: 5 },
  fileFilter: (_request, file, callback) => {
    if (file.mimetype !== 'application/pdf' || !file.originalname.toLowerCase().endsWith('.pdf')) {
      callback(new BadRequestException('Only PDF files are accepted'), false);
      return;
    }
    callback(null, true);
  },
});

@Controller('admin/imports')
@UseGuards(SessionAuthGuard, RolesGuard, CsrfGuard)
@Roles('CONTENT_EDITOR')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Get('certifications')
  listCertifications() {
    return this.imports.listCertifications();
  }

  @Get('packages')
  listPackages(@Query('certificationId', new ParseUUIDPipe()) certificationId: string) {
    return this.imports.listPackages(certificationId);
  }

  @Get('certifications/:certificationId/orphan-packages')
  listOrphanPackages(@Param('certificationId', new ParseUUIDPipe()) certificationId: string) {
    return this.imports.listOrphanPackages(certificationId);
  }

  @Delete('packages/:packageId')
  deleteOrphanPackage(
    @Param('packageId', new ParseUUIDPipe()) packageId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.imports.deleteOrphanPackage(packageId, actorId(request));
  }

  @Post('packages')
  createPackage(@Body() dto: CreatePackageDto, @Req() request: AuthenticatedRequest) {
    return this.imports.createPackage(dto, actorId(request));
  }

  @Post('packages/:packageId/files')
  @HttpCode(202)
  @UseInterceptors(new StagingCleanupInterceptor(), pdfUpload)
  uploadFiles(
    @Param('packageId', new ParseUUIDPipe()) packageId: string,
    @UploadedFiles() files: UploadedPdf[] | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.imports.createImportGroup(packageId, actorId(request), files ?? []);
  }

  @Get('batches')
  listBatches(@Query('certificationId') certificationId?: string) {
    if (certificationId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(certificationId)) {
      throw new BadRequestException('Invalid certification ID');
    }
    return this.imports.listImportGroups(certificationId);
  }

  @Get('batches/:batchId')
  getBatch(@Param('batchId', new ParseUUIDPipe()) batchId: string) {
    return this.imports.getImportGroup(batchId);
  }

  @Delete('batches/:batchId')
  deleteBatch(
    @Param('batchId', new ParseUUIDPipe()) batchId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.imports.deleteImportGroup(batchId, actorId(request));
  }

  @Post('batches/:batchId/retry')
  @HttpCode(202)
  retryBatch(@Param('batchId', new ParseUUIDPipe()) batchId: string) {
    return this.imports.retryImportGroup(batchId);
  }

  @Post('batches/:batchId/review')
  reviewBatch(
    @Param('batchId', new ParseUUIDPipe()) batchId: string,
    @Body() dto: ReviewImportDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.imports.reviewImportGroup(batchId, actorId(request), dto);
  }

  @Post('batches/:batchId/validate')
  validateBatch(
    @Param('batchId', new ParseUUIDPipe()) batchId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.imports.validateImportGroup(batchId, actorId(request));
  }

  @Post('packages/:packageId/publish')
  publishPackage(
    @Param('packageId', new ParseUUIDPipe()) packageId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.imports.publishPackage(packageId, actorId(request));
  }
}
