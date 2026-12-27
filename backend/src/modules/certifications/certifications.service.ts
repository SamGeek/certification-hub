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
    const [records, total] = await this.prisma.$transaction([
      this.prisma.certification.findMany({
        where,
        select: publicCertificationSelect,
        orderBy: { name: query.sortOrder === 'DESC' ? 'desc' : 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.certification.count({ where }),
    ]);

    return {
      data: records.map((record) => this.serialize(record)),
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
    return this.serialize(certification);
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

  private serialize(certification: PublicCertification) {
    return {
      id: certification.id,
      code: certification.code,
      slug: certification.slug,
      name: certification.name,
      description: certification.description,
      level: certification.level,
      freeQuestionQuota: certification.freeQuestionQuota,
      completePriceMinor:
        certification.completePriceMinor === null
          ? null
          : certification.completePriceMinor.toString(),
      currency: certification.currency,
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
        ? { completePriceMinor: this.parsePrice(completePriceMinor) }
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

  private validatePriceCurrency(price?: string, currency?: string): void {
    this.parsePrice(price);
    if (price !== undefined && currency === undefined) {
      throw new BadRequestException('currency is required when a price is provided');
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
