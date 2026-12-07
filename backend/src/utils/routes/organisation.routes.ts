import { RequestMethod } from '@nestjs/common';
import { Service } from '../constants/service';
import { PermissionEnum } from '../constants/permissions';

export const CreateOrganisationAPI = {
  path: '/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}create`,
    `${Service.ORGANISATION_API_PREFIX}v1/create`,
  ],
  method: RequestMethod.POST,
  argument: '',
  permissions: [PermissionEnum.CREATE_ORGANISATION],
  service: Service.ORGANISATION_SERVICE,
  sample: '/create',
};

export const GetOrganisationByIdAPI = {
    path: '/get/:id',
    endpoint: [
      `${Service.ORGANISATION_API_PREFIX}get/:id`,
      `${Service.ORGANISATION_API_PREFIX}v1/get/:id`,
    ],
    method: RequestMethod.GET,
    argument: 'id',
    permissions: [PermissionEnum.GET_ORGANISATION_BY_ID],
    service: Service.ORGANISATION_SERVICE,
    sample: '/get/1',
}

export const GetOrganisationAdminsAPI = {
  path: '/:orgId/org-admins',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/org-admins`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/org-admins`,
  ],
  method: RequestMethod.GET,
  argument: 'orgId',
  permissions: [PermissionEnum.GET_ORGANISATION_BY_ID],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/org-admins',
};

export const UpdateOrganisationAPI = {
    path: '/update/:id',
    endpoint: [
      `${Service.ORGANISATION_API_PREFIX}update/:id`,
      `${Service.ORGANISATION_API_PREFIX}v1/update/:id`,
    ],
    method: RequestMethod.PUT,
    argument: 'id',
    permissions: [PermissionEnum.UPDATE_ORGANISATION],  
    service: Service.ORGANISATION_SERVICE,
    sample: '/update/1',
}

export const CreateBranchAPI = {
  path: '/branches/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}branches/create`,
    `${Service.ORGANISATION_API_PREFIX}v1/branches/create`,
  ],
  method: RequestMethod.POST,
  argument: '',
  permissions: [PermissionEnum.CREATE_BRANCH],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/create',
};

export const UpdateBranchAPI = {
  path: '/branches/update/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}branches/update/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/branches/update/:id`,
  ],
  method: RequestMethod.PUT,
  argument: 'id',
  permissions: [PermissionEnum.UPDATE_BRANCH],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/update/<id>',
};

export const GetBranchByIdAPI = {
  path: '/branches/get/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}branches/get/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/branches/get/:id`,
  ],
  method: RequestMethod.GET,
  argument: 'id',
  permissions: [PermissionEnum.GET_BRANCH_BY_ID],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/get/<id>',
};

export const GetBranchListByOrgIdAPI = {
  path: '/branches',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}branches`,
    `${Service.ORGANISATION_API_PREFIX}v1/branches`,
  ],
  method: RequestMethod.GET,
  argument: '',
  permissions: [PermissionEnum.GET_BRANCH_LIST_BY_ORG_ID],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches',
};

export const GetOrganisationStaffAPI = {
  path: '/staff',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}staff`,
    `${Service.ORGANISATION_API_PREFIX}v1/staff`,
  ],
  method: RequestMethod.GET,
  argument: '',
  permissions: [PermissionEnum.GET_ORG_STAFF_LIST],
  service: Service.ORGANISATION_SERVICE,
  sample: '/staff',
};

export const GetOrganisationStaffPageAPI = {
  path: '/staff/page',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}staff/page`,
    `${Service.ORGANISATION_API_PREFIX}v1/staff/page`,
  ],
  method: RequestMethod.GET,
  argument: '',
  permissions: [PermissionEnum.GET_ORG_STAFF_LIST],
  service: Service.ORGANISATION_SERVICE,
  sample: '/staff/page',
};

export const UpdateOrganisationStaffAPI = {
  path: '/staff/update',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}staff/update`,
    `${Service.ORGANISATION_API_PREFIX}v1/staff/update`,
  ],
  method: RequestMethod.PUT,
  argument: '',
  permissions: [PermissionEnum.UPDATE_ORG_STAFF],
  service: Service.ORGANISATION_SERVICE,
  sample: '/staff/update',
};

