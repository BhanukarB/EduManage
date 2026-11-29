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
  path: '/:orgId/branches/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/branches/create`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/branches/create`,
  ],
  method: RequestMethod.POST,
  argument: 'orgId',
  permissions: [PermissionEnum.CREATE_BRANCH],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/branches/create',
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
  path: '/:orgId/branches',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/branches`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/branches`,
  ],
  method: RequestMethod.GET,
  argument: 'orgId',
  permissions: [PermissionEnum.GET_BRANCH_LIST_BY_ORG_ID],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/branches',
};

export const GetOrganisationStaffAPI = {
  path: '/:orgId/staff',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/staff`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/staff`,
  ],
  method: RequestMethod.GET,
  argument: 'orgId',
  permissions: [PermissionEnum.GET_ORG_STAFF_LIST],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/staff',
};

export const GetOrganisationStaffPageAPI = {
  path: '/:orgId/staff/page',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/staff/page`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/staff/page`,
  ],
  method: RequestMethod.GET,
  argument: 'orgId',
  permissions: [PermissionEnum.GET_ORG_STAFF_LIST],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/staff/page',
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
  path: '/:orgId/classes/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/classes/create`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/classes/create`,
  ],
  method: RequestMethod.POST,
  argument: 'orgId',
  permissions: [PermissionEnum.CREATE_CLASS],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/classes/create',
};

export const CreateBranchClassAPI = {
  path: '/:orgId/:branchId/classes/create',
  endpoint: [`${Service.ORGANISATION_API_PREFIX}:orgId/:branchId/classes/create`],
  method: RequestMethod.POST,
  argument: ['orgId', 'branchId'],
  permissions: [PermissionEnum.CREATE_CLASS],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/<branchId>/classes/create',
};

export const UpdateBranchClassAPI = {
  path: '/:orgId/:branchId/classes/update/:id',
  endpoint: [`${Service.ORGANISATION_API_PREFIX}:orgId/:branchId/classes/update/:id`],
  method: RequestMethod.PUT,
  argument: ['orgId', 'branchId', 'id'],
  permissions: [PermissionEnum.UPDATE_CLASS],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/<branchId>/classes/update/<id>',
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
  path: '/:orgId/classes',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/classes`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/classes`,
  ],
  method: RequestMethod.GET,
  argument: 'orgId',
  permissions: [PermissionEnum.GET_CLASS_LIST_BY_ORG_ID],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/classes',
};

export const GetClassListByBranchAPI = {
  path: '/:orgId/:branchId/classes',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/:branchId/classes`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/:branchId/classes`,
  ],
  method: RequestMethod.GET,
  argument: ['orgId', 'branchId'],
  permissions: [PermissionEnum.GET_CLASS_LIST_BY_BRANCH],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/<branchId>/classes',
};

export const CreateClassSectionAPI = {
  path: '/:orgId/:branchId/class-sections/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/:branchId/class-sections/create`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/:branchId/class-sections/create`,
  ],
  method: RequestMethod.POST,
  argument: ['orgId', 'branchId'],
  permissions: [PermissionEnum.CREATE_CLASS_SECTION],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/<branchId>/class-sections/create',
};

export const UpdateClassSectionAPI = {
  path: '/:orgId/:branchId/class-sections/update/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/:branchId/class-sections/update/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/:branchId/class-sections/update/:id`,
  ],
  method: RequestMethod.PUT,
  argument: ['orgId', 'branchId', 'id'],
  permissions: [PermissionEnum.UPDATE_CLASS_SECTION],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/<branchId>/class-sections/update/<id>',
};

export const GetClassSectionListAPI = {
  path: '/:orgId/:branchId/class-sections',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/:branchId/class-sections`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/:branchId/class-sections`,
  ],
  method: RequestMethod.GET,
  argument: ['orgId', 'branchId'],
  permissions: [PermissionEnum.GET_CLASS_SECTION_LIST],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/<branchId>/class-sections',
};

