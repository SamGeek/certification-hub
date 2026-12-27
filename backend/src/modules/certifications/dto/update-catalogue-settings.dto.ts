import { ValidateIf, IsString, Matches } from 'class-validator';

export class UpdateCatalogueSettingsDto {
  @ValidateIf((_dto, value) => value !== undefined && value !== null)
  @IsString()
  @Matches(/^(0|[1-9]\d{0,18})$/)
  defaultPriceMinor!: string | null;

  @ValidateIf((_dto, value) => value !== undefined && value !== null)
  @IsString()
  @Matches(/^[A-Z]{3}$/)
  defaultCurrency!: string | null;
}
