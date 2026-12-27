import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { QuestionBuilderController } from './question-builder.controller';
import { QuestionBuilderService } from './question-builder.service';

@Module({
  imports: [AuthModule, PrismaModule],
  controllers: [QuestionBuilderController],
  providers: [QuestionBuilderService],
})
export class QuestionBuilderModule {}