export const CreateClassBatchAPI = {
  path: '/:orgId/:branchId/:academicSessionId/class-batches/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/:branchId/:academicSessionId/class-batches/create`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/:branchId/:academicSessionId/class-batches/create`,
  ],
  method: RequestMethod.POST,
  argument: ['orgId', 'branchId', 'academicSessionId'],
  permissions: [PermissionEnum.CREATE_CLASS_BATCH],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/<branchId>/<academicSessionId>/class-batches/create',
};

export const UpdateClassBatchAPI = {
  path: '/:orgId/:branchId/:academicSessionId/class-batches/update/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/:branchId/:academicSessionId/class-batches/update/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/:branchId/:academicSessionId/class-batches/update/:id`,
  ],
  method: RequestMethod.PUT,
  argument: ['orgId', 'branchId', 'academicSessionId', 'id'],
  permissions: [PermissionEnum.UPDATE_CLASS_BATCH],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/<branchId>/<academicSessionId>/class-batches/update/<id>',
};

export const GetClassBatchListAPI = {
  path: '/:orgId/:branchId/:academicSessionId/class-batches',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/:branchId/:academicSessionId/class-batches`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/:branchId/:academicSessionId/class-batches`,
  ],
  method: RequestMethod.GET,
  argument: ['orgId', 'branchId', 'academicSessionId'],
  permissions: [PermissionEnum.GET_CLASS_BATCH_LIST],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/<branchId>/<academicSessionId>/class-batches',
};

export const CreateOrgAcademicSessionAPI = {
  path: '/:orgId/academic-sessions/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/academic-sessions/create`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/academic-sessions/create`,
  ],
  method: RequestMethod.POST,
  argument: 'orgId',
  permissions: [PermissionEnum.CREATE_ORG_ACADEMIC_SESSION],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/academic-sessions/create',
};

export const UpdateOrgAcademicSessionAPI = {
  path: '/:orgId/academic-sessions/update/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/academic-sessions/update/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/academic-sessions/update/:id`,
  ],
  method: RequestMethod.PUT,
  argument: ['orgId', 'id'],
  permissions: [PermissionEnum.UPDATE_ORG_ACADEMIC_SESSION],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/academic-sessions/update/<id>',
};

export const GetOrgAcademicSessionListAPI = {
  path: '/:orgId/academic-sessions',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/academic-sessions`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/academic-sessions`,
  ],
  method: RequestMethod.GET,
  argument: 'orgId',
  permissions: [PermissionEnum.GET_ORG_ACADEMIC_SESSION_LIST],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/academic-sessions',
};

export const GetOrgAcademicSessionByIdAPI = {
  path: '/:orgId/academic-sessions/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/academic-sessions/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/academic-sessions/:id`,
  ],
  method: RequestMethod.GET,
  argument: ['orgId', 'id'],
  permissions: [PermissionEnum.GET_ORG_ACADEMIC_SESSION_BY_ID],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/academic-sessions/<id>',
};

export const AssignBranchSubjectAPI = {
  path: '/:orgId/branches/:branchId/subjects',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/branches/:branchId/subjects`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/branches/:branchId/subjects`,
  ],
  method: RequestMethod.POST,
  argument: ['orgId', 'branchId'],
  permissions: [PermissionEnum.ASSIGN_BRANCH_SUBJECT],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/branches/<branchId>/subjects',
};

export const CreateSubjectAPI = {
  path: '/:orgId/subjects/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/subjects/create`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/subjects/create`,
  ],
  method: RequestMethod.POST,
  argument: 'orgId',
  permissions: [PermissionEnum.CREATE_SUBJECT],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/subjects/create',
};

export const UpdateSubjectAPI = {
  path: '/:orgId/subjects/update/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/subjects/update/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/subjects/update/:id`,
  ],
  method: RequestMethod.PUT,
  argument: ['orgId', 'id'],
  permissions: [PermissionEnum.UPDATE_SUBJECT],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/subjects/update/<id>',
};

export const GetSubjectListByOrgIdAPI = {
  path: '/:orgId/subjects',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/subjects`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/subjects`,
  ],
  method: RequestMethod.GET,
  argument: 'orgId',
  permissions: [PermissionEnum.GET_SUBJECT_LIST_BY_ORG_ID],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/subjects',
};

