import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

class ReviewOptionDto {
  @IsOptional()
  @IsString()
  @MaxLength(8)
  optionKey?: string | null;

  @IsString()
  @Matches(/\S/)
  @MaxLength(2000)
  optionText!: string;

  @IsOptional()
  @IsBoolean()
  isCorrect?: boolean | null;
}

class ReviewQuestionDto {
  @IsOptional()
  @IsUUID()
  id?: string;

  @IsOptional()
  @IsUUID()
  sourcePageId?: string;

  @IsOptional()
  @IsUUID()
  idempotencyKey?: string;

  @IsIn(['NEEDS_REVIEW', 'APPROVED', 'REJECTED'])
  reviewStatus!: 'NEEDS_REVIEW' | 'APPROVED' | 'REJECTED';

  @IsString()
  @Matches(/\S/)
  @MaxLength(20000)
  questionText!: string;

  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ReviewOptionDto)
  answerOptions!: ReviewOptionDto[];

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  explanationText?: string | null;
}

export class ReviewImportDto {
  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => ReviewQuestionDto)
  questions!: ReviewQuestionDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1000)
  @IsUUID(undefined, { each: true })
  resolvedWarningIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1000)
  @IsUUID(undefined, { each: true })
  reviewedPageResultIds?: string[];
}
