import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PackageStatus, Prisma, QuestionType, ReviewStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { parseDocumentQuestions } from '../imports/question-parser';

@Injectable()
export class QuestionBuilderService {
  constructor(private readonly prisma: PrismaService) {}

  listCertifications() {
    return this.prisma.certification.findMany({
      where: { status: { not: 'ARCHIVED' } },
      orderBy: { name: 'asc' },
      select: { id: true, code: true, name: true, status: true, provider: { select: { name: true } } },
    });
  }

  listPackages(certificationId: string) {
    return this.prisma.contentPackage.findMany({
      where: {
        certificationId,
        status: { in: ['DRAFT', 'IMPORTING', 'IN_REVIEW', 'APPROVED'] },
        documents: { none: {} },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, versionLabel: true, status: true, createdAt: true, _count: { select: { documents: true, questions: true } } },
    });
  }

  async createPackage(certificationId: string, versionLabel: string, actorId: string) {
    const certification = await this.prisma.certification.findUnique({ where: { id: certificationId }, select: { id: true, status: true } });
    if (!certification || certification.status === 'ARCHIVED') throw new NotFoundException('Certification not found');
    try {
      return await this.prisma.contentPackage.create({
        data: { certificationId, versionLabel, status: PackageStatus.DRAFT, createdById: actorId },
        select: { id: true, versionLabel: true, status: true, createdAt: true, _count: { select: { documents: true, questions: true } } },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('This version already exists for the certification');
      }
      throw error;
    }
  }

  async getPackage(packageId: string) {
    const contentPackage = await this.prisma.contentPackage.findUnique({
      where: { id: packageId },
      include: {
        certification: { select: { id: true, code: true, name: true } },
        questions: {
          orderBy: { displayOrder: 'asc' },
          include: {
            answerOptions: { orderBy: { displayOrder: 'asc' } },
            explanation: true,
          },
        },
      },
    });
    if (!contentPackage) throw new NotFoundException('Content package not found');
    return {
      id: contentPackage.id,
      certificationId: contentPackage.certificationId,
      certification: contentPackage.certification,
      versionLabel: contentPackage.versionLabel,
      status: contentPackage.status,
      questions: contentPackage.questions.map((question) => ({
        id: question.id,
        questionText: question.questionText,
        reviewStatus: question.reviewStatus,
        displayOrder: question.displayOrder,
        answerOptions: question.answerOptions,
        explanationText: question.explanation?.explanationText ?? null,
      })),
    };
  }

  private assertValidQuestion(questionText: string, answerOptions: Array<{ optionText: string; isCorrect: boolean }>) {
    if (!questionText.trim()) throw new BadRequestException('Question text is required');
    if (answerOptions.length < 2) throw new BadRequestException('At least two answer choices are required');
    if (answerOptions.some((option) => !option.optionText.trim())) throw new BadRequestException('Every answer choice must have text');
    if (!answerOptions.some((option) => option.isCorrect)) throw new BadRequestException('At least one answer choice must be correct');
  }

  private async writablePackage(
    packageId: string,
    client: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const contentPackage = await client.contentPackage.findUnique({
      where: { id: packageId },
      select: { id: true, status: true },
    });
    if (!contentPackage) throw new NotFoundException('Content package not found');
    const [documentCount, importCount] = await Promise.all([
      client.sourceDocument.count({ where: { contentPackageId: packageId } }),
      client.importBatch.count({ where: { contentPackageId: packageId } }),
    ]);
    if (documentCount || importCount) {
      throw new ConflictException('Import packages must be managed through Bulk Import');
    }
    if (!['DRAFT', 'IMPORTING', 'IN_REVIEW'].includes(contentPackage.status)) {
      throw new ConflictException('Only draft or in-review packages can be edited');
    }
    return contentPackage;
  }

  async addQuestion(packageId: string, input: { questionText: string; answerOptions: Array<{ optionKey?: string | null; optionText: string; isCorrect: boolean }>; explanationText?: string | null }) {
    this.assertValidQuestion(input.questionText, input.answerOptions);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM content_packages WHERE id = ${packageId}::uuid FOR UPDATE`;
      await this.writablePackage(packageId, tx);
      const maxOrder = await tx.dumpQuestion.aggregate({
        where: { contentPackageId: packageId },
        _max: { displayOrder: true },
      });
      const question = await tx.dumpQuestion.create({
        data: {
          contentPackageId: packageId,
          importBatchId: null,
          questionText: input.questionText.trim(),
          displayOrder: (maxOrder._max.displayOrder ?? -1) + 1,
          questionType: input.answerOptions.filter((option) => option.isCorrect).length > 1
            ? QuestionType.MULTIPLE_CHOICE : QuestionType.SINGLE_CHOICE,
          reviewStatus: ReviewStatus.APPROVED,
          answerOptions: {
            create: input.answerOptions.map((option, index) => ({
              optionKey: option.optionKey ?? null,
              optionText: option.optionText,
              isCorrect: option.isCorrect,
              displayOrder: index,
            })),
          },
          explanation: input.explanationText?.trim()
            ? { create: { explanationText: input.explanationText.trim() } }
            : undefined,
        },
        include: { answerOptions: { orderBy: { displayOrder: 'asc' } }, explanation: true },
      });
      return question;
    });
  }

  async updateQuestion(packageId: string, questionId: string, input: { questionText: string; answerOptions: Array<{ optionKey?: string | null; optionText: string; isCorrect: boolean }>; explanationText?: string | null }) {
    this.assertValidQuestion(input.questionText, input.answerOptions);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM content_packages WHERE id = ${packageId}::uuid FOR UPDATE`;
      await this.writablePackage(packageId, tx);
      const question = await tx.dumpQuestion.findFirst({ where: { id: questionId, contentPackageId: packageId }, select: { id: true } });
      if (!question) throw new NotFoundException('Question not found');
      await tx.dumpQuestion.update({
        where: { id: questionId },
        data: {
          questionText: input.questionText.trim(),
          questionType: input.answerOptions.filter((option) => option.isCorrect).length > 1
            ? QuestionType.MULTIPLE_CHOICE : QuestionType.SINGLE_CHOICE,
          reviewStatus: ReviewStatus.APPROVED,
        },
      });
      await tx.dumpAnswerOption.deleteMany({ where: { questionId } });
      await tx.dumpAnswerOption.createMany({
        data: input.answerOptions.map((option, index) => ({
          questionId,
          optionKey: option.optionKey ?? null,
          optionText: option.optionText,
          isCorrect: option.isCorrect,
          displayOrder: index,
        })),
      });
      if (input.explanationText?.trim()) {
        await tx.dumpExplanation.upsert({
          where: { questionId },
          create: { questionId, explanationText: input.explanationText.trim() },
          update: { explanationText: input.explanationText.trim() },
        });
      } else {
        await tx.dumpExplanation.deleteMany({ where: { questionId } });
      }
      return tx.dumpQuestion.findUnique({
        where: { id: questionId },
        include: { answerOptions: { orderBy: { displayOrder: 'asc' } }, explanation: true },
      });
    });
  }

  async deleteQuestion(packageId: string, questionId: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM content_packages WHERE id = ${packageId}::uuid FOR UPDATE`;
      await this.writablePackage(packageId, tx);
      const question = await tx.dumpQuestion.findFirst({ where: { id: questionId, contentPackageId: packageId }, select: { id: true } });
      if (!question) throw new NotFoundException('Question not found');
      await tx.dumpQuestion.delete({ where: { id: questionId } });
      await this.normalizeOrder(tx, packageId);
    });
    return { status: 'DELETED' };
  }

  async reorder(packageId: string, questionIds: string[]) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM content_packages WHERE id = ${packageId}::uuid FOR UPDATE`;
      await this.writablePackage(packageId, tx);
      const questions = await tx.dumpQuestion.findMany({ where: { contentPackageId: packageId }, select: { id: true, displayOrder: true } });
      if (questionIds.length !== questions.length || new Set(questionIds).size !== questionIds.length
        || questions.some((question) => !questionIds.includes(question.id))) {
        throw new BadRequestException('The reorder list must contain every question exactly once');
      }
      if (!questions.length) return;
      const offset = Math.max(...questions.map((question) => question.displayOrder)) + questions.length + 1;
      await tx.dumpQuestion.updateMany({
        where: { contentPackageId: packageId },
        data: { displayOrder: { increment: offset } },
      });
      for (const [displayOrder, id] of questionIds.entries()) {
        await tx.dumpQuestion.update({ where: { id }, data: { displayOrder } });
      }
    });
    return { status: 'UPDATED' };
  }

  async validatePackage(packageId: string, actorId: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM content_packages WHERE id = ${packageId}::uuid FOR UPDATE`;
      const contentPackage = await tx.contentPackage.findUnique({
        where: { id: packageId },
        select: { id: true, status: true },
      });
      if (!contentPackage) throw new NotFoundException('Content package not found');
      if (!['DRAFT', 'IMPORTING', 'IN_REVIEW'].includes(contentPackage.status)) {
        throw new ConflictException('Only draft or in-review packages can be validated');
      }
      const [importCount, documentCount] = await Promise.all([
        tx.importBatch.count({ where: { contentPackageId: packageId } }),
        tx.sourceDocument.count({ where: { contentPackageId: packageId } }),
      ]);
      if (importCount || documentCount) throw new ConflictException('Import packages must be validated through Bulk Import');
      const questions = await tx.dumpQuestion.findMany({
        where: { contentPackageId: packageId },
        include: { answerOptions: true },
      });
      if (!questions.length) throw new ConflictException('Add at least one question before validation');
      if (questions.some((question) => question.reviewStatus !== ReviewStatus.APPROVED)) {
        throw new ConflictException('Every question must be validated');
      }
      if (questions.some((question) => !question.questionText.trim()
        || question.answerOptions.length < 2
        || question.answerOptions.some((option) => !option.optionText.trim())
        || !question.answerOptions.some((option) => option.isCorrect))) {
        throw new ConflictException('Validated questions need text, at least two choices, and a correct answer');
      }
      await tx.contentPackage.update({
        where: { id: contentPackage.id },
        data: { status: PackageStatus.APPROVED, approvedAt: new Date(), approvedById: actorId },
      });
    });
    return this.getPackage(packageId);
  }

  async publishPackage(packageId: string, actorId: string) {
    await this.prisma.$transaction(async (tx) => {
      const contentPackage = await tx.contentPackage.findUnique({
        where: { id: packageId },
        select: { id: true, certificationId: true, status: true },
      });
      if (!contentPackage) throw new NotFoundException('Content package not found');
      await tx.$queryRaw`SELECT id FROM certifications WHERE id = ${contentPackage.certificationId}::uuid FOR UPDATE`;
      const currentPackage = await tx.contentPackage.findUnique({
        where: { id: packageId },
        include: { questions: { include: { answerOptions: true } } },
      });
      if (!currentPackage) throw new NotFoundException('Content package not found');
      const [importCount, documentCount] = await Promise.all([
        tx.importBatch.count({ where: { contentPackageId: packageId } }),
        tx.sourceDocument.count({ where: { contentPackageId: packageId } }),
      ]);
      if (importCount || documentCount) throw new ConflictException('Import packages must be published through Bulk Import');
      if (currentPackage.status !== PackageStatus.APPROVED
        || !currentPackage.questions.length
        || currentPackage.questions.some((question) => question.reviewStatus !== ReviewStatus.APPROVED
          || !question.questionText.trim()
          || question.answerOptions.length < 2
          || question.answerOptions.some((option) => !option.optionText.trim())
          || !question.answerOptions.some((option) => option.isCorrect))) {
        throw new ConflictException('Validate the complete questionnaire before publication');
      }
      const now = new Date();
      await tx.contentPackage.updateMany({
        where: { certificationId: currentPackage.certificationId, status: PackageStatus.PUBLISHED, id: { not: packageId } },
        data: { status: PackageStatus.SUPERSEDED },
      });
      await tx.freeQuestionSelection.deleteMany({
        where: { certificationId: currentPackage.certificationId, contentPackageId: { not: packageId } },
      });
      await tx.dumpQuestion.updateMany({
        where: { contentPackageId: packageId },
        data: { isPublished: false },
      });
      await tx.dumpQuestion.updateMany({
        where: { contentPackageId: packageId, reviewStatus: ReviewStatus.APPROVED },
        data: { isPublished: true },
      });
      await tx.contentPackage.update({
        where: { id: packageId },
        data: { status: PackageStatus.PUBLISHED, publishedAt: now, publishedById: actorId },
      });
      await tx.certification.update({
        where: { id: currentPackage.certificationId },
        data: { status: 'PUBLISHED', publishedAt: now },
      });
    });
    return { id: packageId, status: PackageStatus.PUBLISHED };
  }

  extractText(text: string) {
    if (!text || !text.trim()) throw new BadRequestException('Paste text or an image');
    const parsed = parseDocumentQuestions([{ pageNumber: 1, text }]);
    const first = parsed[0];
    if (!first) {
      return { questionText: text.trim(), answerOptions: [], explanationText: null, uncertain: true };
    }
    return {
      questionText: first.questionText,
      answerOptions: first.answerOptions.map((option) => ({
        optionKey: option.optionKey,
        optionText: option.optionText,
        isCorrect: option.isCorrect ?? false,
      })),
      explanationText: first.explanationText ?? null,
      uncertain: parsed.length !== 1
        || first.warnings.length > 0
        || !first.answerOptions.some((option) => option.isCorrect),
    };
  }

  private async normalizeOrder(tx: Prisma.TransactionClient, packageId: string) {
    const questions = await tx.dumpQuestion.findMany({
      where: { contentPackageId: packageId },
      orderBy: { displayOrder: 'asc' },
      select: { id: true },
    });
    for (const [displayOrder, question] of questions.entries()) {
      await tx.dumpQuestion.update({ where: { id: question.id }, data: { displayOrder } });
    }
  }
}