export const GetSubjectByIdAPI = {
  path: '/:orgId/subjects/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/subjects/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/subjects/:id`,
  ],
  method: RequestMethod.GET,
  argument: ['orgId', 'id'],
  permissions: [PermissionEnum.GET_SUBJECT_BY_ID],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/subjects/<id>',
};

export const CreateClassSubjectMappingAPI = {
  path: '/:orgId/class-subjects/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/class-subjects/create`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/class-subjects/create`,
  ],
  method: RequestMethod.POST,
  argument: ['orgId'],
  permissions: [PermissionEnum.CREATE_CLASS_SUBJECT_MAPPING],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/class-subjects/create',
};

export const UpdateClassSubjectMappingAPI = {
  path: '/:orgId/class-subjects/update/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/class-subjects/update/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/class-subjects/update/:id`,
  ],
  method: RequestMethod.PUT,
  argument: ['orgId', 'id'],
  permissions: [PermissionEnum.UPDATE_CLASS_SUBJECT_MAPPING],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/class-subjects/update/<id>',
};

export const ListSectionSubjectsAPI = {
  path: '/:orgId/:branchId/:academicSessionId/sections/:sectionId/subjects',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/:branchId/:academicSessionId/sections/:sectionId/subjects`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/:branchId/:academicSessionId/sections/:sectionId/subjects`,
  ],
  method: RequestMethod.GET,
  argument: ['orgId', 'branchId', 'academicSessionId', 'sectionId'],
  permissions: [PermissionEnum.GET_CLASS_SECTION_LIST],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/<branchId>/<academicSessionId>/sections/<sectionId>/subjects',
};

export const CreateSectionSubjectMappingAPI = {
  path: '/:orgId/:branchId/:academicSessionId/section-subjects/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/:branchId/:academicSessionId/section-subjects/create`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/:branchId/:academicSessionId/section-subjects/create`,
  ],
  method: RequestMethod.POST,
  argument: ['orgId', 'branchId', 'academicSessionId'],
  permissions: [PermissionEnum.CREATE_SECTION_SUBJECT_MAPPING],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/<branchId>/<academicSessionId>/section-subjects/create',
};

export const UpdateSectionSubjectMappingAPI = {
  path: '/:orgId/:branchId/:academicSessionId/section-subjects/update/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/:branchId/:academicSessionId/section-subjects/update/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/:branchId/:academicSessionId/section-subjects/update/:id`,
  ],
  method: RequestMethod.PUT,
  argument: ['orgId', 'branchId', 'academicSessionId', 'id'],
  permissions: [PermissionEnum.UPDATE_SECTION_SUBJECT_MAPPING],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/<branchId>/<academicSessionId>/section-subjects/update/<id>',
};

export const ListBatchSubjectsAPI = {
  path: '/:orgId/:branchId/:academicSessionId/batches/:batchId/subjects',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/:branchId/:academicSessionId/batches/:batchId/subjects`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/:branchId/:academicSessionId/batches/:batchId/subjects`,
  ],
  method: RequestMethod.GET,
  argument: ['orgId', 'branchId', 'academicSessionId', 'batchId'],
  permissions: [PermissionEnum.GET_CLASS_BATCH_LIST],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/<branchId>/<academicSessionId>/batches/<batchId>/subjects',
};

export const CreateBatchSubjectMappingAPI = {
  path: '/:orgId/:branchId/:academicSessionId/batch-subjects/create',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/:branchId/:academicSessionId/batch-subjects/create`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/:branchId/:academicSessionId/batch-subjects/create`,
  ],
  method: RequestMethod.POST,
  argument: ['orgId', 'branchId', 'academicSessionId'],
  permissions: [PermissionEnum.CREATE_BATCH_SUBJECT_MAPPING],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/<branchId>/<academicSessionId>/batch-subjects/create',
};

export const UpdateBatchSubjectMappingAPI = {
  path: '/:orgId/:branchId/:academicSessionId/batch-subjects/update/:id',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/:branchId/:academicSessionId/batch-subjects/update/:id`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/:branchId/:academicSessionId/batch-subjects/update/:id`,
  ],
  method: RequestMethod.PUT,
  argument: ['orgId', 'branchId', 'academicSessionId', 'id'],
  permissions: [PermissionEnum.UPDATE_BATCH_SUBJECT_MAPPING],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/<branchId>/<academicSessionId>/batch-subjects/update/<id>',
};