export const AddOrganisationStaffAPI = {
  path: '/staff/add',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}staff/add`,
    `${Service.ORGANISATION_API_PREFIX}v1/staff/add`,
  ],
  method: RequestMethod.POST,
  argument: '',
  permissions: [PermissionEnum.ADD_ORG_STAFF],
  service: Service.ORGANISATION_SERVICE,
  sample: '/staff/add',
};

export const CreateClassAPI = {
  path: '/classes/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}classes/create`,
    `${Service.ORGANISATION_API_PREFIX}v1/classes/create`,
  ],
  method: RequestMethod.POST,
  argument: '',
  permissions: [PermissionEnum.CREATE_CLASS],
  service: Service.ORGANISATION_SERVICE,
  sample: '/classes/create',
};

export const CreateBranchClassAPI = {
  path: '/branches/:branchId/classes/create',
  endpoint: [`${Service.ORGANISATION_API_PREFIX}branches/:branchId/classes/create`],
  method: RequestMethod.POST,
  argument: ['branchId'],
  permissions: [PermissionEnum.CREATE_CLASS],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/classes/create',
};

export const UpdateBranchClassAPI = {
  path: '/branches/:branchId/classes/update/:id',
  endpoint: [`${Service.ORGANISATION_API_PREFIX}branches/:branchId/classes/update/:id`],
  method: RequestMethod.PUT,
  argument: ['branchId', 'id'],
  permissions: [PermissionEnum.UPDATE_CLASS],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/classes/update/<id>',
};

export const UpdateClassAPI = {
  path: '/classes/update/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}classes/update/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/classes/update/:id`,
  ],
  method: RequestMethod.PUT,
  argument: 'id',
  permissions: [PermissionEnum.UPDATE_CLASS],
  service: Service.ORGANISATION_SERVICE,
  sample: '/classes/update/<id>',
};

export const GetClassListByOrgIdAPI = {
  path: '/classes',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}classes`,
    `${Service.ORGANISATION_API_PREFIX}v1/classes`,
  ],
  method: RequestMethod.GET,
  argument: '',
  permissions: [PermissionEnum.GET_CLASS_LIST_BY_ORG_ID],
  service: Service.ORGANISATION_SERVICE,
  sample: '/classes',
};

export const GetClassListByBranchAPI = {
  path: '/branches/:branchId/classes',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}branches/:branchId/classes`,
    `${Service.ORGANISATION_API_PREFIX}v1/branches/:branchId/classes`,
  ],
  method: RequestMethod.GET,
  argument: ['branchId'],
  permissions: [PermissionEnum.GET_CLASS_LIST_BY_BRANCH],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/classes',
};

export const CreateClassSectionAPI = {
  path: '/branches/:branchId/class-sections/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}branches/:branchId/class-sections/create`,
    `${Service.ORGANISATION_API_PREFIX}v1/branches/:branchId/class-sections/create`,
  ],
  method: RequestMethod.POST,
  argument: ['branchId'],
  permissions: [PermissionEnum.CREATE_CLASS_SECTION],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/class-sections/create',
};

export const UpdateClassSectionAPI = {
  path: '/branches/:branchId/class-sections/update/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}branches/:branchId/class-sections/update/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/branches/:branchId/class-sections/update/:id`,
  ],
  method: RequestMethod.PUT,
  argument: ['branchId', 'id'],
  permissions: [PermissionEnum.UPDATE_CLASS_SECTION],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/class-sections/update/<id>',
};

