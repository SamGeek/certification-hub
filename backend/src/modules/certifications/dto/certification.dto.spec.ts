import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateCertificationDto } from './create-certification.dto';
import { UpdateCertificationDto } from './update-certification.dto';
import { UpdatePublicationDto } from './update-publication.dto';

const validCreate = {
  providerId: '00000000-0000-4000-8000-000000000000',
  code: 'GH-600',
  slug: 'gh-600',
  name: 'GH-600',
  freeQuestionQuota: '0',
};

describe('Certification DTO validation', () => {
  it('accepts a valid create payload and transforms the quota to a number', async () => {
    const dto = plainToInstance(CreateCertificationDto, validCreate);
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.freeQuestionQuota).toBe(0);
  });

  it('rejects null or negative quotas', async () => {
    for (const freeQuestionQuota of [null, -1]) {
      const dto = plainToInstance(CreateCertificationDto, {
        ...validCreate,
        freeQuestionQuota,
      });
      expect((await validate(dto)).map(({ property }) => property)).toContain(
        'freeQuestionQuota',
      );
    }
  });

  it('requires an ISO currency code when a price is provided', async () => {
    const dto = plainToInstance(CreateCertificationDto, {
      ...validCreate,
      completePriceMinor: '1234',
    });
    expect((await validate(dto)).map(({ property }) => property)).toContain('currency');
  });

  it('rejects malformed currency and null update prices', async () => {
    const invalidCurrency = plainToInstance(CreateCertificationDto, {
      ...validCreate,
      currency: 'usd',
    });
    expect((await validate(invalidCurrency)).map(({ property }) => property)).toContain(
      'currency',
    );

    const nullPrice = plainToInstance(UpdateCertificationDto, {
      completePriceMinor: null,
    });
    expect((await validate(nullPrice)).map(({ property }) => property)).toContain(
      'completePriceMinor',
    );
  });

  it('accepts only known publication states', async () => {
    const invalid = plainToInstance(UpdatePublicationDto, { status: 'PUBLISHED_NOW' });
    const valid = plainToInstance(UpdatePublicationDto, { status: 'PUBLISHED' });

    expect(await validate(invalid)).not.toHaveLength(0);
    expect(await validate(valid)).toHaveLength(0);
  });
});
