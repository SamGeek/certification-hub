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
    catalogueSettings: { findUnique: jest.Mock; upsert: jest.Mock };
    contentPackage: { findFirst: jest.Mock };
    dumpQuestion: { findMany: jest.Mock; count: jest.Mock };
    freeQuestionSelection: { findMany: jest.Mock };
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
      catalogueSettings: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn(),
      },
      contentPackage: { findFirst: jest.fn() },
      dumpQuestion: { findMany: jest.fn(), count: jest.fn() },
      freeQuestionSelection: { findMany: jest.fn() },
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

  it('uses the global default price only when a certification has no specific price', async () => {
    prisma.certification.findMany.mockResolvedValue([
      { id: 'specific', completePriceMinor: 2500n, currency: 'EUR' },
      { id: 'default', completePriceMinor: null, currency: null },
      { id: 'partial', completePriceMinor: null, currency: 'USD' },
      { id: 'partial-price', completePriceMinor: 900n, currency: null },
    ]);
    prisma.certification.count.mockResolvedValue(4);
    prisma.catalogueSettings.findUnique.mockResolvedValue({ defaultPriceMinor: 1000n, defaultCurrency: 'EUR' });

    const result = await service.findPublic({ page: 1, limit: 10, sortOrder: 'ASC' });

    expect(result.data.map(({ completePriceMinor, currency }) => [completePriceMinor, currency]))
      .toEqual([['2500', 'EUR'], ['1000', 'EUR'], [null, 'USD'], ['900', null]]);
  });

  it('stores a paired global price and currency and permits clearing both', async () => {
    prisma.catalogueSettings.upsert.mockResolvedValue({ defaultPriceMinor: 1000n, defaultCurrency: 'EUR' });
    await expect(service.updateCatalogueSettings('1000', 'EUR')).resolves.toEqual({
      defaultPriceMinor: '1000', defaultCurrency: 'EUR',
    });
    expect(prisma.catalogueSettings.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 1 },
      create: { id: 1, defaultPriceMinor: 1000n, defaultCurrency: 'EUR' },
    }));

    prisma.catalogueSettings.upsert.mockResolvedValue({ defaultPriceMinor: null, defaultCurrency: null });
    await expect(service.updateCatalogueSettings(null, null)).resolves.toEqual({
      defaultPriceMinor: null, defaultCurrency: null,
    });
    await expect(service.updateCatalogueSettings('1000', null)).rejects.toThrow();
  });

  it('returns published questions in pages of ten for the currently published version', async () => {
    const freeQuestionIds = Array.from({ length: 11 }, (_, index) => `question-${index + 1}`);
    prisma.certification.findFirst.mockResolvedValue({
      id: 'cert-1', freeQuestionQuota: 11, freeSelectionMode: 'DEFAULT_FIRST_N',
    });
    prisma.contentPackage.findFirst.mockResolvedValue({ id: 'package-1' });
    prisma.dumpQuestion.findMany
      .mockResolvedValueOnce(freeQuestionIds.map((id) => ({ id })))
      .mockResolvedValueOnce([
        {
          id: 'question-11',
          questionType: 'SINGLE_CHOICE',
          questionText: 'Question',
          answerOptions: [{ optionKey: 'A', optionText: 'Choice' }],
          explanation: null,
        },
      ]);

    const result = await service.findPublicQuestions('example-cert', '2');

    expect(prisma.dumpQuestion.findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: { contentPackageId: 'package-1', isPublished: true },
      take: 11,
    }));
    expect(prisma.contentPackage.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { certificationId: 'cert-1', status: 'PUBLISHED' },
    }));
    expect(prisma.dumpQuestion.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: { contentPackageId: 'package-1', isPublished: true, id: { in: ['question-11'] } },
    }));
    expect(result.meta).toEqual({ page: 2, limit: 10, total: 11, totalPages: 2 });
    expect(result.data[0].answerOptions[0]).not.toHaveProperty('isCorrect');
  });

  it('rejects question pages that overflow the database offset range', async () => {
    await expect(service.findPublicQuestions('example-cert', '214748366')).rejects.toThrow();
  });

  it('returns an empty page instead of repeating the final page for an out-of-range request', async () => {
    prisma.certification.findFirst.mockResolvedValue({
      id: 'cert-1', freeQuestionQuota: 1, freeSelectionMode: 'DEFAULT_FIRST_N',
    });
    prisma.contentPackage.findFirst.mockResolvedValue({ id: 'package-1' });
    prisma.dumpQuestion.findMany.mockResolvedValueOnce([{ id: 'question-1' }]);

    const result = await service.findPublicQuestions('example-cert', '2');

    expect(result).toEqual({
      data: [],
      meta: { page: 2, limit: 10, total: 1, totalPages: 1 },
    });
    expect(prisma.dumpQuestion.findMany).toHaveBeenCalledTimes(1);
  });

  it('limits curated previews to the explicitly selected free questions', async () => {
    prisma.certification.findFirst.mockResolvedValue({
      id: 'cert-1', freeQuestionQuota: 2, freeSelectionMode: 'CURATED',
    });
    prisma.contentPackage.findFirst.mockResolvedValue({ id: 'package-1' });
    prisma.freeQuestionSelection.findMany.mockResolvedValue([
      { questionId: 'free-question-b' },
      { questionId: 'free-question-a' },
    ]);
    prisma.dumpQuestion.findMany.mockResolvedValue([
      { id: 'free-question-a', questionType: 'SINGLE_CHOICE', questionText: 'A', answerOptions: [], explanation: null },
      { id: 'free-question-b', questionType: 'SINGLE_CHOICE', questionText: 'B', answerOptions: [], explanation: null },
    ]);

    const result = await service.findPublicQuestions('example-cert');

    expect(prisma.freeQuestionSelection.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        certificationId: 'cert-1',
        contentPackageId: 'package-1',
        question: { isPublished: true },
      },
      take: 2,
    }));
    expect(prisma.dumpQuestion.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { contentPackageId: 'package-1', isPublished: true, id: { in: ['free-question-b', 'free-question-a'] } },
    }));
    expect(result.data.map((question) => question.id)).toEqual(['free-question-b', 'free-question-a']);
    expect(result.meta.total).toBe(2);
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