export const GetClassSectionListAPI = {
  path: '/branches/:branchId/class-sections',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}branches/:branchId/class-sections`,
    `${Service.ORGANISATION_API_PREFIX}v1/branches/:branchId/class-sections`,
  ],
  method: RequestMethod.GET,
  argument: ['branchId'],
  permissions: [PermissionEnum.GET_CLASS_SECTION_LIST],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/class-sections',
};

export const CreateClassBatchAPI = {
  path: '/branches/:branchId/:academicSessionId/class-batches/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}branches/:branchId/:academicSessionId/class-batches/create`,
    `${Service.ORGANISATION_API_PREFIX}v1/branches/:branchId/:academicSessionId/class-batches/create`,
  ],
  method: RequestMethod.POST,
  argument: ['branchId', 'academicSessionId'],
  permissions: [PermissionEnum.CREATE_CLASS_BATCH],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/<academicSessionId>/class-batches/create',
};

export const UpdateClassBatchAPI = {
  path: '/branches/:branchId/:academicSessionId/class-batches/update/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}branches/:branchId/:academicSessionId/class-batches/update/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/branches/:branchId/:academicSessionId/class-batches/update/:id`,
  ],
  method: RequestMethod.PUT,
  argument: ['branchId', 'academicSessionId', 'id'],
  permissions: [PermissionEnum.UPDATE_CLASS_BATCH],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/<academicSessionId>/class-batches/update/<id>',
};

export const GetClassBatchListAPI = {
  path: '/branches/:branchId/:academicSessionId/class-batches',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}branches/:branchId/:academicSessionId/class-batches`,
    `${Service.ORGANISATION_API_PREFIX}v1/branches/:branchId/:academicSessionId/class-batches`,
  ],
  method: RequestMethod.GET,
  argument: ['branchId', 'academicSessionId'],
  permissions: [PermissionEnum.GET_CLASS_BATCH_LIST],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/<academicSessionId>/class-batches',
};

export const CreateOrgAcademicSessionAPI = {
  path: '/academic-sessions/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}academic-sessions/create`,
    `${Service.ORGANISATION_API_PREFIX}v1/academic-sessions/create`,
  ],
  method: RequestMethod.POST,
  argument: '',
  permissions: [PermissionEnum.CREATE_ORG_ACADEMIC_SESSION],
  service: Service.ORGANISATION_SERVICE,
  sample: '/academic-sessions/create',
};

export const UpdateOrgAcademicSessionAPI = {
  path: '/academic-sessions/update/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}academic-sessions/update/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/academic-sessions/update/:id`,
  ],
  method: RequestMethod.PUT,
  argument: ['id'],
  permissions: [PermissionEnum.UPDATE_ORG_ACADEMIC_SESSION],
  service: Service.ORGANISATION_SERVICE,
  sample: '/academic-sessions/update/<id>',
};

export const GetOrgAcademicSessionListAPI = {
  path: '/academic-sessions',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}academic-sessions`,
    `${Service.ORGANISATION_API_PREFIX}v1/academic-sessions`,
  ],
  method: RequestMethod.GET,
  argument: '',
  permissions: [PermissionEnum.GET_ORG_ACADEMIC_SESSION_LIST],
  service: Service.ORGANISATION_SERVICE,
  sample: '/academic-sessions',
};

export const GetOrgAcademicSessionByIdAPI = {
  path: '/academic-sessions/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}academic-sessions/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/academic-sessions/:id`,
  ],
  method: RequestMethod.GET,
  argument: ['id'],
  permissions: [PermissionEnum.GET_ORG_ACADEMIC_SESSION_BY_ID],
  service: Service.ORGANISATION_SERVICE,
  sample: '/academic-sessions/<id>',
};

