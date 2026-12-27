import { ConflictException, NotFoundException } from '@nestjs/common';
import { CertificationStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CertificationsService } from './certifications.service';

describe('CertificationsService', () => {
  let service: CertificationsService;
  let prisma: {
    certification: {
      findMany: jest.Mock;
      count: jest.Mock;
      findFirst: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    $transaction: jest.Mock;
  };

  beforeEach(() => {
    prisma = {
      certification: {
        findMany: jest.fn(),
        count: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      $transaction: jest.fn((queries: Promise<unknown>[]) => Promise.all(queries)),
    };
    service = new CertificationsService(prisma as unknown as PrismaService);
  });

  it('returns only published certifications with pagination metadata', async () => {
    prisma.certification.findMany.mockResolvedValue([
      { id: '1', completePriceMinor: 1234n },
    ]);
    prisma.certification.count.mockResolvedValue(1);

    const result = await service.findPublic({ page: 1, limit: 10, sortOrder: 'ASC' });

    expect(prisma.certification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: CertificationStatus.PUBLISHED },
        skip: 0,
        take: 10,
      }),
    );
    expect(result.data[0].completePriceMinor).toBe('1234');
    expect(result.meta).toEqual({ page: 1, limit: 10, total: 1, totalPages: 1 });
  });

  it('filters catalogue by provider, level and search term', async () => {
    prisma.certification.findMany.mockResolvedValue([]);
    prisma.certification.count.mockResolvedValue(0);

    await service.findPublic({
      page: 2,
      limit: 5,
      provider: 'microsoft',
      level: 'associate',
      q: 'azure',
      sortOrder: 'DESC',
    });

    expect(prisma.certification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: CertificationStatus.PUBLISHED,
          provider: { code: 'microsoft' },
          level: { equals: 'associate', mode: 'insensitive' },
          OR: expect.any(Array),
        }),
        orderBy: { name: 'desc' },
        skip: 5,
        take: 5,
      }),
    );
  });

  it('does not return unpublished certification details', async () => {
    prisma.certification.findFirst.mockResolvedValue(null);
    await expect(service.findPublicBySlug('draft-cert')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.certification.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { slug: 'draft-cert', status: CertificationStatus.PUBLISHED },
      }),
    );
  });

  it('returns only catalogue metadata, not content banks or entitlements', async () => {
    prisma.certification.findFirst.mockResolvedValue({
      id: '1',
      slug: 'published-cert',
      name: 'Published Certification',
      completePriceMinor: null,
      questions: [{ questionText: 'private bank content' }],
      entitlements: [{ id: 'private entitlement' }],
    });

    const result = await service.findPublicBySlug('published-cert');

    expect(result).not.toHaveProperty('questions');
    expect(result).not.toHaveProperty('packages');
    expect(result).not.toHaveProperty('entitlements');
    expect(prisma.certification.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.not.objectContaining({
          questions: expect.anything(),
          packages: expect.anything(),
          entitlements: expect.anything(),
        }),
      }),
    );
  });

  it('serializes bigint prices as strings on detail', async () => {
    prisma.certification.findFirst.mockResolvedValue({ id: '1', completePriceMinor: 9900n });
    await expect(service.findPublicBySlug('published-cert')).resolves.toMatchObject({
      completePriceMinor: '9900',
    });
  });

  it('maps unique constraint errors to conflict', async () => {
    prisma.certification.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: '6.19.0',
      }),
    );
    await expect(
      service.create({
        providerId: '00000000-0000-4000-8000-000000000000',
        code: 'GH-600',
        slug: 'gh-600',
        name: 'GH-600',
        freeQuestionQuota: 10,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('maps missing certification updates to not found', async () => {
    prisma.certification.update.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('missing', {
        code: 'P2025',
        clientVersion: '6.19.0',
      }),
    );
    await expect(
      service.update('00000000-0000-4000-8000-000000000000', { name: 'Updated' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('updates metadata without changing publication or related records', async () => {
    prisma.certification.update.mockResolvedValue({ id: '1', name: 'Updated', completePriceMinor: null });
    await service.update('1', { name: 'Updated' });
    expect(prisma.certification.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: '1' }, data: { name: 'Updated' } }),
    );
  });
});
