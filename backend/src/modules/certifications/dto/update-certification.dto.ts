import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { AvailabilityMode } from '@prisma/client';

export class UpdateCertificationDto {
  @ValidateIf((_dto, value) => value !== undefined)
  @IsString()
  @Matches(/^[A-Z0-9][A-Z0-9._-]{0,63}$/)
  code?: string;

  @ValidateIf((_dto, value) => value !== undefined)
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  @MaxLength(100)
  slug?: string;

  @ValidateIf((_dto, value) => value !== undefined)
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  level?: string;

  @ValidateIf((_dto, value) => value !== undefined)
  @Transform(({ value }) => (value === null || value === '' ? value : Number(value)))
  @IsInt()
  @Min(0)
  @Max(2147483647)
  freeQuestionQuota?: number;

  @ValidateIf((_dto, value) => value !== undefined && value !== null)
  @IsString()
  @Matches(/^(0|[1-9]\d{0,18})$/)
  completePriceMinor?: string | null;

  @ValidateIf(
    (_dto: UpdateCertificationDto, value) => value !== undefined && value !== null,
  )
  @IsString()
  @Matches(/^[A-Z]{3}$/)
  currency?: string | null;

  @ValidateIf((_dto, value) => value !== undefined)
  @IsIn(Object.values(AvailabilityMode))
  availabilityMode?: AvailabilityMode;
}