export const AssignBranchSubjectAPI = {
  path: '/branches/:branchId/subjects',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}branches/:branchId/subjects`,
    `${Service.ORGANISATION_API_PREFIX}v1/branches/:branchId/subjects`,
  ],
  method: RequestMethod.POST,
  argument: ['branchId'],
  permissions: [PermissionEnum.ASSIGN_BRANCH_SUBJECT],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/subjects',
};

export const CreateSubjectAPI = {
  path: '/subjects/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}subjects/create`,
    `${Service.ORGANISATION_API_PREFIX}v1/subjects/create`,
  ],
  method: RequestMethod.POST,
  argument: '',
  permissions: [PermissionEnum.CREATE_SUBJECT],
  service: Service.ORGANISATION_SERVICE,
  sample: '/subjects/create',
};

export const UpdateSubjectAPI = {
  path: '/subjects/update/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}subjects/update/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/subjects/update/:id`,
  ],
  method: RequestMethod.PUT,
  argument: ['id'],
  permissions: [PermissionEnum.UPDATE_SUBJECT],
  service: Service.ORGANISATION_SERVICE,
  sample: '/subjects/update/<id>',
};

export const GetSubjectListByOrgIdAPI = {
  path: '/subjects',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}subjects`,
    `${Service.ORGANISATION_API_PREFIX}v1/subjects`,
  ],
  method: RequestMethod.GET,
  argument: '',
  permissions: [PermissionEnum.GET_SUBJECT_LIST_BY_ORG_ID],
  service: Service.ORGANISATION_SERVICE,
  sample: '/subjects',
};

export const GetSubjectByIdAPI = {
  path: '/subjects/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}subjects/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/subjects/:id`,
  ],
  method: RequestMethod.GET,
  argument: ['id'],
  permissions: [PermissionEnum.GET_SUBJECT_BY_ID],
  service: Service.ORGANISATION_SERVICE,
  sample: '/subjects/<id>',
};

export const CreateClassSubjectMappingAPI = {
  path: '/class-subjects/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}class-subjects/create`,
    `${Service.ORGANISATION_API_PREFIX}v1/class-subjects/create`,
  ],
  method: RequestMethod.POST,
  argument: [],
  permissions: [PermissionEnum.CREATE_CLASS_SUBJECT_MAPPING],
  service: Service.ORGANISATION_SERVICE,
  sample: '/class-subjects/create',
};

export const UpdateClassSubjectMappingAPI = {
  path: '/class-subjects/update/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}class-subjects/update/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/class-subjects/update/:id`,
  ],
  method: RequestMethod.PUT,
  argument: ['id'],
  permissions: [PermissionEnum.UPDATE_CLASS_SUBJECT_MAPPING],
  service: Service.ORGANISATION_SERVICE,
  sample: '/class-subjects/update/<id>',
};

export const ListSectionSubjectsAPI = {
  path: '/branches/:branchId/:academicSessionId/sections/:sectionId/subjects',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}branches/:branchId/:academicSessionId/sections/:sectionId/subjects`,
    `${Service.ORGANISATION_API_PREFIX}v1/branches/:branchId/:academicSessionId/sections/:sectionId/subjects`,
  ],
  method: RequestMethod.GET,
  argument: ['branchId', 'academicSessionId', 'sectionId'],
  permissions: [PermissionEnum.GET_CLASS_SECTION_LIST],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/<academicSessionId>/sections/<sectionId>/subjects',
};

export const CreateSectionSubjectMappingAPI = {
  path: '/branches/:branchId/:academicSessionId/section-subjects/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}branches/:branchId/:academicSessionId/section-subjects/create`,
    `${Service.ORGANISATION_API_PREFIX}v1/branches/:branchId/:academicSessionId/section-subjects/create`,
  ],
  method: RequestMethod.POST,
  argument: ['branchId', 'academicSessionId'],
  permissions: [PermissionEnum.CREATE_SECTION_SUBJECT_MAPPING],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/<academicSessionId>/section-subjects/create',
};

