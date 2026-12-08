import {
  Body,
  Controller,
  ForbiddenException,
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
  CloseAssessmentAPI,
  CreateAssessmentAPI,
  GetAssessmentAPI,
  GetAssessmentReportAPI,
  GetAttemptForGradingAPI,
  GradeAttemptAPI,
  ListAssessmentAttemptsAPI,
  ListAssessmentsAPI,
  ListEligibleAssessmentTargetsAPI,
  PublishAssessmentAPI,
  ReleaseAssessmentAnswersAPI,
  UpdateAssessmentAPI,
} from '../../utils/routes/assessment.routes';
import type {
  AssessmentActor,
  AuthenticatedAssessmentRequest,
} from './assessment.constants';
import { AssessmentAttemptRepository } from './assessment-attempt.repository';
import { AssessmentService } from './assessment.service';
import {
  AssessmentReportDto,
  CreateAssessmentDto,
  EligibleTargetOptionDto,
  GradeAttemptDto,
  ListAssessmentsQueryDto,
  ListEligibleTargetsQueryDto,
  PublishAssessmentDto,
  TeacherAssessmentDetailDto,
  TeacherAssessmentPageDto,
  TeacherAttemptDetailDto,
  TeacherAttemptSummaryDto,
  UpdateAssessmentDto,
} from './dtos/assessment.dto';

export function actorFromRequest(req: AuthenticatedAssessmentRequest): AssessmentActor {
  const user = req.user;
  if (!user?.uid || !user.orgId || !user.roles?.length) {
    throw new ForbiddenException('Active organisation assignment is required');
  }
  return {
    uid: user.uid,
    orgId: user.orgId,
    branchId: user.branchId ?? null,
    role: user.roles[0],
  };
}

function forwardHeadersFromRequest(req: AuthenticatedAssessmentRequest): Record<string, string> {
  const headers: Record<string, string> = {};
  if (typeof req.headers.authorization === 'string') {
    headers.authorization = req.headers.authorization;
  }
  for (const name of ['x-active-role-id', 'x-active-org-id', 'x-active-branch-id']) {
    const val = req.headers[name];
    if (typeof val === 'string') {
      headers[name] = val;
    }
  }
  return headers;
}

const strictPipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

@ApiTags('assessments')
@ApiBearerAuth()
@UseGuards(AuthGuard, PermissionsGuard)
@Controller('assessments')
export class AssessmentController {
  constructor(
    private readonly assessmentService: AssessmentService,
    private readonly attemptRepo: AssessmentAttemptRepository,
  ) {}

  @Get(ListEligibleAssessmentTargetsAPI.path)
  @Permissions(...ListEligibleAssessmentTargetsAPI.permissions)
  @ApiOperation({ summary: 'List eligible section/batch targets for the teacher and subject' })
  listEligibleTargets(
    @Req() req: AuthenticatedAssessmentRequest,
    @Query(strictPipe) query: ListEligibleTargetsQueryDto,
  ): Promise<EligibleTargetOptionDto[]> {
    return this.assessmentService.listEligibleTargets(actorFromRequest(req), query);
  }

  @Post(CreateAssessmentAPI.path)
  @Permissions(...CreateAssessmentAPI.permissions)
  @ApiOperation({ summary: 'Create a practice set draft (or publish immediately)' })
  createAssessment(
    @Req() req: AuthenticatedAssessmentRequest,
    @Body(strictPipe) dto: CreateAssessmentDto,
  ): Promise<TeacherAssessmentDetailDto> {
    return this.assessmentService.createAssessment(
      actorFromRequest(req),
      dto,
      forwardHeadersFromRequest(req),
    );
  }

  @Get(ListAssessmentsAPI.path)
  @Permissions(...ListAssessmentsAPI.permissions)
  @ApiOperation({ summary: 'List scoped assessments for teacher/admin' })
  listAssessments(
    @Req() req: AuthenticatedAssessmentRequest,
    @Query(strictPipe) query: ListAssessmentsQueryDto,
  ): Promise<TeacherAssessmentPageDto> {
    return this.assessmentService.listTeacherAssessments(actorFromRequest(req), query);
  }