export const AddStudentToOrgAPI = {
  path: '/:orgId/students/add',
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}:orgId/students/add`,
    `${Service.ORGANISATION_API_PREFIX}v1/:orgId/students/add`,
  ],
  method: RequestMethod.POST,
  argument: 'orgId',
  permissions: [PermissionEnum.ADD_STUDENT_TO_ORG],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/students/add',
};



const branchStudentListPath = '/:orgId/branches/:branchId/students';
export const GetBranchStudentListAPI = {
  path: branchStudentListPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${branchStudentListPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${branchStudentListPath}`,
  ],
  method: RequestMethod.GET,
  argument: ['orgId', 'branchId'],
  permissions: [PermissionEnum.VIEW_STUDENT_LIST],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/branches/<branchId>/students',
};

const addExistingToBatchPath = '/:orgId/branches/:branchId/batches/:batchId/students/add-existing';
export const AddExistingStudentToBatchAPI = {
  path: addExistingToBatchPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${addExistingToBatchPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${addExistingToBatchPath}`,
  ],
  method: RequestMethod.POST,
  argument: ['orgId', 'branchId', 'batchId'],
  permissions: [PermissionEnum.ADD_STUDENT_TO_ORG],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/branches/<branchId>/batches/<batchId>/students/add-existing',
};

const updateBranchStudentPath = '/:orgId/branches/:branchId/students/:studentId';
export const UpdateBranchStudentAPI = {
  path: updateBranchStudentPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${updateBranchStudentPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${updateBranchStudentPath}`,
  ],
  method: RequestMethod.PUT,
  argument: ['orgId', 'branchId', 'studentId'],
  permissions: [PermissionEnum.UPDATE_ORG_STUDENT],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/branches/<branchId>/students/<studentId>',
};

const listPath = '/:orgId/branches/:branchId/:groupType/:groupId/students';
export const GetStudentListAPI = {
  path: listPath,
  endpoint: [`${Service.ORGANISATION_API_PREFIX}${listPath.slice(1)}`, `${Service.ORGANISATION_API_PREFIX}v1${listPath}`],
  method: RequestMethod.GET,
  argument: ['orgId', 'branchId', 'groupType', 'groupId'],
  permissions: [PermissionEnum.VIEW_STUDENT_LIST],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/branches/<branchId>/sections/<groupId>/students',
};

const attendancePath = `${listPath}/:studentId/attendance`;
export const SetStudentAttendanceAPI = {
  path: attendancePath,
  endpoint: [`${Service.ORGANISATION_API_PREFIX}${attendancePath.slice(1)}`, `${Service.ORGANISATION_API_PREFIX}v1${attendancePath}`],
  method: RequestMethod.PUT,
  argument: ['orgId', 'branchId', 'groupType', 'groupId', 'studentId'],
  permissions: [PermissionEnum.MARK_STUDENT_ATTENDANCE],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/branches/<branchId>/sections/<groupId>/students/<studentId>/attendance',
};

export const GetStudentAttendanceAPI = {
  ...SetStudentAttendanceAPI,
  method: RequestMethod.GET,
  permissions: [PermissionEnum.VIEW_STUDENT_LIST],
};

export const MyTeachingClassesAPI = {
  path: '/:orgId/branches/:branchId/my-classes',
  method: RequestMethod.GET,
  endpoint: ['/organisations/:orgId/branches/:branchId/my-classes'],
  permissions: [PermissionEnum.VIEW_MY_CLASSES],
};