export const UpdateSectionSubjectMappingAPI = {
  path: '/branches/:branchId/:academicSessionId/section-subjects/update/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}branches/:branchId/:academicSessionId/section-subjects/update/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/branches/:branchId/:academicSessionId/section-subjects/update/:id`,
  ],
  method: RequestMethod.PUT,
  argument: ['branchId', 'academicSessionId', 'id'],
  permissions: [PermissionEnum.UPDATE_SECTION_SUBJECT_MAPPING],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/<academicSessionId>/section-subjects/update/<id>',
};

export const ListBatchSubjectsAPI = {
  path: '/branches/:branchId/:academicSessionId/batches/:batchId/subjects',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}branches/:branchId/:academicSessionId/batches/:batchId/subjects`,
    `${Service.ORGANISATION_API_PREFIX}v1/branches/:branchId/:academicSessionId/batches/:batchId/subjects`,
  ],
  method: RequestMethod.GET,
  argument: ['branchId', 'academicSessionId', 'batchId'],
  permissions: [PermissionEnum.GET_CLASS_BATCH_LIST],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/<academicSessionId>/batches/<batchId>/subjects',
};

export const CreateBatchSubjectMappingAPI = {
  path: '/branches/:branchId/:academicSessionId/batch-subjects/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}branches/:branchId/:academicSessionId/batch-subjects/create`,
    `${Service.ORGANISATION_API_PREFIX}v1/branches/:branchId/:academicSessionId/batch-subjects/create`,
  ],
  method: RequestMethod.POST,
  argument: ['branchId', 'academicSessionId'],
  permissions: [PermissionEnum.CREATE_BATCH_SUBJECT_MAPPING],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/<academicSessionId>/batch-subjects/create',
};

export const UpdateBatchSubjectMappingAPI = {
  path: '/branches/:branchId/:academicSessionId/batch-subjects/update/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}branches/:branchId/:academicSessionId/batch-subjects/update/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/branches/:branchId/:academicSessionId/batch-subjects/update/:id`,
  ],
  method: RequestMethod.PUT,
  argument: ['branchId', 'academicSessionId', 'id'],
  permissions: [PermissionEnum.UPDATE_BATCH_SUBJECT_MAPPING],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/<academicSessionId>/batch-subjects/update/<id>',
};

export const AddStudentToOrgAPI = {
  path: '/students/add',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}students/add`,
    `${Service.ORGANISATION_API_PREFIX}v1/students/add`,
  ],
  method: RequestMethod.POST,
  argument: '',
  permissions: [PermissionEnum.ADD_STUDENT_TO_ORG],
  service: Service.ORGANISATION_SERVICE,
  sample: '/students/add',
};



const branchStudentListPath = '/branches/:branchId/students';
export const GetBranchStudentListAPI = {
  path: branchStudentListPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${branchStudentListPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${branchStudentListPath}`,
  ],
  method: RequestMethod.GET,
  argument: ['branchId'],
  permissions: [PermissionEnum.VIEW_STUDENT_LIST],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/students',
};

const addExistingToBatchPath = '/branches/:branchId/batches/:batchId/students/add-existing';
export const AddExistingStudentToBatchAPI = {
  path: addExistingToBatchPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${addExistingToBatchPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${addExistingToBatchPath}`,
  ],
  method: RequestMethod.POST,
  argument: ['branchId', 'batchId'],
  permissions: [PermissionEnum.ADD_STUDENT_TO_ORG],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/batches/<batchId>/students/add-existing',
};

const updateBranchStudentPath = '/branches/:branchId/students/:studentId';
export const UpdateBranchStudentAPI = {
  path: updateBranchStudentPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${updateBranchStudentPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${updateBranchStudentPath}`,
  ],
  method: RequestMethod.PUT,
  argument: ['branchId', 'studentId'],
  permissions: [PermissionEnum.UPDATE_ORG_STUDENT],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/students/<studentId>',
};

