import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from '../../common/guards/auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Permissions } from '../../utils/decorators/permission.decorator';
import {
  GetAttemptResultAPI,
  SaveAttemptAnswersAPI,
  SubmitAttemptAPI,
} from '../../utils/routes/assessment.routes';
import type { AuthenticatedAssessmentRequest } from './assessment.constants';
import { AssessmentAttemptRepository } from './assessment-attempt.repository';
import { actorFromRequest } from './assessment.controller';
import { AttemptResultResponseDto, SaveAttemptAnswersDto } from './dtos/assessment.dto';

const strictPipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

@ApiTags('student-assessment-attempts')
@ApiBearerAuth()
@UseGuards(AuthGuard, PermissionsGuard)
@Controller('student/assessment-attempts')
export class StudentAttemptController {
  constructor(private readonly attemptRepo: AssessmentAttemptRepository) {}

  @Put(SaveAttemptAnswersAPI.path)
  @Permissions(...SaveAttemptAnswersAPI.permissions)
  @ApiOperation({ summary: 'Autosave answers for an in-progress attempt' })
  saveAnswers(
    @Req() req: AuthenticatedAssessmentRequest,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Body(strictPipe) dto: SaveAttemptAnswersDto,
  ): Promise<{ saved: number; serverTime: string }> {
    return this.attemptRepo.saveAttemptAnswers(actorFromRequest(req), attemptId, dto);
  }

  @Post(SubmitAttemptAPI.path)
  @Permissions(...SubmitAttemptAPI.permissions)
  @ApiOperation({ summary: 'Submit an in-progress attempt and compute objective grading' })
  submitAttempt(
    @Req() req: AuthenticatedAssessmentRequest,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
  ): Promise<AttemptResultResponseDto> {
    return this.attemptRepo.submitAttempt(actorFromRequest(req), attemptId);
  }

  @Get(GetAttemptResultAPI.path)
  @Permissions(...GetAttemptResultAPI.permissions)
  @ApiOperation({ summary: 'Get attempt status and released results' })
  getAttemptResult(
    @Req() req: AuthenticatedAssessmentRequest,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
  ): Promise<AttemptResultResponseDto> {
    return this.attemptRepo.getAttemptResult(actorFromRequest(req), attemptId);
  }
}
