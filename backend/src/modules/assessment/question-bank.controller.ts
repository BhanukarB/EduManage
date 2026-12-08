import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from '../../common/guards/auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Permissions } from '../../utils/decorators/permission.decorator';
import {
  CreateBankQuestionAPI,
  DeleteBankQuestionAPI,
  ListBankQuestionsAPI,
  UpdateBankQuestionAPI,
} from '../../utils/routes/assessment.routes';
import type { AuthenticatedAssessmentRequest } from './assessment.constants';
import { actorFromRequest } from './assessment.controller';
import {
  BankQuestionDto,
  BankQuestionPageDto,
  CreateBankQuestionDto,
  ListBankQuestionsQueryDto,
  UpdateBankQuestionDto,
} from './dtos/assessment.dto';
import { QuestionBankRepository } from './question-bank.repository';

const strictPipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

@ApiTags('question-bank')
@ApiBearerAuth()
@UseGuards(AuthGuard, PermissionsGuard)
@Controller('question-bank')
export class QuestionBankController {
  constructor(private readonly repo: QuestionBankRepository) {}

  @Post(CreateBankQuestionAPI.path)
  @Permissions(...CreateBankQuestionAPI.permissions)
  @ApiOperation({ summary: 'Create a teacher-authored question in the organisation question bank' })
  create(
    @Req() req: AuthenticatedAssessmentRequest,
    @Body(strictPipe) dto: CreateBankQuestionDto,
  ): Promise<BankQuestionDto> {
    return this.repo.create(actorFromRequest(req), dto);
  }

  @Get(ListBankQuestionsAPI.path)
  @Permissions(...ListBankQuestionsAPI.permissions)
  @ApiOperation({ summary: 'List teacher-authored questions in the organisation question bank' })
  list(
    @Req() req: AuthenticatedAssessmentRequest,
    @Query(strictPipe) query: ListBankQuestionsQueryDto,
  ): Promise<BankQuestionPageDto> {
    return this.repo.list(actorFromRequest(req), query);
  }

  @Patch(UpdateBankQuestionAPI.path)
  @Permissions(...UpdateBankQuestionAPI.permissions)
  @ApiOperation({ summary: 'Update a teacher-authored question' })
  update(
    @Req() req: AuthenticatedAssessmentRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(strictPipe) dto: UpdateBankQuestionDto,
  ): Promise<BankQuestionDto> {
    return this.repo.update(actorFromRequest(req), id, dto);
  }

  @Delete(DeleteBankQuestionAPI.path)
  @Permissions(...DeleteBankQuestionAPI.permissions)
  @ApiOperation({ summary: 'Soft-delete a teacher-authored question' })
  async remove(
    @Req() req: AuthenticatedAssessmentRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ deleted: true }> {
    await this.repo.softDelete(actorFromRequest(req), id);
    return { deleted: true };
  }
}
