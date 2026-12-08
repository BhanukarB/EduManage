import { RequestMethod } from '@nestjs/common';
import { PermissionEnum } from '../constants/permissions';
import { Service } from '../constants/service';

export const CreateAssessmentAPI = {
  path: '',
  endpoint: [Service.ASSESSMENT_API_PREFIX],
  method: RequestMethod.POST,
  permissions: [PermissionEnum.CREATE_ASSESSMENT],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/assessments',
};

export const ListAssessmentsAPI = {
  path: '',
  endpoint: [Service.ASSESSMENT_API_PREFIX],
  method: RequestMethod.GET,
  permissions: [PermissionEnum.VIEW_ASSESSMENTS],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/assessments',
};

export const ListEligibleAssessmentTargetsAPI = {
  path: 'targets',
  endpoint: [`${Service.ASSESSMENT_API_PREFIX}targets`],
  method: RequestMethod.GET,
  permissions: [PermissionEnum.VIEW_ASSESSMENTS],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/assessments/targets',
};

export const GetAssessmentAPI = {
  path: ':id',
  endpoint: [`${Service.ASSESSMENT_API_PREFIX}:id`],
  method: RequestMethod.GET,
  permissions: [PermissionEnum.VIEW_ASSESSMENTS],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/assessments/:id',
};

export const UpdateAssessmentAPI = {
  path: ':id',
  endpoint: [`${Service.ASSESSMENT_API_PREFIX}:id`],
  method: RequestMethod.PATCH,
  permissions: [PermissionEnum.UPDATE_ASSESSMENT],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/assessments/:id',
};

export const PublishAssessmentAPI = {
  path: ':id/publish',
  endpoint: [`${Service.ASSESSMENT_API_PREFIX}:id/publish`],
  method: RequestMethod.POST,
  permissions: [PermissionEnum.PUBLISH_ASSESSMENT],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/assessments/:id/publish',
};

export const ReleaseAssessmentAnswersAPI = {
  path: ':id/release-answers',
  endpoint: [`${Service.ASSESSMENT_API_PREFIX}:id/release-answers`],
  method: RequestMethod.POST,
  permissions: [PermissionEnum.PUBLISH_ASSESSMENT],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/assessments/:id/release-answers',
};

export const CloseAssessmentAPI = {
  path: ':id/close',
  endpoint: [`${Service.ASSESSMENT_API_PREFIX}:id/close`],
  method: RequestMethod.POST,
  permissions: [PermissionEnum.UPDATE_ASSESSMENT],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/assessments/:id/close',
};

export const ListStudentAssessmentsAPI = {
  path: '',
  endpoint: [Service.STUDENT_ASSESSMENT_API_PREFIX],
  method: RequestMethod.GET,
  permissions: [PermissionEnum.VIEW_ASSIGNED_ASSESSMENTS],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/student/assessments',
};

export const GetStudentAssessmentAPI = {
  path: ':id',
  endpoint: [`${Service.STUDENT_ASSESSMENT_API_PREFIX}:id`],
  method: RequestMethod.GET,
  permissions: [PermissionEnum.VIEW_ASSIGNED_ASSESSMENTS],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/student/assessments/:id',
};

export const ListAssessmentAttemptsAPI = {
  path: ':id/attempts',
  endpoint: [`${Service.ASSESSMENT_API_PREFIX}:id/attempts`],
  method: RequestMethod.GET,
  permissions: [PermissionEnum.VIEW_ASSESSMENTS],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/assessments/:id/attempts',
};

export const GetAttemptForGradingAPI = {
  path: ':id/attempts/:attemptId',
  endpoint: [`${Service.ASSESSMENT_API_PREFIX}:id/attempts/:attemptId`],
  method: RequestMethod.GET,
  permissions: [PermissionEnum.VIEW_ASSESSMENTS],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/assessments/:id/attempts/:attemptId',
};

export const GradeAttemptAPI = {
  path: ':id/attempts/:attemptId/grade',
  endpoint: [`${Service.ASSESSMENT_API_PREFIX}:id/attempts/:attemptId/grade`],
  method: RequestMethod.POST,
  permissions: [PermissionEnum.GRADE_ASSESSMENT],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/assessments/:id/attempts/:attemptId/grade',
};

export const GetAssessmentReportAPI = {
  path: ':id/report',
  endpoint: [`${Service.ASSESSMENT_API_PREFIX}:id/report`],
  method: RequestMethod.GET,
  permissions: [PermissionEnum.VIEW_ASSESSMENTS],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/assessments/:id/report',
};

export const StartAssessmentAttemptAPI = {
  path: ':id/start',
  endpoint: [`${Service.STUDENT_ASSESSMENT_API_PREFIX}:id/start`],
  method: RequestMethod.POST,
  permissions: [PermissionEnum.TAKE_ASSESSMENT],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/student/assessments/:id/start',
};

export const SaveAttemptAnswersAPI = {
  path: ':attemptId/answers',
  endpoint: ['/student/assessment-attempts/:attemptId/answers'],
  method: RequestMethod.PUT,
  permissions: [PermissionEnum.TAKE_ASSESSMENT],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/student/assessment-attempts/:attemptId/answers',
};

export const SubmitAttemptAPI = {
  path: ':attemptId/submit',
  endpoint: ['/student/assessment-attempts/:attemptId/submit'],
  method: RequestMethod.POST,
  permissions: [PermissionEnum.TAKE_ASSESSMENT],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/student/assessment-attempts/:attemptId/submit',
};

export const GetAttemptResultAPI = {
  path: ':attemptId/result',
  endpoint: ['/student/assessment-attempts/:attemptId/result'],
  method: RequestMethod.GET,
  permissions: [PermissionEnum.VIEW_ASSESSMENT_RESULT],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/student/assessment-attempts/:attemptId/result',
};

export const CreateBankQuestionAPI = {
  path: '',
  endpoint: ['/question-bank'],
  method: RequestMethod.POST,
  permissions: [PermissionEnum.MANAGE_QUESTION_BANK],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/question-bank',
};

export const ListBankQuestionsAPI = {
  path: '',
  endpoint: ['/question-bank'],
  method: RequestMethod.GET,
  permissions: [PermissionEnum.VIEW_ASSESSMENTS],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/question-bank',
};

export const UpdateBankQuestionAPI = {
  path: ':id',
  endpoint: ['/question-bank/:id'],
  method: RequestMethod.PATCH,
  permissions: [PermissionEnum.MANAGE_QUESTION_BANK],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/question-bank/:id',
};

export const DeleteBankQuestionAPI = {
  path: ':id',
  endpoint: ['/question-bank/:id'],
  method: RequestMethod.DELETE,
  permissions: [PermissionEnum.MANAGE_QUESTION_BANK],
  service: Service.ASSESSMENT_SERVICE,
  sample: '/question-bank/:id',
};