const classSyllabusPath = '/:orgId/branches/:branchId/classes/:classId/syllabus';
export const GetClassSyllabusAPI = {
  path: classSyllabusPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${classSyllabusPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${classSyllabusPath}`,
  ],
  method: RequestMethod.GET,
  argument: ['orgId', 'branchId', 'classId'],
  permissions: [PermissionEnum.VIEW_SYLLABUS],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/branches/<branchId>/classes/<classId>/syllabus',
};

export const SetClassSyllabusAPI = {
  ...GetClassSyllabusAPI,
  method: RequestMethod.PUT,
  permissions: [PermissionEnum.SET_SYLLABUS],
};

const teacherSyllabusPath = '/:orgId/branches/:branchId/classes/:classId/:groupType/:groupId/syllabus';
export const GetTeacherSyllabusAPI = {
  path: teacherSyllabusPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${teacherSyllabusPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${teacherSyllabusPath}`,
  ],
  method: RequestMethod.GET,
  argument: ['orgId', 'branchId', 'classId', 'groupType', 'groupId'],
  permissions: [PermissionEnum.VIEW_SYLLABUS],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/branches/<branchId>/classes/<classId>/sections/<groupId>/syllabus',
};

const startSyllabusTopicPath = `${teacherSyllabusPath}/topics/:topicId/start`;
export const StartSyllabusTopicAPI = {
  path: startSyllabusTopicPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${startSyllabusTopicPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${startSyllabusTopicPath}`,
  ],
  method: RequestMethod.POST,
  argument: ['orgId', 'branchId', 'classId', 'groupType', 'groupId', 'topicId'],
  permissions: [PermissionEnum.UPDATE_SYLLABUS_PROGRESS],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/branches/<branchId>/classes/<classId>/sections/<groupId>/syllabus/topics/<topicId>/start',
};

const completeSyllabusTopicPath = `${teacherSyllabusPath}/topics/:topicId/complete`;
export const CompleteSyllabusTopicAPI = {
  path: completeSyllabusTopicPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${completeSyllabusTopicPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${completeSyllabusTopicPath}`,
  ],
  method: RequestMethod.POST,
  argument: ['orgId', 'branchId', 'classId', 'groupType', 'groupId', 'topicId'],
  permissions: [PermissionEnum.UPDATE_SYLLABUS_PROGRESS],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/branches/<branchId>/classes/<classId>/sections/<groupId>/syllabus/topics/<topicId>/complete',
};

const studentDashboardPath = '/:orgId/branches/:branchId/student-dashboard';
export const StudentDashboardAPI = {
  path: studentDashboardPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${studentDashboardPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${studentDashboardPath}`,
  ],
  method: RequestMethod.GET,
  argument: ['orgId', 'branchId'],
  permissions: [PermissionEnum.VIEW_STUDENT_DASHBOARD],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/branches/<branchId>/student-dashboard',
};

const studentClassesPath = '/:orgId/branches/:branchId/student-classes';
export const StudentClassesAPI = {
  path: studentClassesPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${studentClassesPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${studentClassesPath}`,
  ],
  method: RequestMethod.GET,
  argument: ['orgId', 'branchId'],
  permissions: [PermissionEnum.VIEW_STUDENT_DASHBOARD],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/branches/<branchId>/student-classes',
};

const studentSubjectSyllabusPath = `${studentClassesPath}/:groupType/:groupId/syllabus`;
export const StudentSubjectSyllabusAPI = {
  path: studentSubjectSyllabusPath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${studentSubjectSyllabusPath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${studentSubjectSyllabusPath}`,
  ],
  method: RequestMethod.GET,
  argument: ['orgId', 'branchId', 'groupType', 'groupId'],
  permissions: [PermissionEnum.VIEW_STUDENT_DASHBOARD],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/branches/<branchId>/student-classes/sections/<groupId>/syllabus',
};

const studentSubjectAttendancePath = `${studentClassesPath}/:groupType/:groupId/attendance`;
export const StudentSubjectAttendanceAPI = {
  path: studentSubjectAttendancePath,
  endpoint: [
    `${Service.ORGANISATION_API_PREFIX}${studentSubjectAttendancePath.slice(1)}`,
    `${Service.ORGANISATION_API_PREFIX}v1${studentSubjectAttendancePath}`,
  ],
  method: RequestMethod.GET,
  argument: ['orgId', 'branchId', 'groupType', 'groupId'],
  permissions: [PermissionEnum.VIEW_STUDENT_DASHBOARD],
  service: Service.ORGANISATION_SERVICE,
  sample: '/<orgId>/branches/<branchId>/student-classes/sections/<groupId>/attendance',
};