const listPath = '/branches/:branchId/:groupType/:groupId/students';
export const GetStudentListAPI = {
  path: listPath,
  endpoint: [`${Service.ORGANISATION_API_PREFIX}${listPath.slice(1)}`, `${Service.ORGANISATION_API_PREFIX}v1${listPath}`],
  method: RequestMethod.GET,
  argument: ['branchId', 'groupType', 'groupId'],
  permissions: [PermissionEnum.VIEW_STUDENT_LIST],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/sections/<groupId>/students',
};

const attendancePath = `${listPath}/:studentId/attendance`;
export const SetStudentAttendanceAPI = {
  path: attendancePath,
  endpoint: [`${Service.ORGANISATION_API_PREFIX}${attendancePath.slice(1)}`, `${Service.ORGANISATION_API_PREFIX}v1${attendancePath}`],
  method: RequestMethod.PUT,
  argument: ['branchId', 'groupType', 'groupId', 'studentId'],
  permissions: [PermissionEnum.MARK_STUDENT_ATTENDANCE],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/sections/<groupId>/students/<studentId>/attendance',
};

export const GetStudentAttendanceAPI = {
  ...SetStudentAttendanceAPI,
  method: RequestMethod.GET,
  permissions: [PermissionEnum.VIEW_STUDENT_LIST],
};

export const MyTeachingClassesAPI = {
  path: '/branches/:branchId/my-classes',
  method: RequestMethod.GET,
  endpoint: ['/organisations/branches/:branchId/my-classes'],
  permissions: [PermissionEnum.VIEW_MY_CLASSES],
};

const classSyllabusPath = '/branches/:branchId/classes/:classId/syllabus';
export const GetClassSyllabusAPI = {
  path: classSyllabusPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${classSyllabusPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${classSyllabusPath}`,
  ],
  method: RequestMethod.GET,
  argument: ['branchId', 'classId'],
  permissions: [PermissionEnum.VIEW_SYLLABUS],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/classes/<classId>/syllabus',
};

export const SetClassSyllabusAPI = {
  ...GetClassSyllabusAPI,
  method: RequestMethod.PUT,
  permissions: [PermissionEnum.SET_SYLLABUS],
};

const teacherSyllabusPath = '/branches/:branchId/classes/:classId/:groupType/:groupId/syllabus';
export const GetTeacherSyllabusAPI = {
  path: teacherSyllabusPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${teacherSyllabusPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${teacherSyllabusPath}`,
  ],
  method: RequestMethod.GET,
  argument: ['branchId', 'classId', 'groupType', 'groupId'],
  permissions: [PermissionEnum.VIEW_SYLLABUS],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/classes/<classId>/sections/<groupId>/syllabus',
};

const startSyllabusTopicPath = `${teacherSyllabusPath}/topics/:topicId/start`;
export const StartSyllabusTopicAPI = {
  path: startSyllabusTopicPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${startSyllabusTopicPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${startSyllabusTopicPath}`,
  ],
  method: RequestMethod.POST,
  argument: ['branchId', 'classId', 'groupType', 'groupId', 'topicId'],
  permissions: [PermissionEnum.UPDATE_SYLLABUS_PROGRESS],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/classes/<classId>/sections/<groupId>/syllabus/topics/<topicId>/start',
};

const completeSyllabusTopicPath = `${teacherSyllabusPath}/topics/:topicId/complete`;
export const CompleteSyllabusTopicAPI = {
  path: completeSyllabusTopicPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${completeSyllabusTopicPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${completeSyllabusTopicPath}`,
  ],
  method: RequestMethod.POST,
  argument: ['branchId', 'classId', 'groupType', 'groupId', 'topicId'],
  permissions: [PermissionEnum.UPDATE_SYLLABUS_PROGRESS],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/classes/<classId>/sections/<groupId>/syllabus/topics/<topicId>/complete',
};

