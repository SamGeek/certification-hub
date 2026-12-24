import { IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';

export class CreatePackageDto {
  @IsUUID()
  certificationId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(40)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]*$/)
  versionLabel!: string;
}
