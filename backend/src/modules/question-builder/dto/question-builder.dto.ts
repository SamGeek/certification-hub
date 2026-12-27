import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export class CreateBuilderPackageDto {
  @IsUUID()
  certificationId!: string;

  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/)
  versionLabel!: string;
}

export class BuilderOptionDto {
  @IsOptional()
  @IsString()
  @MaxLength(8)
  optionKey?: string | null;

  @IsString()
  @Matches(/\S/)
  @MaxLength(2000)
  optionText!: string;

  @IsBoolean()
  isCorrect!: boolean;
}

export class BuilderQuestionDto {
  @IsString()
  @Matches(/\S/)
  @MaxLength(20000)
  questionText!: string;

  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => BuilderOptionDto)
  answerOptions!: BuilderOptionDto[];

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  explanationText?: string | null;
}

export class ReorderBuilderQuestionsDto {
  @IsArray()
  @ArrayMaxSize(1000)
  @IsUUID(undefined, { each: true })
  questionIds!: string[];
}
