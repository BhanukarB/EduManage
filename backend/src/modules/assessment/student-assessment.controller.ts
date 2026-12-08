import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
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
  GetStudentAssessmentAPI,
  ListStudentAssessmentsAPI,
  StartAssessmentAttemptAPI,
} from '../../utils/routes/assessment.routes';
import type { AuthenticatedAssessmentRequest } from './assessment.constants';
import { AssessmentAttemptRepository } from './assessment-attempt.repository';
import { actorFromRequest } from './assessment.controller';
import { AssessmentService } from './assessment.service';
import {
  AttemptStartResponseDto,
  ListStudentAssessmentsQueryDto,
  StudentAssessmentDetailDto,
  StudentAssessmentPageDto,
} from './dtos/assessment.dto';

const strictPipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

@ApiTags('student-assessments')
@ApiBearerAuth()
@UseGuards(AuthGuard, PermissionsGuard)
@Controller('student/assessments')
export class StudentAssessmentController {
  constructor(
    private readonly assessmentService: AssessmentService,
    private readonly attemptRepo: AssessmentAttemptRepository,
  ) {}

  @Get(ListStudentAssessmentsAPI.path)
  @Permissions(...ListStudentAssessmentsAPI.permissions)
  @ApiOperation({ summary: 'List published practice sets for an enrolled student group and subject' })
  listStudentAssessments(
    @Req() req: AuthenticatedAssessmentRequest,
    @Query(strictPipe) query: ListStudentAssessmentsQueryDto,
  ): Promise<StudentAssessmentPageDto> {
    return this.assessmentService.listStudentAssessments(actorFromRequest(req), query);
  }

  @Get(GetStudentAssessmentAPI.path)
  @Permissions(...GetStudentAssessmentAPI.permissions)
  @ApiOperation({ summary: 'Get a published practice set with authorized answer visibility' })
  getStudentAssessment(
    @Req() req: AuthenticatedAssessmentRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<StudentAssessmentDetailDto> {
    return this.assessmentService.getStudentAssessment(actorFromRequest(req), id);
  }

  @Post(StartAssessmentAttemptAPI.path)
  @Permissions(...StartAssessmentAttemptAPI.permissions)
  @ApiOperation({ summary: 'Start or resume a graded assignment or timed test attempt' })
  startAttempt(
    @Req() req: AuthenticatedAssessmentRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AttemptStartResponseDto> {
    return this.attemptRepo.startOrResumeAttempt(actorFromRequest(req), id);
  }
}