const studyMaterialsPath = '/branches/:branchId/classes/:classId/study-materials';
export const GetStudyMaterialsAPI = {
  path: studyMaterialsPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${studyMaterialsPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${studyMaterialsPath}`,
  ],
  method: RequestMethod.GET,
  argument: ['branchId', 'classId'],
  permissions: [PermissionEnum.VIEW_STUDY_MATERIAL],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/classes/<classId>/study-materials',
};

export const CreateStudyMaterialAPI = {
  path: studyMaterialsPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${studyMaterialsPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${studyMaterialsPath}`,
  ],
  method: RequestMethod.POST,
  argument: ['branchId', 'classId'],
  permissions: [PermissionEnum.CREATE_STUDY_MATERIAL],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/classes/<classId>/study-materials',
};

const updateStudyMaterialPath = `${studyMaterialsPath}/:materialId`;
export const UpdateStudyMaterialAPI = {
  path: updateStudyMaterialPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${updateStudyMaterialPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${updateStudyMaterialPath}`,
  ],
  method: RequestMethod.PUT,
  argument: ['branchId', 'classId', 'materialId'],
  permissions: [PermissionEnum.UPDATE_STUDY_MATERIAL],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/classes/<classId>/study-materials/<materialId>',
};

const viewStudyMaterialPath = `${updateStudyMaterialPath}/content`;
export const ViewStudyMaterialAPI = {
  path: viewStudyMaterialPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${viewStudyMaterialPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${viewStudyMaterialPath}`,
  ],
  method: RequestMethod.GET,
  argument: ['branchId', 'classId', 'materialId'],
  permissions: [PermissionEnum.VIEW_STUDY_MATERIAL],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/classes/<classId>/study-materials/<materialId>/content',
};

const studyMaterialAiDocumentsPath = `${studyMaterialsPath}/ai-documents`;
export const GetStudyMaterialAiDocumentsAPI = {
  path: studyMaterialAiDocumentsPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${studyMaterialAiDocumentsPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${studyMaterialAiDocumentsPath}`,
  ],
  method: RequestMethod.GET,
  argument: ['branchId', 'classId'],
  permissions: [PermissionEnum.VIEW_STUDY_MATERIAL],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/classes/<classId>/study-materials/ai-documents',
};

const processStudyMaterialAiPath = `${updateStudyMaterialPath}/process-ai`;
export const ProcessStudyMaterialAiAPI = {
  path: processStudyMaterialAiPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${processStudyMaterialAiPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${processStudyMaterialAiPath}`,
  ],
  method: RequestMethod.POST,
  argument: ['branchId', 'classId', 'materialId'],
  permissions: [PermissionEnum.VIEW_STUDY_MATERIAL, PermissionEnum.AI_MANAGE],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/classes/<classId>/study-materials/<materialId>/process-ai',
};

const studentDashboardPath = '/branches/:branchId/student-dashboard';
export const StudentDashboardAPI = {
  path: studentDashboardPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${studentDashboardPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${studentDashboardPath}`,
  ],
  method: RequestMethod.GET,
  argument: ['branchId'],
  permissions: [PermissionEnum.VIEW_STUDENT_DASHBOARD],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/student-dashboard',
};

const studentClassesPath = '/branches/:branchId/student-classes';
export const StudentClassesAPI = {
  path: studentClassesPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${studentClassesPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${studentClassesPath}`,
  ],
  method: RequestMethod.GET,
  argument: ['branchId'],
  permissions: [PermissionEnum.VIEW_STUDENT_DASHBOARD],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/student-classes',
};

