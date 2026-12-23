import {
  IsBoolean, IsEnum, IsInt, IsOptional, IsString, Matches,
  Max, MaxLength, Min, ValidateIf,
} from 'class-validator';

export enum FreeSelectionModeDto { DEFAULT_FIRST_N = 'DEFAULT_FIRST_N', CURATED = 'CURATED' }
export enum AvailabilityModeDto {
  FREE_ONLY = 'FREE_ONLY', COMPLETE_FOR_SALE = 'COMPLETE_FOR_SALE',
  PREORDER = 'PREORDER', COMPLETE_AVAILABLE = 'COMPLETE_AVAILABLE',
}

export class CreateCertificationDto {
  @IsString() @MaxLength(80) providerId!: string;
  @IsString() @Matches(/^[A-Z0-9][A-Z0-9._-]{1,39}$/) code!: string;
  @IsString() @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/) @MaxLength(100) slug!: string;
  @IsString() @MaxLength(160) name!: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsString() @MaxLength(80) level?: string;
  @IsInt() @Min(0) @Max(100000) freeQuestionQuota = 0;
  @IsOptional() @IsEnum(FreeSelectionModeDto) freeSelectionMode = FreeSelectionModeDto.DEFAULT_FIRST_N;
  @IsOptional() @IsInt() @Min(0) completePriceMinor?: number;
  @ValidateIf((o) => o.completePriceMinor !== undefined)
  @IsString() @Matches(/^[A-Z]{3}$/) currency?: string;
  @IsOptional() @IsEnum(AvailabilityModeDto) availabilityMode = AvailabilityModeDto.FREE_ONLY;
}

export class UpdateCertificationDto {
  @IsOptional() @IsString() @MaxLength(80) providerId?: string;
  @IsOptional() @IsString() @Matches(/^[A-Z0-9][A-Z0-9._-]{1,39}$/) code?: string;
  @IsOptional() @IsString() @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/) @MaxLength(100) slug?: string;
  @IsOptional() @IsString() @MaxLength(160) name?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsString() @MaxLength(80) level?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100000) freeQuestionQuota?: number;
  @IsOptional() @IsEnum(FreeSelectionModeDto) freeSelectionMode?: FreeSelectionModeDto;
  @IsOptional() @IsInt() @Min(0) completePriceMinor?: number;
  @IsOptional() @IsString() @Matches(/^[A-Z]{3}$/) currency?: string;
  @IsOptional() @IsEnum(AvailabilityModeDto) availabilityMode?: AvailabilityModeDto;
}

export class SetPublicationDto {
  @IsBoolean()
  published!: boolean;
}
