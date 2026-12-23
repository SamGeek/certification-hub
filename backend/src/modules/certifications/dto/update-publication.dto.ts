import { IsIn } from 'class-validator';
import { CertificationStatus } from '@prisma/client';

export class UpdatePublicationDto {
  @IsIn([CertificationStatus.DRAFT, CertificationStatus.PUBLISHED, CertificationStatus.ARCHIVED])
  status!: CertificationStatus;
}
