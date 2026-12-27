import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CertificationStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CatalogueQueryDto } from './dto/catalogue-query.dto';
import { CreateCertificationDto } from './dto/create-certification.dto';
import { CreateProviderDto } from './dto/create-provider.dto';
import { UpdateCertificationDto } from './dto/update-certification.dto';

const publicCertificationSelect = {
  id: true,
  code: true,
  slug: true,
  name: true,
  description: true,
  level: true,
  freeQuestionQuota: true,
  completePriceMinor: true,
  currency: true,
  availabilityMode: true,
  publishedAt: true,
  provider: { select: { code: true, name: true } },
} satisfies Prisma.CertificationSelect;

type PublicCertification = Prisma.CertificationGetPayload<{
  select: typeof publicCertificationSelect;
}>;

@Injectable()
export class CertificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async getCatalogueSettings() {
    const settings = await this.prisma.catalogueSettings.findUnique({ where: { id: 1 } });
    return {
      defaultPriceMinor: settings?.defaultPriceMinor?.toString() ?? null,
      defaultCurrency: settings?.defaultCurrency ?? null,
    };
  }

  async updateCatalogueSettings(price: string | null | undefined, currency: string | null | undefined) {
    if (price === undefined || currency === undefined || (price === null) !== (currency === null)) {
      throw new BadRequestException('Provide both the default price and currency, or clear both');
    }
    const settings = await this.prisma.catalogueSettings.upsert({
      where: { id: 1 },
      create: {
        id: 1,
        defaultPriceMinor: price === null ? null : this.parsePrice(price),
        defaultCurrency: currency,
      },
      update: {
        defaultPriceMinor: price === null ? null : this.parsePrice(price),
        defaultCurrency: currency,
      },
    });
    return {
      defaultPriceMinor: settings.defaultPriceMinor?.toString() ?? null,
      defaultCurrency: settings.defaultCurrency,
    };
  }

  findProviders() {
    return this.prisma.certificationProvider.findMany({
      select: { id: true, code: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  async createProvider(dto: CreateProviderDto) {
    try {
      return await this.prisma.certificationProvider.create({
        data: dto,
        select: { id: true, code: true, name: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Provider already exists');
      }
      throw error;
    }
  }

  async findPublic(query: CatalogueQueryDto) {
    const where: Prisma.CertificationWhereInput = {
      status: CertificationStatus.PUBLISHED,
    };
    if (query.provider) where.provider = { code: query.provider };
    if (query.level) where.level = { equals: query.level, mode: 'insensitive' };
    if (query.q) {
      where.OR = [
        { code: { contains: query.q, mode: 'insensitive' } },
        { name: { contains: query.q, mode: 'insensitive' } },
        { description: { contains: query.q, mode: 'insensitive' } },
      ];
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const [records, total, settings] = await this.prisma.$transaction([
      this.prisma.certification.findMany({
        where,
        select: publicCertificationSelect,
        orderBy: { name: query.sortOrder === 'DESC' ? 'desc' : 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.certification.count({ where }),
      this.prisma.catalogueSettings.findUnique({ where: { id: 1 } }),
    ]);

    return {
      data: records.map((record) => this.serialize(record, settings)),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findPublicBySlug(slug: string) {
    const certification = await this.prisma.certification.findFirst({
      where: { slug, status: CertificationStatus.PUBLISHED },
      select: publicCertificationSelect,
    });
    if (!certification) throw new NotFoundException('Certification not found');
    const settings = await this.prisma.catalogueSettings.findUnique({ where: { id: 1 } });
    return this.serialize(certification, settings);
  }

  async findPublicQuestions(slug: string, requestedPage = '1') {
    if (!/^[1-9]\d*$/.test(requestedPage) || Number(requestedPage) > 2147483647) {
      throw new BadRequestException('page must be a positive integer');
    }
    const page = Number(requestedPage);
    const skip = (page - 1) * 10;
    if (skip > 2147483647) throw new BadRequestException('page is outside the supported range');
    const certification = await this.prisma.certification.findFirst({
      where: { slug, status: CertificationStatus.PUBLISHED },
      select: { id: true, freeQuestionQuota: true, freeSelectionMode: true },
    });
    if (!certification) throw new NotFoundException('Certification not found');
    const contentPackage = await this.prisma.contentPackage.findFirst({
      where: { certificationId: certification.id, status: 'PUBLISHED' },
      select: { id: true },
    });
    if (!contentPackage) return { data: [], meta: { page, limit: 10, total: 0, totalPages: 0 } };

    const freeQuestions = certification.freeQuestionQuota > 0
      ? certification.freeSelectionMode === 'CURATED'
        ? await this.prisma.freeQuestionSelection.findMany({
          where: {
            certificationId: certification.id,
            contentPackageId: contentPackage.id,
            question: { isPublished: true },
          },
          select: { questionId: true },
          orderBy: { displayOrder: 'asc' },
          take: certification.freeQuestionQuota,
        }).then((selections) => selections.map((selection) => selection.questionId))
        : await this.prisma.dumpQuestion.findMany({
          where: { contentPackageId: contentPackage.id, isPublished: true },
          select: { id: true },
          orderBy: { displayOrder: 'asc' },
          take: certification.freeQuestionQuota,
        }).then((questions) => questions.map((question) => question.id))
      : [];
    if (freeQuestions.length === 0) {
      return { data: [], meta: { page, limit: 10, total: 0, totalPages: 0 } };
    }
    const totalPages = Math.ceil(freeQuestions.length / 10);
    const pageQuestionIds = freeQuestions.slice(skip, skip + 10);

    const records = pageQuestionIds.length ? await this.prisma.dumpQuestion.findMany({
      where: { contentPackageId: contentPackage.id, isPublished: true, id: { in: pageQuestionIds } },
      select: {
        id: true,
        questionType: true,
        questionText: true,
        answerOptions: {
          select: { optionKey: true, optionText: true },
          orderBy: { displayOrder: 'asc' },
        },
        explanation: { select: { explanationText: true } },
      },
    }) : [];
    const recordsById = new Map(records.map((record) => [record.id, record]));
    return {
      data: pageQuestionIds.flatMap((id) => {
        const record = recordsById.get(id);
        return record ? [{
        id: record.id,
        type: record.questionType,
        questionText: record.questionText,
        answerOptions: record.answerOptions,
        explanationText: record.explanation?.explanationText ?? null,
        }] : [];
      }),
      meta: { page, limit: 10, total: freeQuestions.length, totalPages },
    };
  }

  async findAdminBySlug(slug: string) {
    const certification = await this.prisma.certification.findUnique({
      where: { slug },
      select: {
        id: true,
        slug: true,
        code: true,
        name: true,
        providerId: true,
        status: true,
        description: true,
        level: true,
        freeQuestionQuota: true,
        completePriceMinor: true,
        currency: true,
        availabilityMode: true,
      },
    });
    if (!certification) throw new NotFoundException('Certification not found');
    return {
      ...certification,
      completePriceMinor: certification.completePriceMinor?.toString() ?? null,
    };
  }

  async create(dto: CreateCertificationDto) {
    this.validatePriceCurrency(dto.completePriceMinor, dto.currency);
    try {
      const certification = await this.prisma.certification.create({
        data: this.toCreateData(dto),
        select: publicCertificationSelect,
      });
      return this.serialize(certification);
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async update(id: string, dto: UpdateCertificationDto) {
    this.validatePriceCurrency(dto.completePriceMinor, dto.currency);
    try {
      const certification = await this.prisma.certification.update({
        where: { id },
        data: this.toUpdateData(dto),
        select: publicCertificationSelect,
      });
      return this.serialize(certification);
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async setPublished(id: string, status: CertificationStatus) {
    try {
      const certification = await this.prisma.certification.update({
        where: { id },
        data: {
          status,
          publishedAt: status === CertificationStatus.PUBLISHED ? new Date() : null,
        },
        select: publicCertificationSelect,
      });
      return this.serialize(certification);
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  private serialize(
    certification: PublicCertification,
    settings: { defaultPriceMinor: bigint | null; defaultCurrency: string | null } | null = null,
  ) {
    const useDefaultPrice = certification.completePriceMinor === null && certification.currency === null;
    return {
      id: certification.id,
      code: certification.code,
      slug: certification.slug,
      name: certification.name,
      description: certification.description,
      level: certification.level,
      freeQuestionQuota: certification.freeQuestionQuota,
      completePriceMinor:
        (useDefaultPrice ? settings?.defaultPriceMinor : certification.completePriceMinor)?.toString() ?? null,
      currency: useDefaultPrice ? settings?.defaultCurrency ?? null : certification.currency,
      availabilityMode: certification.availabilityMode,
      publishedAt: certification.publishedAt,
      provider: certification.provider,
    };
  }

  private toCreateData(dto: CreateCertificationDto): Prisma.CertificationUncheckedCreateInput {
    const { completePriceMinor, ...data } = dto;
    return {
      ...data,
      ...(completePriceMinor !== undefined
        ? { completePriceMinor: this.parsePrice(completePriceMinor) }
        : {}),
    };
  }

  private toUpdateData(dto: UpdateCertificationDto): Prisma.CertificationUncheckedUpdateInput {
    const { completePriceMinor, ...data } = dto;
    return {
      ...data,
      ...(completePriceMinor !== undefined
        ? { completePriceMinor: completePriceMinor === null ? null : this.parsePrice(completePriceMinor) }
        : {}),
    };
  }

  private parsePrice(price?: string): bigint | undefined {
    if (price === undefined) return undefined;
    try {
      const parsed = BigInt(price);
      if (parsed > 9223372036854775807n) throw new Error('Out of range');
      return parsed;
    } catch {
      throw new BadRequestException('completePriceMinor is outside the supported range');
    }
  }

  private validatePriceCurrency(price?: string | null, currency?: string | null): void {
    if (price === null || currency === null) {
      if (price !== null || currency !== null) {
        throw new BadRequestException('Provide both the price and currency, or clear both');
      }
      return;
    }
    this.parsePrice(price);
    if ((price === undefined) !== (currency === undefined)) {
      throw new BadRequestException('Provide both the price and currency');
    }
  }

  private handlePrismaError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') throw new ConflictException('Certification already exists');
      if (error.code === 'P2025') throw new NotFoundException('Certification not found');
      if (error.code === 'P2003') throw new BadRequestException('Invalid related record');
    }
    throw error;
  }
}
