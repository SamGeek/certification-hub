import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ExtractionMethod,
  ImportStatus,
  PageResultStatus,
  PackageStatus,
  Prisma,
  QuestionType,
  ReviewStatus,
  WarningSeverity,
} from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync, promises as fs } from 'node:fs';
import { open } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePackageDto } from './dto/create-package.dto';
import { ReviewImportDto } from './dto/review-import.dto';
import { parseDocumentQuestions } from './question-parser';
import { privateDocumentPath, privateStorageRoot } from './private-storage';
import { MAX_FILE_BYTES, pdfPageCount } from './import-limits';
import { selectOcrLanguages } from './ocr-languages';

const executeFile = promisify(execFile);

type StagedUpload = {
  path: string;
  originalname: string;
  mimetype: string;
  size: number;
};

@Injectable()
export class ImportsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ImportsService.name);
  private processing = false;
  private workerTimer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    this.workerTimer = setInterval(() => {
      void this.processNextQueuedBatch().catch((error: unknown) =>
        this.logger.error('The import worker encountered an unexpected error', error),
      );
    }, 1500);
    this.workerTimer.unref();
    void this.processNextQueuedBatch().catch((error: unknown) =>
      this.logger.error('The import worker failed to start', error),
    );
  }

  onModuleDestroy(): void {
    if (this.workerTimer) clearInterval(this.workerTimer);
  }

  async listCertifications() {
    return this.prisma.certification.findMany({
      where: { status: { not: 'ARCHIVED' } },
      select: {
        id: true,
        code: true,
        name: true,
        status: true,
        provider: { select: { name: true } },
      },
      orderBy: [{ name: 'asc' }, { code: 'asc' }],
    });
  }

  async listPackages(certificationId: string) {
    return this.prisma.contentPackage.findMany({
      where: { certificationId },
      select: {
        id: true,
        versionLabel: true,
        status: true,
        createdAt: true,
        _count: { select: { documents: true, questions: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createPackage(dto: CreatePackageDto, actorId: string) {
    const certification = await this.prisma.certification.findUnique({
      where: { id: dto.certificationId },
      select: { id: true, status: true },
    });
    if (!certification || certification.status === 'ARCHIVED') {
      throw new NotFoundException('Certification not found');
    }

    try {
      return await this.prisma.contentPackage.create({
        data: {
          certificationId: dto.certificationId,
          versionLabel: dto.versionLabel,
          createdById: actorId,
        },
        select: { id: true, versionLabel: true, status: true },
      });
    } catch (error) {
      if (this.isPrismaCode(error, 'P2002')) {
        throw new ConflictException('That package version already exists for this certification');
      }
      throw error;
    }
  }

  async createImportGroup(
    packageId: string,
    actorId: string,
    uploads: StagedUpload[],
  ): Promise<{ id: string; status: string; files: Array<{ batchId: string; filename: string }> }> {
    if (uploads.length < 1 || uploads.length > 5) {
      await this.removeStaged(uploads);
      throw new BadRequestException('Select between one and five PDF files');
    }

    const finalizedKeys: string[] = [];
    try {
      const contentPackage = await this.prisma.contentPackage.findUnique({
        where: { id: packageId },
        select: { id: true, status: true },
      });
      if (!contentPackage || !['DRAFT', 'IMPORTING', 'IN_REVIEW'].includes(contentPackage.status)) {
        throw new ConflictException('This content package no longer accepts PDF imports');
      }

      const prepared: Array<{
        upload: StagedUpload;
        originalFilename: string;
        sha256: string;
        blobKey: string;
      }> = [];
      const seenHashes = new Set<string>();
      for (const upload of uploads) {
        const originalFilename = this.cleanFilename(upload.originalname);
        if (
          !originalFilename.toLowerCase().endsWith('.pdf')
          || upload.mimetype !== 'application/pdf'
          || upload.size < 8
          || upload.size > MAX_FILE_BYTES
        ) {
          throw new BadRequestException('Each upload must be a non-empty PDF of at most 50 MiB');
        }
        const handle = await open(upload.path, 'r');
        const signature = Buffer.alloc(5);
        try {
          await handle.read(signature, 0, signature.length, 0);
        } finally {
          await handle.close();
        }
        if (signature.toString('ascii') !== '%PDF-') {
          throw new BadRequestException(`${originalFilename} is not a valid PDF file`);
        }

        const sha256 = await this.sha256(upload.path);
        if (seenHashes.has(sha256)) {
          throw new ConflictException('The upload contains the same PDF more than once');
        }
        seenHashes.add(sha256);
        const duplicate = await this.prisma.sourceDocument.findFirst({
          where: { contentPackageId: packageId, sha256 },
          select: { id: true },
        });
        if (duplicate) {
          throw new ConflictException(`${originalFilename} was already imported into this package`);
        }
        const blobKey = `${randomUUID()}.pdf`;
        const finalPath = privateDocumentPath(blobKey);
        await fs.rename(upload.path, finalPath);
        finalizedKeys.push(blobKey);
        await fs.chmod(finalPath, 0o600);
        prepared.push({ upload, originalFilename, sha256, blobKey });
      }

      const group = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM certifications WHERE id = (
          SELECT certification_id FROM content_packages WHERE id = ${packageId}::uuid
        ) FOR UPDATE`;
        const packageUpdate = await tx.contentPackage.updateMany({
          where: { id: packageId, status: { in: ['DRAFT', 'IMPORTING', 'IN_REVIEW'] } },
          data: { status: 'IMPORTING' },
        });
        if (packageUpdate.count === 0) {
          throw new ConflictException('This content package no longer accepts PDF imports');
        }
        const createdGroup = await tx.importGroup.create({
          data: { contentPackageId: packageId, createdById: actorId },
          select: { id: true },
        });
        const batchIds: string[] = [];
        for (const item of prepared) {
          const document = await tx.sourceDocument.create({
            data: {
              contentPackageId: packageId,
              originalFilename: item.originalFilename,
              blobKey: item.blobKey,
              mimeType: 'application/pdf',
              sizeBytes: BigInt(item.upload.size),
              sha256: item.sha256,
              uploadedById: actorId,
            },
            select: { id: true },
          });
          const batch = await tx.importBatch.create({
            data: {
              importGroupId: createdGroup.id,
              sourceDocumentId: document.id,
              contentPackageId: packageId,
            },
            select: { id: true },
          });
          batchIds.push(batch.id);
        }
        return { id: createdGroup.id, batchIds };
      });

      return {
        id: group.id,
        status: 'QUEUED',
        files: group.batchIds.map((batchId, index) => ({
          batchId,
          filename: prepared[index].originalFilename,
        })),
      };
    } catch (error) {
      await Promise.all(finalizedKeys.map((key) => fs.rm(privateDocumentPath(key), { force: true })));
      if (this.isPrismaCode(error, 'P2002')) {
        throw new ConflictException('A PDF in this upload was already imported into the package');
      }
      throw error;
    } finally {
      await this.removeStaged(uploads);
    }
  }

  async listImportGroups(certificationId?: string) {
    const groups = await this.prisma.importGroup.findMany({
      where: certificationId ? { contentPackage: { certificationId } } : undefined,
      include: {
        contentPackage: {
          select: {
            id: true,
            versionLabel: true,
            status: true,
            certification: { select: { id: true, code: true, name: true } },
          },
        },
        batches: {
          select: {
            id: true,
            status: true,
            pagesTotal: true,
            questionsDetected: true,
            questionsAccepted: true,
            warningsCount: true,
            errorSummary: true,
            _count: { select: { pageResults: true } },
            sourceDocument: { select: { originalFilename: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return groups.map((group) => ({
      id: group.id,
      createdAt: group.createdAt,
      deletionPending: group.deletionRequestedAt !== null,
      certification: group.contentPackage.certification,
      contentPackage: {
        id: group.contentPackage.id,
        versionLabel: group.contentPackage.versionLabel,
        status: group.contentPackage.status,
      },
      status: this.groupStatus(group.batches.map((batch) => batch.status), group.contentPackage.status),
      files: group.batches.map((batch) => ({
        batchId: batch.id,
        filename: batch.sourceDocument.originalFilename,
        status: batch.status,
        pagesTotal: batch.pagesTotal,
        questionsDetected: batch.questionsDetected,
        questionsAccepted: batch.questionsAccepted,
        warningsCount: batch.warningsCount,
        pagesProcessed: batch._count.pageResults,
        errorSummary: batch.errorSummary,
      })),
    }));
  }

  async getImportGroup(groupId: string) {
    const group = await this.prisma.importGroup.findUnique({
      where: { id: groupId },
      include: {
        contentPackage: {
          select: {
            id: true,
            versionLabel: true,
            status: true,
            certification: { select: { id: true, code: true, name: true } },
          },
        },
        batches: {
          include: {
            sourceDocument: { select: { originalFilename: true, sizeBytes: true } },
            pageResults: { orderBy: { pageNumber: 'asc' } },
            questions: {
              include: {
                answerOptions: { orderBy: { displayOrder: 'asc' } },
                explanation: true,
                importWarnings: { orderBy: { createdAt: 'asc' } },
              },
              orderBy: { displayOrder: 'asc' },
            },
            warnings: { orderBy: [{ pageNumber: 'asc' }, { createdAt: 'asc' }] },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!group) throw new NotFoundException('Import batch not found');
    return {
      id: group.id,
      createdAt: group.createdAt,
      deletionPending: group.deletionRequestedAt !== null,
      status: this.groupStatus(group.batches.map((batch) => batch.status), group.contentPackage.status),
      certification: group.contentPackage.certification,
      contentPackage: {
        id: group.contentPackage.id,
        versionLabel: group.contentPackage.versionLabel,
        status: group.contentPackage.status,
      },
      files: group.batches.map((batch) => ({
        id: batch.id,
        filename: batch.sourceDocument.originalFilename,
        sizeBytes: batch.sourceDocument.sizeBytes.toString(),
        status: batch.status,
        retryCount: batch.retryCount,
        pagesTotal: batch.pagesTotal,
        questionsDetected: batch.questionsDetected,
        questionsAccepted: batch.questionsAccepted,
        warningsCount: batch.warningsCount,
        errorSummary: batch.errorSummary,
        pages: batch.pageResults.map((page) => ({
          id: page.id,
          pageNumber: page.pageNumber,
          method: page.extractionMethod,
          status: page.status,
          confidence: page.confidence?.toString() ?? null,
          warningCodes: page.warningCodes,
          text: page.extractedText,
        })),
        questions: batch.questions.map((question) => ({
          id: question.id,
          sourceFilename: batch.sourceDocument.originalFilename,
          sourcePageId: batch.pageResults.find((page) => page.pageNumber === question.sourcePageStart)?.id ?? null,
          sourcePageStart: question.sourcePageStart,
          sourcePageEnd: question.sourcePageEnd,
          type: question.questionType,
          questionText: question.questionText,
          reviewStatus: question.reviewStatus,
          answerOptions: question.answerOptions.map((option) => ({
            id: option.id,
            optionKey: option.optionKey,
            optionText: option.optionText,
            isCorrect: option.isCorrect,
          })),
          explanationText: question.explanation?.explanationText ?? null,
          warnings: question.importWarnings,
        })),
        warnings: batch.warnings,
      })),
    };
  }

  async listOrphanPackages(certificationId: string) {
    return this.prisma.contentPackage.findMany({
      where: { certificationId, importGroups: { none: {} } },
      select: {
        id: true,
        versionLabel: true,
        status: true,
        createdAt: true,
        _count: { select: { documents: true, questions: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async deleteOrphanPackage(packageId: string, actorId: string): Promise<{ id: string; status: 'DELETED' }> {
    return this.deleteContentPackage(packageId, actorId, undefined, true);
  }

  async deleteImportGroup(groupId: string, actorId: string): Promise<{ id: string; status: 'DELETED' }> {
    const group = await this.prisma.importGroup.findUnique({
      where: { id: groupId },
      select: { contentPackageId: true },
    });
    if (!group) throw new NotFoundException('Import batch not found');
    await this.deleteContentPackage(group.contentPackageId, actorId, groupId);
    return { id: groupId, status: 'DELETED' };
  }

  private async deleteContentPackage(
    packageId: string,
    actorId: string,
    requestedGroupId?: string,
    requireOrphan = false,
  ): Promise<{ id: string; status: 'DELETED' }> {
    const initial = await this.prisma.contentPackage.findUnique({
      where: { id: packageId },
      select: { certificationId: true },
    });
    if (!initial) throw new NotFoundException('Content package not found');

    const deletion = await this.prisma.$transaction(async (tx) => {
      await this.lockCertification(tx, initial.certificationId);
      await tx.$queryRaw`SELECT id FROM import_groups WHERE content_package_id = ${packageId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM content_packages WHERE id = ${packageId}::uuid FOR UPDATE`;
      const packageRecord = await tx.contentPackage.findUnique({
        where: { id: packageId },
        select: {
          id: true,
          certificationId: true,
          status: true,
          documents: {
            select: { blobKey: true, importBatches: { select: { id: true, status: true } } },
          },
          importGroups: { select: { id: true } },
          questions: {
            select: {
              id: true,
              isPublished: true,
              reviewStatus: true,
              freeSelections: { select: { id: true } },
              sessionQuestions: { select: { id: true } },
            },
          },
          _count: {
            select: { orders: true, entitlements: true, practiceSessions: true, examSessions: true, pdfExports: true },
          },
        },
      });
      if (!packageRecord) throw new NotFoundException('Content package not found');
      if (requestedGroupId) {
        const group = await tx.importGroup.findUnique({
          where: { id: requestedGroupId },
          select: { contentPackageId: true },
        });
        if (!group || group.contentPackageId !== packageId) throw new NotFoundException('Import batch not found');
      }
      if (requireOrphan && packageRecord.importGroups.length > 0) {
        throw new ConflictException('This version has an import group and is not orphaned');
      }
      if (['APPROVED', 'PUBLISHED', 'SUPERSEDED'].includes(packageRecord.status)) {
        throw new ConflictException('This approved or published version cannot be deleted');
      }
      const batches = packageRecord.documents.flatMap((document) => document.importBatches);
      if (batches.some((batch) => batch.status === 'PROCESSING')) {
        throw new ConflictException('Wait for active PDF processing to finish, then retry the deletion');
      }
      if (Object.values(packageRecord._count).some((count) => count > 0)) {
        throw new ConflictException('This version is referenced by an order, entitlement, session or export and cannot be deleted');
      }
      if (packageRecord.questions.some((question) => question.isPublished
        || question.reviewStatus === 'APPROVED'
        || question.freeSelections.length > 0
        || question.sessionQuestions.length > 0)) {
        throw new ConflictException('This version contains published or referenced questions and cannot be deleted');
      }

      if (packageRecord.importGroups.length) {
        await tx.importGroup.updateMany({
          where: { contentPackageId: packageId },
          data: { deletionRequestedAt: new Date() },
        });
      }
      await tx.contentPackage.update({ where: { id: packageId }, data: { status: 'REJECTED' } });
      return {
        batchIds: batches.map((batch) => batch.id),
        documents: packageRecord.documents.map((document) => document.blobKey),
        groupIds: packageRecord.importGroups.map((group) => group.id),
      };
    });

    try {
      await Promise.all(deletion.documents.map((blobKey) => fs.rm(privateDocumentPath(blobKey), { force: true })));
      const staging = join(privateStorageRoot(), 'staging');
      let stagedFiles: string[];
      try {
        stagedFiles = await fs.readdir(staging);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        stagedFiles = [];
      }
      await Promise.all(stagedFiles
        .filter((filename) => deletion.batchIds.some((batchId) => filename.startsWith(`${batchId}-`)))
        .map((filename) => fs.rm(join(staging, filename), { force: true, recursive: true })));
    } catch (error) {
      this.logger.error(`Content package ${packageId} storage cleanup is pending`, error);
      throw new ServiceUnavailableException('Deletion is pending because private files could not be cleaned up. Retry the deletion.');
    }

    await this.prisma.$transaction(async (tx) => {
      await this.lockCertification(tx, initial.certificationId);
      await tx.$queryRaw`SELECT id FROM content_packages WHERE id = ${packageId}::uuid FOR UPDATE`;
      const current = await tx.contentPackage.findUnique({
        where: { id: packageId },
        select: { status: true, importGroups: { select: { id: true } } },
      });
      if (!current) return;
      if (current.status !== 'REJECTED' || current.importGroups.some((group) => !deletion.groupIds.includes(group.id))) {
        throw new ConflictException('Version deletion is no longer pending');
      }
      await tx.dumpQuestion.deleteMany({ where: { contentPackageId: packageId } });
      await tx.contentPackage.delete({ where: { id: packageId } });
      await tx.auditEvent.create({
        data: {
          actorUserId: actorId,
          action: requestedGroupId ? 'IMPORT_GROUP_DELETED' : 'ORPHAN_PACKAGE_DELETED',
          entityType: requestedGroupId ? 'IMPORT_GROUP' : 'CONTENT_PACKAGE',
          entityId: requestedGroupId ?? packageId,
          metadata: { packageId, batchCount: deletion.batchIds.length },
        },
      });
    });
    return { id: requestedGroupId ?? packageId, status: 'DELETED' };
  }

  async retryImportGroup(groupId: string) {
    const group = await this.prisma.importGroup.findUnique({
      where: { id: groupId },
      include: { contentPackage: { select: { status: true } }, batches: { select: { id: true, status: true } } },
    });
    if (!group) throw new NotFoundException('Import batch not found');
    if (group.deletionRequestedAt) {
      throw new ConflictException('Import group deletion is pending');
    }
    if (['APPROVED', 'PUBLISHED', 'SUPERSEDED'].includes(group.contentPackage.status)) {
      throw new ConflictException('Validated content cannot be retried');
    }
    const failedIds = group.batches.filter((batch) => batch.status === 'FAILED').map((batch) => batch.id);
    if (failedIds.length > 0) {
      await this.prisma.importBatch.updateMany({
        where: { id: { in: failedIds }, status: 'FAILED' },
        data: {
          status: 'QUEUED',
          retryCount: { increment: 1 },
          errorSummary: null,
          completedAt: null,
        },
      });
      await this.prisma.contentPackage.updateMany({
        where: { importGroups: { some: { id: groupId } }, status: { in: ['IN_REVIEW', 'IMPORTING'] } },
        data: { status: 'IMPORTING' },
      });
    }
    return { id: groupId, status: 'QUEUED', queuedFiles: failedIds.length };
  }

  async reviewImportGroup(groupId: string, actorId: string, dto: ReviewImportDto) {
    const group = await this.prisma.importGroup.findUnique({
      where: { id: groupId },
      include: {
        contentPackage: { select: { id: true, certificationId: true, status: true } },
        batches: {
          select: {
            id: true,
            status: true,
            questions: { select: { id: true } },
            pageResults: { select: { id: true, pageNumber: true } },
          },
        },
      },
    });
    if (!group) throw new NotFoundException('Import batch not found');
    if (!['IN_REVIEW', 'IMPORTING'].includes(group.contentPackage.status)) {
      throw new ConflictException('This content package is not open for review');
    }
    if (group.batches.some((batch) => batch.status !== 'IN_REVIEW')) {
      throw new ConflictException('Wait for all files to finish processing before reviewing');
    }

    const batchIds = group.batches.map((batch) => batch.id);
    const questionIds = new Set(group.batches.flatMap((batch) => batch.questions.map((question) => question.id)));
    if (dto.questions.some((question) =>
      (question.id && !questionIds.has(question.id))
      || (!question.id && (!question.sourcePageId || !question.idempotencyKey))
      || (!question.id && question.sourcePageId
        && !group.batches.some((batch) =>
          batch.pageResults.some((page) => page.id === question.sourcePageId),
        )),
    )) {
      throw new BadRequestException('A question does not belong to this import batch');
    }
    const idempotencyKeys = dto.questions.flatMap((question) =>
      question.idempotencyKey ? [question.idempotencyKey] : [],
    );
    if (new Set(idempotencyKeys).size !== idempotencyKeys.length) {
      throw new BadRequestException('A manual question idempotency key cannot be repeated');
    }
    const pageIds = [...new Set(dto.reviewedPageResultIds ?? [])];
    const warningIds = dto.resolvedWarningIds ?? [];

    await this.prisma.$transaction(async (tx) => {
      await this.lockCertification(tx, group.contentPackage.certificationId);
      const currentGroup = await tx.importGroup.findUnique({
        where: { id: groupId },
        select: { deletionRequestedAt: true },
      });
      if (!currentGroup || currentGroup.deletionRequestedAt) {
        throw new ConflictException('Import group deletion is pending');
      }
      const currentPackage = await tx.contentPackage.findUnique({
        where: { id: group.contentPackage.id },
        select: { status: true },
      });
      if (!currentPackage || !['IN_REVIEW', 'IMPORTING'].includes(currentPackage.status)) {
        throw new ConflictException('This content package is no longer open for review');
      }
      const currentBatches = await tx.importBatch.findMany({
        where: { importGroupId: groupId },
        select: { id: true, status: true },
      });
      if (
        currentBatches.length !== batchIds.length
        || currentBatches.some((batch) => batch.status !== 'IN_REVIEW')
      ) {
        throw new ConflictException('Wait for all files to finish processing before reviewing');
      }
      for (const item of dto.questions) {
        let questionId = item.id;
        if (questionId) {
          await tx.dumpQuestion.update({
            where: { id: questionId },
            data: {
              questionText: item.questionText,
              reviewStatus: item.reviewStatus as ReviewStatus,
              questionType: item.answerOptions.filter((option) => option.isCorrect).length > 1
                ? QuestionType.MULTIPLE_CHOICE
                : QuestionType.SINGLE_CHOICE,
            },
          });
        } else {
          const sourceBatch = group.batches.find((batch) =>
            batch.pageResults.some((page) => page.id === item.sourcePageId),
          );
          const sourcePage = sourceBatch?.pageResults.find((page) => page.id === item.sourcePageId);
          if (!sourceBatch || !sourcePage || !item.idempotencyKey) {
            throw new BadRequestException('New questions must reference a source page in this batch');
          }
          await tx.$queryRaw`SELECT id FROM content_packages WHERE id = ${group.contentPackage.id}::uuid FOR UPDATE`;
          const reference = await tx.dumpQuestion.findUnique({
            where: {
              importBatchId_reviewIdempotencyKey: {
                importBatchId: sourceBatch.id,
                reviewIdempotencyKey: item.idempotencyKey,
              },
            },
            select: { id: true },
          });
          if (reference) {
            questionId = reference.id;
            await tx.dumpQuestion.update({
              where: { id: questionId },
              data: {
                questionText: item.questionText,
                reviewStatus: item.reviewStatus as ReviewStatus,
                questionType: item.answerOptions.filter((option) => option.isCorrect).length > 1
                  ? QuestionType.MULTIPLE_CHOICE
                  : QuestionType.SINGLE_CHOICE,
              },
            });
          } else {
            const maxOrder = await tx.dumpQuestion.aggregate({
              where: { contentPackageId: group.contentPackage.id },
              _max: { displayOrder: true },
            });
            const created = await tx.dumpQuestion.create({
              data: {
                contentPackageId: group.contentPackage.id,
                importBatchId: sourceBatch.id,
                sourcePageStart: sourcePage.pageNumber,
                sourcePageEnd: sourcePage.pageNumber,
                reviewIdempotencyKey: item.idempotencyKey,
                questionType: item.answerOptions.filter((option) => option.isCorrect).length > 1
                  ? QuestionType.MULTIPLE_CHOICE
                  : QuestionType.SINGLE_CHOICE,
                questionText: item.questionText,
                displayOrder: (maxOrder._max.displayOrder ?? -1) + 1,
                reviewStatus: item.reviewStatus as ReviewStatus,
              },
              select: { id: true },
            });
            questionId = created.id;
          }
        }
        await tx.dumpAnswerOption.deleteMany({ where: { questionId } });
        if (item.answerOptions.length) {
          await tx.dumpAnswerOption.createMany({
            data: item.answerOptions.map((option, displayOrder) => ({
              questionId: questionId!,
              optionKey: option.optionKey ?? null,
              optionText: option.optionText,
              isCorrect: option.isCorrect ?? null,
              displayOrder,
            })),
          });
        }
        if (item.explanationText?.trim()) {
          await tx.dumpExplanation.upsert({
            where: { questionId: questionId! },
            create: { questionId: questionId!, explanationText: item.explanationText },
            update: { explanationText: item.explanationText },
          });
        } else {
          await tx.dumpExplanation.deleteMany({ where: { questionId: questionId! } });
        }
      }

      if (pageIds.length) {
        const pages = await tx.importPageResult.findMany({
          where: { id: { in: pageIds }, importBatchId: { in: batchIds } },
          select: { id: true },
        });
        if (pages.length !== pageIds.length) {
          throw new BadRequestException('A reviewed source page does not belong to this import batch');
        }
        await tx.importPageResult.updateMany({
          where: { id: { in: pageIds }, importBatchId: { in: batchIds }, status: 'NEEDS_REVIEW' },
          data: { status: 'WARNING' },
        });
      }
      if (warningIds.length) {
        const warnings = await tx.importWarning.findMany({
          where: { id: { in: warningIds }, importBatchId: { in: batchIds } },
          select: { id: true },
        });
        if (warnings.length !== new Set(warningIds).size) {
          throw new BadRequestException('A warning does not belong to this import batch');
        }
        await tx.importWarning.updateMany({
          where: { id: { in: warningIds }, importBatchId: { in: batchIds }, resolvedAt: null },
          data: { resolvedAt: new Date(), resolvedById: actorId },
        });
      }
    });
    return this.getImportGroup(groupId);
  }

  async validateImportGroup(groupId: string, actorId: string) {
    const group = await this.prisma.importGroup.findUnique({
      where: { id: groupId },
      include: {
        contentPackage: { select: { certificationId: true } },
        batches: {
          include: {
            questions: {
              select: {
                id: true,
                reviewStatus: true,
                questionText: true,
                answerOptions: { select: { isCorrect: true, optionText: true } },
              },
            },
            warnings: {
              where: { severity: 'ERROR', resolvedAt: null },
              select: { id: true, questionId: true, question: { select: { reviewStatus: true } } },
            },
            pageResults: { select: { status: true } },
          },
        },
      },
    });
    if (!group) throw new NotFoundException('Import batch not found');
    const assertValidBatches = (batches: typeof group.batches) => {
      if (batches.length === 0 || batches.some((batch) => batch.status !== 'IN_REVIEW')) {
        throw new ConflictException('Every file must finish processing successfully before validation');
      }
      const questions = batches.flatMap((batch) => batch.questions);
      if (
        questions.length === 0
        || questions.some((question) => !['APPROVED', 'REJECTED'].includes(question.reviewStatus))
        || !questions.some((question) => question.reviewStatus === 'APPROVED')
      ) {
        throw new ConflictException('Review every extracted question and approve at least one question');
      }
      if (questions.some((question) => question.reviewStatus === 'APPROVED'
        && (
          !question.questionText.trim()
          || question.answerOptions.length < 2
          || question.answerOptions.some((option) => !option.optionText.trim())
          || !question.answerOptions.some((option) => option.isCorrect === true)
        ),
      )) {
        throw new ConflictException('Approved questions need source wording, at least two choices, and a supplied correct answer');
      }
      if (batches.some((batch) => batch.pageResults.some((page) => page.status === 'NEEDS_REVIEW' || page.status === 'FAILED'))) {
        throw new ConflictException('Review every source page flagged for manual review');
      }
      if (batches.some((batch) =>
        batch.warnings.some((warning) => warning.question?.reviewStatus !== 'REJECTED'),
      )) {
        throw new ConflictException('Resolve or reject every question with an extraction error');
      }
    };
    assertValidBatches(group.batches);

    await this.prisma.$transaction(async (tx) => {
      await this.lockCertification(tx, group.contentPackage.certificationId);
      const currentGroup = await tx.importGroup.findUnique({
        where: { id: groupId },
        select: { deletionRequestedAt: true },
      });
      if (!currentGroup || currentGroup.deletionRequestedAt) {
        throw new ConflictException('Import group deletion is pending');
      }
      const currentBatches = await tx.importBatch.findMany({
        where: { importGroupId: groupId },
        include: {
          questions: {
            select: {
              id: true,
              reviewStatus: true,
              questionText: true,
              answerOptions: { select: { isCorrect: true, optionText: true } },
            },
          },
          warnings: {
            where: { severity: 'ERROR', resolvedAt: null },
            select: { id: true, questionId: true, question: { select: { reviewStatus: true } } },
          },
          pageResults: { select: { status: true } },
        },
      });
      assertValidBatches(currentBatches);
      for (const batch of currentBatches) {
        await tx.importBatch.update({
          where: { id: batch.id },
          data: {
            status: 'APPROVED',
            questionsAccepted: batch.questions.filter((question) => question.reviewStatus === 'APPROVED').length,
            validatedAt: new Date(),
            validatedById: actorId,
          },
        });
      }
      const packageRemaining = await tx.importBatch.count({
        where: { contentPackageId: group.contentPackageId, status: { not: 'APPROVED' } },
      });
      if (packageRemaining === 0) {
        await tx.contentPackage.update({
          where: { id: group.contentPackageId },
          data: { status: 'APPROVED', approvedAt: new Date(), approvedById: actorId },
        });
      }
    });
    return this.getImportGroup(groupId);
  }

  async publishPackage(packageId: string, actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const packageRecord = await tx.contentPackage.findUnique({
        where: { id: packageId },
        select: { id: true, certificationId: true },
      });
      if (!packageRecord) throw new NotFoundException('Content package not found');
      await tx.$queryRaw`SELECT id FROM certifications WHERE id = ${packageRecord.certificationId}::uuid FOR UPDATE`;
      const currentPackage = await tx.contentPackage.findUnique({
        where: { id: packageId },
        include: { questions: { select: { id: true, reviewStatus: true } } },
      });
      if (!currentPackage) throw new NotFoundException('Content package not found');

      const batches = await tx.importBatch.findMany({
        where: { contentPackageId: packageId },
        select: { status: true },
      });
      const approvedQuestions = currentPackage.questions.filter((question) => question.reviewStatus === 'APPROVED');
      if (
        currentPackage.status !== 'APPROVED'
        || batches.length === 0
        || batches.some((batch) => batch.status !== 'APPROVED')
        || approvedQuestions.length === 0
      ) {
        throw new ConflictException('Complete and explicitly validate every import batch before publication');
      }

      const now = new Date();
      await tx.contentPackage.updateMany({
        where: {
          certificationId: currentPackage.certificationId,
          status: 'PUBLISHED',
          id: { not: packageId },
        },
        data: { status: 'SUPERSEDED' },
      });
      await tx.freeQuestionSelection.deleteMany({
        where: { certificationId: currentPackage.certificationId, contentPackageId: { not: packageId } },
      });
      await tx.dumpQuestion.updateMany({
        where: { contentPackageId: packageId },
        data: { isPublished: false },
      });
      await tx.dumpQuestion.updateMany({
        where: { contentPackageId: packageId, reviewStatus: 'APPROVED' },
        data: { isPublished: true },
      });
      await tx.contentPackage.update({
        where: { id: packageId },
        data: { status: 'PUBLISHED', publishedAt: now, publishedById: actorId },
      });
      await tx.certification.update({
        where: { id: currentPackage.certificationId },
        data: { status: 'PUBLISHED', publishedAt: now },
      });
      return { id: packageId, status: 'PUBLISHED', publishedAt: now };
    });
  }

  private async lockCertification(tx: Prisma.TransactionClient, certificationId: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM certifications WHERE id = ${certificationId}::uuid FOR UPDATE`;
  }

  private async processNextQueuedBatch(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    let claimedBatchId: string | null = null;
    try {
      const staleAt = new Date(Date.now() - 2 * 60 * 1000);
      await this.prisma.importBatch.updateMany({
        where: {
          status: 'PROCESSING',
          startedAt: { lt: staleAt },
          OR: [
            { importGroupId: null },
            { importGroup: { is: { deletionRequestedAt: null } } },
          ],
        },
        data: { status: 'QUEUED', errorSummary: 'Processing was interrupted; the job was requeued.' },
      });
      const batch = await this.prisma.$transaction(async (tx) => {
        const candidate = await tx.importBatch.findFirst({
          where: {
            status: 'QUEUED',
            OR: [
              { importGroupId: null },
              { importGroup: { is: { deletionRequestedAt: null } } },
            ],
          },
          select: { id: true, importGroupId: true, sourceDocument: { select: { contentPackageId: true } } },
          orderBy: { createdAt: 'asc' },
        });
        if (!candidate) return null;
        if (candidate.importGroupId) {
          await tx.$queryRaw`SELECT id FROM import_groups WHERE id = ${candidate.importGroupId}::uuid FOR UPDATE`;
          const group = await tx.importGroup.findUnique({
            where: { id: candidate.importGroupId },
            select: { deletionRequestedAt: true },
          });
          if (!group || group.deletionRequestedAt) return null;
        }
        await tx.$queryRaw`SELECT id FROM content_packages WHERE id = ${candidate.sourceDocument.contentPackageId}::uuid FOR UPDATE`;
        const contentPackage = await tx.contentPackage.findUnique({
          where: { id: candidate.sourceDocument.contentPackageId },
          select: { status: true },
        });
        if (!contentPackage || contentPackage.status === 'REJECTED') return null;
        const claimed = await tx.importBatch.updateMany({
          where: { id: candidate.id, status: 'QUEUED' },
          data: { status: 'PROCESSING', startedAt: new Date(), completedAt: null, errorSummary: null },
        });
        return claimed.count ? { id: candidate.id } : null;
      });
      if (!batch) return;
      claimedBatchId = batch.id;
      await this.processBatch(batch.id);
    } catch (error) {
      if (!claimedBatchId) {
        this.logger.error('Unable to query the local import queue', error);
        return;
      }
      const message = error instanceof Error ? error.message : 'PDF processing failed';
      this.logger.error(`Import batch ${claimedBatchId} failed: ${message}`);
      await this.prisma.importBatch.update({
        where: { id: claimedBatchId },
        data: {
          status: 'FAILED',
          completedAt: new Date(),
          errorSummary: this.safeProcessingError(message),
        },
      }).catch((updateError: unknown) => this.logger.error('Unable to save the processing failure', updateError));
      await this.refreshPackageStatus(claimedBatchId).catch((refreshError: unknown) =>
        this.logger.error('Unable to update the content package after a processing failure', refreshError),
      );
    } finally {
      this.processing = false;
    }
  }

  private async processBatch(batchId: string): Promise<void> {
    const batch = await this.prisma.importBatch.findUnique({ where: { id: batchId }, include: { sourceDocument: true } });
    if (!batch) return;
    const documentPath = privateDocumentPath(batch.sourceDocument.blobKey);
    if (!existsSync(documentPath)) throw new Error('Stored PDF is unavailable; retry after restoring the private file');

    const info = await this.runTool('pdfinfo', [documentPath], 15_000);
    const pageCount = pdfPageCount(info.stdout);
    const parserVersion = (await this.runTool('pdftotext', ['-v'], 10_000)).stderr
      .split('\n').find((line) => line.trim())?.trim() ?? 'Poppler';
    await this.prisma.importBatch.update({
      where: { id: batchId },
      data: { pagesTotal: pageCount, parserName: 'Poppler + document-level deterministic question parser', parserVersion },
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.dumpQuestion.deleteMany({ where: { importBatchId: batchId } });
      await tx.importWarning.deleteMany({ where: { importBatchId: batchId } });
      await tx.importPageResult.deleteMany({ where: { importBatchId: batchId } });
    });

    const pages: Array<{ pageNumber: number; text: string; extractionMethod: ExtractionMethod; warningCodes: string[] }> = [];
    let hasOcr = false;
    let ocrLanguages: string | undefined;
    let totalExtractedCharacters = 0;

    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const extracted = await this.runTool(
        'pdftotext',
        ['-f', String(pageNumber), '-l', String(pageNumber), '-layout', documentPath, '-'],
        15_000,
      );
      let text = extracted.stdout;
      let extractionMethod: ExtractionMethod = ExtractionMethod.PDF_TEXT;
      const warningCodes: string[] = [];
      if (text.replace(/[\s\W_]/g, '').length < 20) {
        ocrLanguages ??= selectOcrLanguages((await this.runTool('tesseract', ['--list-langs'], 10_000)).stdout);
        const imagePrefix = join(privateStorageRoot(), 'staging', batchId + '-' + pageNumber + '-' + randomUUID());
        const imagePath = imagePrefix + '.png';
        try {
          await this.runTool('pdftoppm', [
            '-f', String(pageNumber), '-l', String(pageNumber), '-singlefile', '-png', '-scale-to', '2000',
            documentPath, imagePrefix,
          ], 30_000);
          const ocr = await this.runTool('tesseract', [imagePath, 'stdout', '-l', ocrLanguages], 30_000);
          text = ocr.stdout;
          extractionMethod = ExtractionMethod.OCR;
          warningCodes.push('OCR_TRANSCRIPTION_REQUIRES_REVIEW');
          hasOcr = true;
        } finally {
          await fs.rm(imagePath, { force: true });
        }
      }
      if (text.length > 500_000) throw new Error('A PDF page exceeds the supported extracted-text limit');
      totalExtractedCharacters += text.length;
      if (totalExtractedCharacters > 100_000_000) throw new Error('The PDF exceeds the supported total extracted-text limit');
      pages.push({ pageNumber, text, extractionMethod, warningCodes });
    }

    const parsedQuestions = parseDocumentQuestions(pages.map(({ pageNumber, text }) => ({ pageNumber, text })));
    if (!parsedQuestions.length && pages.length) pages[0].warningCodes.push('NO_RECOGNIZED_QUESTION_MARKERS');

    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM content_packages WHERE id = ${batch.contentPackageId}::uuid FOR UPDATE`;
      const maxOrder = await tx.dumpQuestion.aggregate({
        where: { contentPackageId: batch.contentPackageId },
        _max: { displayOrder: true },
      });
      let displayOrder = (maxOrder._max.displayOrder ?? -1) + 1;

      for (const page of pages) {
        await tx.importPageResult.create({
          data: {
            importBatchId: batchId,
            pageNumber: page.pageNumber,
            extractionMethod: page.extractionMethod,
            extractedText: page.text,
            status: page.warningCodes.length ? PageResultStatus.NEEDS_REVIEW : PageResultStatus.OK,
            warningCodes: page.warningCodes,
          },
        });
      }
      for (const parsed of parsedQuestions) {
        const sourcePageStart = parsed.sourcePageStart ?? 1;
        const sourcePageEnd = parsed.sourcePageEnd ?? sourcePageStart;
        const question = await tx.dumpQuestion.create({
          data: {
            contentPackageId: batch.contentPackageId,
            importBatchId: batchId,
            sourcePageStart,
            sourcePageEnd,
            questionType: parsed.questionType as QuestionType,
            questionText: parsed.questionText,
            displayOrder: displayOrder++,
            reviewStatus: ReviewStatus.NEEDS_REVIEW,
            answerOptions: {
              create: parsed.answerOptions.map((option, index) => ({
                optionKey: option.optionKey, optionText: option.optionText,
                isCorrect: option.isCorrect, displayOrder: index,
              })),
            },
            explanation: parsed.explanationText
              ? { create: { explanationText: parsed.explanationText, sourcePageStart, sourcePageEnd } }
              : undefined,
          },
          select: { id: true },
        });
        if (parsed.warnings.length) {
          await tx.importWarning.createMany({
            data: parsed.warnings.map((code) => ({
              importBatchId: batchId, questionId: question.id, pageNumber: sourcePageStart,
              severity: code === 'NO_SUPPLIED_ANSWER' || code === 'NO_CHOICE_OPTIONS'
                ? WarningSeverity.ERROR : WarningSeverity.WARNING,
              code, message: this.warningMessage(code),
            })),
          });
        }
      }
    });

    const totalQuestions = await this.prisma.dumpQuestion.count({ where: { importBatchId: batchId } });
    const warningsCount = await this.prisma.importWarning.count({ where: { importBatchId: batchId } });
    const ocrVersion = hasOcr
      ? (await this.runTool('tesseract', ['--version'], 10_000)).stdout.split('\n')[0]?.trim() ?? 'Tesseract'
      : null;
    await this.prisma.importBatch.update({
      where: { id: batchId },
      data: {
        status: 'IN_REVIEW',
        parserName: 'Poppler + document-level deterministic question parser',
        parserVersion, ocrProvider: hasOcr ? 'Tesseract (eng+fra transcription only)' : null,
        ocrVersion, pagesTotal: pageCount, questionsDetected: totalQuestions,
        warningsCount, completedAt: new Date(),
      },
    });
    await this.refreshPackageStatus(batchId);
  }

  private async refreshPackageStatus(batchId: string): Promise<void> {
    const batch = await this.prisma.importBatch.findUnique({
      where: { id: batchId },
      select: { contentPackageId: true },
    });
    if (!batch) return;
    const statuses = await this.prisma.importBatch.findMany({
      where: { contentPackageId: batch.contentPackageId },
      select: { status: true },
    });
    if (
      statuses.length > 0
      && statuses.every((item) => item.status !== 'QUEUED' && item.status !== 'PROCESSING')
    ) {
      await this.prisma.contentPackage.updateMany({
        where: { id: batch.contentPackageId, status: 'IMPORTING' },
        data: { status: 'IN_REVIEW' },
      });
    }
  }

  private async runTool(
    command: string,
    args: string[],
    timeout: number,
  ): Promise<{ stdout: string; stderr: string }> {
    try {
      return await executeFile(command, args, {
        timeout,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
      });
    } catch (error) {
      const toolError = error as NodeJS.ErrnoException & { stderr?: string; killed?: boolean };
      if (toolError.code === 'ENOENT') {
        throw new Error(`${command} is not installed; follow the local import setup instructions`);
      }
      if (toolError.killed) throw new Error(`${command} exceeded its processing time limit`);
      const detail = toolError.stderr?.split('\n').find((line) => line.trim())?.trim();
      throw new Error(detail ? `${command} could not process the PDF: ${detail}` : `${command} could not process the PDF`);
    }
  }

  private groupStatus(statuses: ImportStatus[], packageStatus: PackageStatus): string {
    if (packageStatus === 'PUBLISHED') return 'PUBLISHED';
    if (statuses.some((status) => status === 'FAILED')) return 'FAILED';
    if (statuses.some((status) => status === 'QUEUED' || status === 'PROCESSING')) return 'PROCESSING';
    if (statuses.length > 0 && statuses.every((status) => status === 'APPROVED')) return 'APPROVED';
    return 'IN_REVIEW';
  }

  private warningMessage(code: string): string {
    const messages: Record<string, string> = {
      NO_CHOICE_OPTIONS: 'No answer choices were identified in the source text.',
      UNSUPPORTED_INTERACTIVE_QUESTION_FORMAT: 'This interactive question layout is preserved as source text but is not yet supported by the current answer model; review it manually.',
      NO_SUPPLIED_ANSWER: 'No supplied answer key was identified in the source text.',
      ANSWER_KEY_NOT_IN_OPTIONS: 'The supplied answer key does not match an identified choice.',
      AMBIGUOUS_SUPPLIED_ANSWER: 'The supplied answer could not be matched unambiguously to choice labels.',
      DUPLICATE_OPTION_LABEL: 'The source contains duplicate choice labels.',
      MULTIPLE_ANSWER_MARKERS: 'The source contains multiple answer markers; verify the supplied answer.',
      NUMERIC_LABELS_REQUIRE_REVIEW: 'Numeric labels may be questions or choices; verify the source page.',
      UNPARSED_SOURCE_TEXT: 'Text before this question was not parsed; review the source page.',
    };
    return messages[code] ?? 'The extracted content requires manual review.';
  }

  private safeProcessingError(message: string): string {
    return message.replace(/[\r\n]+/g, ' ').slice(0, 500);
  }

  private cleanFilename(filename: string): string {
    const safeName = Array.from(basename(filename))
      .filter((character) => {
        const code = character.charCodeAt(0);
        return code >= 32 && code !== 127;
      })
      .join('');
    return safeName.slice(0, 200) || 'source.pdf';
  }

  private async sha256(filePath: string): Promise<string> {
    const hash = createHash('sha256');
    await new Promise<void>((resolve, reject) => {
      const stream = createReadStream(filePath);
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('error', reject);
      stream.on('end', resolve);
    });
    return hash.digest('hex');
  }

  private async removeStaged(uploads: StagedUpload[]): Promise<void> {
    await Promise.all(uploads.map((upload) => fs.rm(upload.path, { force: true }).catch(() => undefined)));
  }

  private isPrismaCode(error: unknown, code: string): boolean {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
  }
}
