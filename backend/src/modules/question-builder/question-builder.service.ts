import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PackageStatus, Prisma, QuestionType, ReviewStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { parseDocumentQuestions } from '../imports/question-parser';

@Injectable()
export class QuestionBuilderService {
  constructor(private readonly prisma: PrismaService) {}

  listCertifications() {
    return this.prisma.certification.findMany({
      where: { status: 'PUBLISHED' },
      orderBy: { name: 'asc' },
      select: { id: true, code: true, name: true, status: true, provider: { select: { name: true } } },
    });
  }

  listPackages(certificationId: string) {
    return this.prisma.contentPackage.findMany({
      where: { certificationId, status: { in: ['DRAFT', 'IMPORTING', 'IN_REVIEW'] } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, versionLabel: true, status: true, createdAt: true, _count: { select: { documents: true, questions: true } } },
    });
  }

  async createPackage(certificationId: string, versionLabel: string, actorId: string) {
    const certification = await this.prisma.certification.findUnique({ where: { id: certificationId }, select: { id: true } });
    if (!certification) throw new NotFoundException('Certification not found');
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

  private async writablePackage(packageId: string) {
    const contentPackage = await this.prisma.contentPackage.findUnique({
      where: { id: packageId },
      select: { id: true, status: true },
    });
    if (!contentPackage) throw new NotFoundException('Content package not found');
    if (contentPackage.status === 'PUBLISHED' || contentPackage.status === 'SUPERSEDED') {
      throw new ConflictException('Published packages cannot be edited');
    }
    return contentPackage;
  }

  async addQuestion(packageId: string, input: { questionText: string; answerOptions: Array<{ optionKey?: string | null; optionText: string; isCorrect: boolean }>; explanationText?: string | null }) {
    await this.writablePackage(packageId);
    this.assertValidQuestion(input.questionText, input.answerOptions);
    const maxOrder = await this.prisma.dumpQuestion.aggregate({
      where: { contentPackageId: packageId },
      _max: { displayOrder: true },
    });
    return this.prisma.$transaction(async (tx) => {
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
    await this.writablePackage(packageId);
    this.assertValidQuestion(input.questionText, input.answerOptions);
    const question = await this.prisma.dumpQuestion.findFirst({ where: { id: questionId, contentPackageId: packageId }, select: { id: true } });
    if (!question) throw new NotFoundException('Question not found');
    return this.prisma.$transaction(async (tx) => {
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
    await this.writablePackage(packageId);
    const question = await this.prisma.dumpQuestion.findFirst({ where: { id: questionId, contentPackageId: packageId }, select: { id: true } });
    if (!question) throw new NotFoundException('Question not found');
    await this.prisma.dumpQuestion.delete({ where: { id: questionId } });
    await this.normalizeOrder(packageId);
  }

  async reorder(packageId: string, questionIds: string[]) {
    await this.writablePackage(packageId);
    const questions = await this.prisma.dumpQuestion.findMany({ where: { contentPackageId: packageId }, select: { id: true } });
    if (questionIds.length !== questions.length || new Set(questionIds).size !== questionIds.length
      || questions.some((question) => !questionIds.includes(question.id))) {
      throw new BadRequestException('The reorder list must contain every question exactly once');
    }
    await this.prisma.$transaction(questionIds.map((id, displayOrder) =>
      this.prisma.dumpQuestion.update({ where: { id }, data: { displayOrder } }),
    ));
  }

  async validatePackage(packageId: string, actorId: string) {
    const contentPackage = await this.writablePackage(packageId);
    const questions = await this.prisma.dumpQuestion.findMany({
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
    await this.prisma.contentPackage.update({
      where: { id: contentPackage.id },
      data: { status: PackageStatus.APPROVED, approvedAt: new Date(), approvedById: actorId },
    });
  }

  async publishPackage(packageId: string, actorId: string) {
    const contentPackage = await this.prisma.contentPackage.findUnique({
      where: { id: packageId },
      include: { questions: { select: { id: true, reviewStatus: true } } },
    });
    if (!contentPackage) throw new NotFoundException('Content package not found');
    if (contentPackage.status !== PackageStatus.APPROVED
      || !contentPackage.questions.length
      || contentPackage.questions.some((question) => question.reviewStatus !== ReviewStatus.APPROVED)) {
      throw new ConflictException('Validate the complete questionnaire before publication');
    }
    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.$queryRaw`SELECT id FROM certifications WHERE id = ${contentPackage.certificationId}::uuid FOR UPDATE`;
      await tx.contentPackage.updateMany({
        where: { certificationId: contentPackage.certificationId, status: PackageStatus.PUBLISHED, id: { not: packageId } },
        data: { status: PackageStatus.SUPERSEDED },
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
        where: { id: contentPackage.certificationId },
        data: { status: 'PUBLISHED', publishedAt: now },
      });
    });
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
      uncertain: parsed.length !== 1,
    };
  }

  private async normalizeOrder(packageId: string) {
    const questions = await this.prisma.dumpQuestion.findMany({
      where: { contentPackageId: packageId },
      orderBy: { displayOrder: 'asc' },
      select: { id: true },
    });
    await this.prisma.$transaction(questions.map((question, displayOrder) =>
      this.prisma.dumpQuestion.update({ where: { id: question.id }, data: { displayOrder } }),
    ));
  }
}