  @Get(GetAssessmentAPI.path)
  @Permissions(...GetAssessmentAPI.permissions)
  @ApiOperation({ summary: 'Get authorized assessment detail with question snapshots' })
  getAssessment(
    @Req() req: AuthenticatedAssessmentRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TeacherAssessmentDetailDto> {
    return this.assessmentService.getTeacherAssessment(actorFromRequest(req), id);
  }

  @Patch(UpdateAssessmentAPI.path)
  @Permissions(...UpdateAssessmentAPI.permissions)
  @ApiOperation({ summary: 'Update a draft assessment' })
  updateAssessment(
    @Req() req: AuthenticatedAssessmentRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(strictPipe) dto: UpdateAssessmentDto,
  ): Promise<TeacherAssessmentDetailDto> {
    return this.assessmentService.updateDraft(
      actorFromRequest(req),
      id,
      dto,
      forwardHeadersFromRequest(req),
    );
  }

  @Post(PublishAssessmentAPI.path)
  @Permissions(...PublishAssessmentAPI.permissions)
  @ApiOperation({ summary: 'Publish an assessment to target sections/batches' })
  publishAssessment(
    @Req() req: AuthenticatedAssessmentRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(strictPipe) dto: PublishAssessmentDto,
  ): Promise<TeacherAssessmentDetailDto> {
    return this.assessmentService.publishAssessment(
      actorFromRequest(req),
      id,
      dto,
      forwardHeadersFromRequest(req),
    );
  }

  @Post(ReleaseAssessmentAnswersAPI.path)
  @Permissions(...ReleaseAssessmentAnswersAPI.permissions)
  @ApiOperation({ summary: 'Release answers and explanations for a published practice set' })
  releaseAnswers(
    @Req() req: AuthenticatedAssessmentRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TeacherAssessmentDetailDto> {
    return this.assessmentService.releaseAnswers(actorFromRequest(req), id);
  }

  @Post(CloseAssessmentAPI.path)
  @Permissions(...CloseAssessmentAPI.permissions)
  @ApiOperation({ summary: 'Close a published assessment' })
  closeAssessment(
    @Req() req: AuthenticatedAssessmentRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TeacherAssessmentDetailDto> {
    return this.assessmentService.closeAssessment(actorFromRequest(req), id);
  }

  @Get(ListAssessmentAttemptsAPI.path)
  @Permissions(...ListAssessmentAttemptsAPI.permissions)
  @ApiOperation({ summary: 'List student attempts for an assessment' })
  listAttempts(
    @Req() req: AuthenticatedAssessmentRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TeacherAttemptSummaryDto[]> {
    return this.attemptRepo.listTeacherAttempts(actorFromRequest(req), id);
  }

  @Get(GetAttemptForGradingAPI.path)
  @Permissions(...GetAttemptForGradingAPI.permissions)
  @ApiOperation({ summary: 'Get a student attempt with responses for grading or review' })
  getAttemptForGrading(
    @Req() req: AuthenticatedAssessmentRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
  ): Promise<TeacherAttemptDetailDto> {
    return this.attemptRepo.getAttemptForGrading(actorFromRequest(req), id, attemptId);
  }

  @Post(GradeAttemptAPI.path)
  @Permissions(...GradeAttemptAPI.permissions)
  @ApiOperation({ summary: 'Submit manual grades and feedback for an attempt' })
  gradeAttempt(
    @Req() req: AuthenticatedAssessmentRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Body(strictPipe) dto: GradeAttemptDto,
  ): Promise<TeacherAttemptDetailDto> {
    return this.attemptRepo.gradeAttempt(actorFromRequest(req), id, attemptId, dto);
  }

  @Get(GetAssessmentReportAPI.path)
  @Permissions(...GetAssessmentReportAPI.permissions)
  @ApiOperation({ summary: 'Get aggregated score and per-question performance report' })
  getAssessmentReport(
    @Req() req: AuthenticatedAssessmentRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AssessmentReportDto> {
    return this.attemptRepo.getAssessmentReport(actorFromRequest(req), id);
  }
}
