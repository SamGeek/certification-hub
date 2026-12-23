import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CertificationStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CatalogQueryDto } from './dto/catalog-query.dto';
import { CreateCertificationDto, UpdateCertificationDto } from './dto/create-certification.dto';

const publicSelect = {
  id: true, code: true, slug: true, name: true, description: true, level: true,
  status: true, freeQuestionQuota: true, freeSelectionMode: true,
  completePriceMinor: true, currency: true, availabilityMode: true, publishedAt: true,
  provider: { select: { id: true, code: true, name: true, websiteUrl: true } },
  domains: { select: { id: true, code: true, name: true, description: true, objectiveReference: true, displayOrder: true }, orderBy: { displayOrder: 'asc' as const } },
} satisfies Prisma.CertificationSelect;

@Injectable()
export class CertificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async findPublic(query: CatalogQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.CertificationWhereInput = {
      status: CertificationStatus.PUBLISHED,
      ...(query.provider ? { provider: { code: query.provider } } : {}),
      ...(query.level ? { level: query.level } : {}),
      ...(query.q ? { OR: [
        { name: { contains: query.q, mode: 'insensitive' } },
        { code: { contains: query.q, mode: 'insensitive' } },
        { description: { contains: query.q, mode: 'insensitive' } },
      ] } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.certification.findMany({
        where, select: publicSelect,
        orderBy: { name: query.sortOrder === 'DESC' ? 'desc' : 'asc' },
        skip: (page - 1) * limit, take: limit,
      }),
      this.prisma.certification.count({ where }),
    ]);
    return { data: items.map((item) => this.serialize(item)), meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  async findPublicBySlug(slug: string) {
    const item = await this.prisma.certification.findFirst({
      where: { slug, status: CertificationStatus.PUBLISHED }, select: publicSelect,
    });
    if (!item) throw new NotFoundException('Certification not found');
    return this.serialize(item);
  }

  async create(dto: CreateCertificationDto) {
    try {
      const item = await this.prisma.certification.create({
        data: {
          providerId: dto.providerId, code: dto.code, slug: dto.slug, name: dto.name,
          description: dto.description, level: dto.level,
          freeQuestionQuota: dto.freeQuestionQuota,
          freeSelectionMode: dto.freeSelectionMode,
          completePriceMinor: dto.completePriceMinor === undefined ? undefined : BigInt(dto.completePriceMinor),
          currency: dto.currency, availabilityMode: dto.availabilityMode,
        }, select: publicSelect,
      });
      return this.serialize(item);
    } catch (error) { this.rethrowWriteError(error); }
  }

  async update(id: string, dto: UpdateCertificationDto) {
    try {
      const data: Prisma.CertificationUpdateInput = {
        ...(dto.providerId ? { provider: { connect: { id: dto.providerId } } } : {}),
        ...(dto.code !== undefined ? { code: dto.code } : {}),
        ...(dto.slug !== undefined ? { slug: dto.slug } : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.level !== undefined ? { level: dto.level } : {}),
        ...(dto.freeQuestionQuota !== undefined ? { freeQuestionQuota: dto.freeQuestionQuota } : {}),
        ...(dto.freeSelectionMode !== undefined ? { freeSelectionMode: dto.freeSelectionMode } : {}),
        ...(dto.completePriceMinor !== undefined ? { completePriceMinor: BigInt(dto.completePriceMinor) } : {}),
        ...(dto.currency !== undefined ? { currency: dto.currency } : {}),
        ...(dto.availabilityMode !== undefined ? { availabilityMode: dto.availabilityMode } : {}),
      };
      const item = await this.prisma.certification.update({ where: { id }, data, select: publicSelect });
      return this.serialize(item);
    } catch (error) { this.rethrowWriteError(error); }
  }

  async setPublished(id: string, published: boolean) {
    try {
      const item = await this.prisma.certification.update({
        where: { id },
        data: published
          ? { status: CertificationStatus.PUBLISHED, publishedAt: new Date() }
          : { status: CertificationStatus.ARCHIVED },
        select: publicSelect,
      });
      return this.serialize(item);
    } catch (error) { this.rethrowWriteError(error); }
  }

  private serialize<T extends { completePriceMinor: bigint | null }>(item: T) {
    return { ...item, completePriceMinor: item.completePriceMinor?.toString() ?? null };
  }

  private rethrowWriteError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') throw new ConflictException('A certification with this slug or provider/code already exists');
      if (error.code === 'P2003') throw new NotFoundException('Provider or related resource not found');
      if (error.code === 'P2025') throw new NotFoundException('Certification not found');
    }
    throw error;
  }
}