const studentSubjectSyllabusPath = `${studentClassesPath}/:groupType/:groupId/syllabus`;
export const StudentSubjectSyllabusAPI = {
  path: studentSubjectSyllabusPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${studentSubjectSyllabusPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${studentSubjectSyllabusPath}`,
  ],
  method: RequestMethod.GET,
  argument: ['branchId', 'groupType', 'groupId'],
  permissions: [PermissionEnum.VIEW_STUDENT_DASHBOARD],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/student-classes/sections/<groupId>/syllabus',
};

const studentSubjectAttendancePath = `${studentClassesPath}/:groupType/:groupId/attendance`;
export const StudentSubjectAttendanceAPI = {
  path: studentSubjectAttendancePath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${studentSubjectAttendancePath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${studentSubjectAttendancePath}`,
  ],
  method: RequestMethod.GET,
  argument: ['branchId', 'groupType', 'groupId'],
  permissions: [PermissionEnum.VIEW_STUDENT_DASHBOARD],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/student-classes/sections/<groupId>/attendance',
};

const studentSubjectStudyMaterialsPath = `${studentClassesPath}/:groupType/:groupId/study-materials`;
export const StudentSubjectStudyMaterialsAPI = {
  path: studentSubjectStudyMaterialsPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${studentSubjectStudyMaterialsPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${studentSubjectStudyMaterialsPath}`,
  ],
  method: RequestMethod.GET,
  argument: ['branchId', 'groupType', 'groupId'],
  permissions: [PermissionEnum.VIEW_STUDENT_DASHBOARD],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/student-classes/sections/<groupId>/study-materials',
};

const studentStudyMaterialContentPath = `${studentSubjectStudyMaterialsPath}/:materialId/content`;
export const StudentStudyMaterialContentAPI = {
  path: studentStudyMaterialContentPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${studentStudyMaterialContentPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${studentStudyMaterialContentPath}`,
  ],
  method: RequestMethod.GET,
  argument: ['branchId', 'groupType', 'groupId', 'materialId'],
  permissions: [PermissionEnum.VIEW_STUDENT_DASHBOARD],
  service: Service.ORGANISATION_SERVICE,
  sample: '/branches/<branchId>/student-classes/sections/<groupId>/study-materials/<materialId>/content',
};

export const CreateOrgPageAPI = {
  path: '/org-page/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}org-page/create`,
    `${Service.ORGANISATION_API_PREFIX}v1/org-page/create`,
  ],
  method: RequestMethod.POST,
  argument: '',
  permissions: [PermissionEnum.CREATE_ORG_PAGE],
  service: Service.ORGANISATION_SERVICE,
  sample: '/org-page/create',
};

export const GetOrgPageAPI = {
  path: '/org-page',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}org-page`,
    `${Service.ORGANISATION_API_PREFIX}v1/org-page`,
  ],
  method: RequestMethod.GET,
  argument: '',
  permissions: [PermissionEnum.GET_ORG_PAGE],
  service: Service.ORGANISATION_SERVICE,
  sample: '/org-page',
};

export const GetOrgPageByStubAPI = {
  path: '/org-page/stub/:stub',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}org-page/stub/:stub`,
    `${Service.ORGANISATION_API_PREFIX}v1/org-page/stub/:stub`,
  ],
  method: RequestMethod.GET,
  argument: 'stub',
  permissions: [PermissionEnum.GET_ORG_PAGE],
  service: Service.ORGANISATION_SERVICE,
  sample: '/org-page/stub/cedar_grove_school',
};

export const CheckOrgPageStubAPI = {
  path: '/org-page/check-stub',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}org-page/check-stub`,
    `${Service.ORGANISATION_API_PREFIX}v1/org-page/check-stub`,
  ],
  method: RequestMethod.GET,
  argument: '',
  permissions: [PermissionEnum.CREATE_ORG_PAGE],
  service: Service.ORGANISATION_SERVICE,
  sample: '/org-page/check-stub?stub=cedar_grove_school',
};

export const UpdateOrgPageAPI = {
  path: '/org-page/update',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}org-page/update`,
    `${Service.ORGANISATION_API_PREFIX}v1/org-page/update`,
  ],
  method: RequestMethod.PUT,
  argument: '',
  permissions: [PermissionEnum.UPDATE_ORG_PAGE],
  service: Service.ORGANISATION_SERVICE,
  sample: '/org-page/update',
};
