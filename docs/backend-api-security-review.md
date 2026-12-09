# Backend API security and correctness review

Static source review of the current checkout. The inventory uses registered controller routes under the global API prefix. Findings identify implementation behavior. Actual permissions and upstream gateway controls were not tested. A dash means no additional finding recorded in this pass, not assurance that the endpoint is secure.

## Findings

| ID | Finding | Impact and correction | Evidence |
|---|---|---|---|
| F01 | Shared initial passwords | User, staff and student creation store a fixed password. Login accepts its hash without checking onboarding completion. Use individually generated, expiring setup credentials and gate password login until setup completes. | [source](../backend/src/modules/users/users.repository.ts#L24) · [source](../backend/src/modules/organisations/organisations.repository.ts#L621) · [source](../backend/src/modules/auth/auth.repository.ts#L7) |
| F02 | Refresh-token rotation does not uniquely bind the token | The service compares long serialized JWTs directly with bcrypt, whose input limit is 72 bytes. Rotated tokens for the same account can share that prefix. Verification and replacement are also separate writes, allowing concurrent refreshes to succeed. Use a unique session nonce, a full-token digest and atomic compare-and-replace. | [source](../backend/src/modules/auth/auth.service.ts#L37) · [source](../backend/src/modules/auth/auth.service.ts#L77) |
| F03 | Password changes leave refresh sessions active | Self-service and post-verification password changes update the password hash without revoking refresh credentials. The reset-password transaction already clears them. Apply the same revocation atomically to these changes. | [source](../backend/src/modules/users/users.repository.ts#L145) · [source](../backend/src/modules/notifications/notifications.repository.ts#L481) |
| F04 | Password setup token replay | Single-use status is held in a process-local map and recorded after an awaited password write. Concurrent requests, another worker or a restart can reuse an unexpired token. Consume the token and update the password in one database transaction. | [source](../backend/src/modules/notifications/notifications.service.ts#L548) |
| F05 | Verification consumes the link on GET and races on both methods | A link preview can consume the verification link and receive the only setup response before the user opens it. Concurrent verification also reads pending status before an unconditional update. Make GET a landing page and have POST consume a pending record atomically. | [source](../backend/src/modules/notifications/notifications.service.ts#L465) · [source](../backend/src/modules/notifications/notifications.repository.ts#L466) |
| F06 | Notification sending lacks sender and recipient authorization | Any active assignment passes the route guard. Dispatch accepts caller-selected user IDs, destinations and channels without checking permission to send or membership of each recipient. Require a send grant and resolve allowed recipients and addresses server-side. | [source](../backend/src/modules/notifications/notifications.controller.ts#L109) · [source](../backend/src/modules/notifications/notifications.service.ts#L92) |
| F07 | Dispatch deduplication crosses callers | The dispatch cache keys only on the supplied idempotency string. Two senders using the same key can receive another dispatch result and suppress the intended send. Scope keys to organisation and sender, bind them to the payload, and claim them atomically. | [source](../backend/src/modules/notifications/notifications.service.ts#L202) |
| F08 | Template detail operations lack tenant ownership checks | List passes the active organisation. Detail, update and deletion pass only the template ID. A scoped role holding the respective permission can read or change another tenant’s template, including shared templates. Apply ownership and global-template policy in the database predicate. | [source](../backend/src/modules/notifications/notifications.controller.ts#L217) · [source](../backend/src/modules/notifications/notifications.repository.ts#L345) |
| F09 | Study material downloads use organisation-wide authorization | The generic download signer checks only the organisation portion of a study-material key. A member who knows the key can obtain a fresh URL without the teaching or enrollment checks of the material-content API. Delegate signing to the scoped material lookup. | [source](../backend/src/modules/storage/storage.service.ts#L283) · [source](../backend/src/modules/storage/storage.service.ts#L750) |
| F10 | Expired autosave rolls back its own finalization | Autosave finalizes the expired attempt and throws inside the same Knex transaction. The rollback undoes the grade and status writes despite the response claiming submission. Commit the transition before returning the conflict. | [source](../backend/src/modules/assessment/assessment-attempt.repository.ts#L370) |
| F11 | Admin directory has a weaker guard than its documented contract | The route says super-admin only but shares the ordinary organisation-read permission. The service uses the caller ID only for logging. An organisation-scoped reader can list administrators in their own organisation. Require the documented role or establish a narrower explicit directory permission. | [source](../backend/src/modules/organisations/organisations.controller.ts#L239) · [source](../backend/src/modules/organisations/organisations.service.ts#L146) |
| F12 | Verification flags survive contact changes | Updating email or phone changes the value without clearing its verified flag. A verified profile can therefore show an unverified replacement as verified. Clear the flag when the normalized value changes and bind pending verification to the new value. | [source](../backend/src/modules/users/users.repository.ts#L122) |
| F13 | DTO validation is skipped | This handler accepts a DTO through bare @Body() without a local or global ValidationPipe. Decorated constraints do not run and malformed values can reach service code or PostgreSQL. Apply validation while preserving the expected response contract. | [source](../backend/src/modules/../main.ts#L5) |
| F14 | Permission check grants itself the required permission | The self-profile guard shortcut sets UPDATE_OWN_PHONE unconditionally. The handler’s permission check therefore passes even if the role lacks that grant. Resolve effective permissions or explicitly define the operation as a self-service entitlement. | [source](../backend/src/modules/../common/guards/auth.guard.ts#L31) |
| F15 | Role-only contract relies entirely on mutable grants | The handler documents a restricted administrator role but implements only a permission check. An assignment granted that permission can perform the operation despite its role. Enforce the stated role boundary or document delegated administration as supported policy. | [source](../backend/src/modules/rbac/rbac.controller.ts#L36) |
| F16 | Successful login status differs from API documentation | The POST handler documents HTTP 200 but does not override Nest’s default 201. Set the intended status explicitly. | [source](../backend/src/modules/auth/auth.controller.ts#L16) |
| F17 | Null password hash causes 500 error on login *(Resolved)* | `validateUser` passed `user.password` directly to `bcrypt.compare` without checking for null/empty `password_hash`. Guarded against null/non-string passwords and hashes before `bcrypt.compare`. | [source](../backend/src/modules/auth/auth.service.ts#L18-L32) |
| F18 | Hardcoded fallback encryption key for verification tokens *(Resolved)* | `getEncryptionKey` and `loadNotificationConfig` fell back to `'edbook-dev-verification-secret'` when `VERIFICATION_CODE_SECRET` and `JWT_SECRET` were unset. Removed the fallback so `getEncryptionKey` fails closed when neither secret is configured. | [source](../backend/src/modules/notifications/notifications.service.ts#L985-L997) · [source](../backend/src/modules/notifications/notifications.config.ts#L53-L56) |
| F19 | Password reset bypasses rate limiting for orgless users *(Resolved)* | `requestPasswordReset` called `strategy.send` directly when `user.orgId` was null, bypassing `enforceRateLimit`. Added `enforceRateLimit` before `strategy.send` on the orgless path. | [source](../backend/src/modules/notifications/notifications.service.ts#L673-L682) |
| F20 | Storage key prefix slicing bug for `org-pages/` downloads *(Resolved)* | `canAccessKey` sliced `ORG_PAGE` keys using the `ORGANISATION` prefix length (14) instead of `entityType` (`org-pages/`, 10). Updated to slice with `this.config.prefixes[entityType].length`. | [source](../backend/src/modules/storage/storage.service.ts#L744-L748) |
| F21 | RBAC role queries include inactive assignments and return 500 on missing role *(Resolved)* | `getUserRoles` omitted `is_active` and `is_deleted` filters and included global `org_id IS NULL` rows; `getRolePermissions` and `updateRole` threw `InternalServerErrorException` when a role was missing. Filtered active org-scoped assignments and threw `NotFoundException`. | [source](../backend/src/modules/rbac/rbac.repository.ts#L146-L152) · [source](../backend/src/modules/rbac/rbac.repository.ts#L99) · [source](../backend/src/modules/rbac/rbac.repository.ts#L54) |
| F22 | Inconsistent guard and branch-scope checks on org and batch-subject routes *(Resolved)* | `AuthGuard` extracted `:id` as `orgId` for `findOrgById` but not `update` (`PUT api/organisations/update/:id`), and `update` omitted `assertNotBranchManager`. Batch-subject create/update handlers called `requireOrgId` instead of `requireBranchAccess`. Aligned scope extraction and branch checks. | [source](../backend/src/common/guards/auth.guard.ts#L39-L41) · [source](../backend/src/modules/organisations/organisations.controller.ts#L252-L260) · [source](../backend/src/modules/organisations/organisations.controller.ts#L793-L817) |
| F23 | Student attempt result leaks answer keys while attempt is in progress *(Resolved)* | `getAttemptResult` gated answer-key and explanation disclosure only on `results_released_at !== null`. Added `row.status !== AttemptStatusCode.IN_PROGRESS` to the `resultsReleased` check. | [source](../backend/src/modules/assessment/assessment-attempt.repository.ts#L522-L591) |

## assessments

| Method | API path | Handler | Findings |
|---|---|---|---|
| GET | `api/assessments/targets` | [listEligibleTargets](../backend/src/modules/assessment/assessment.controller.ts#L97) | — |
| POST | `api/assessments` | [createAssessment](../backend/src/modules/assessment/assessment.controller.ts#L107) | — |
| GET | `api/assessments` | [listAssessments](../backend/src/modules/assessment/assessment.controller.ts#L121) | — |
| GET | `api/assessments/:id` | [getAssessment](../backend/src/modules/assessment/assessment.controller.ts#L131) | — |
| PATCH | `api/assessments/:id` | [updateAssessment](../backend/src/modules/assessment/assessment.controller.ts#L141) | — |
| POST | `api/assessments/:id/publish` | [publishAssessment](../backend/src/modules/assessment/assessment.controller.ts#L157) | — |
| POST | `api/assessments/:id/release-answers` | [releaseAnswers](../backend/src/modules/assessment/assessment.controller.ts#L173) | — |
| POST | `api/assessments/:id/close` | [closeAssessment](../backend/src/modules/assessment/assessment.controller.ts#L183) | — |
| GET | `api/assessments/:id/attempts` | [listAttempts](../backend/src/modules/assessment/assessment.controller.ts#L193) | — |
| GET | `api/assessments/:id/attempts/:attemptId` | [getAttemptForGrading](../backend/src/modules/assessment/assessment.controller.ts#L203) | — |
| POST | `api/assessments/:id/attempts/:attemptId/grade` | [gradeAttempt](../backend/src/modules/assessment/assessment.controller.ts#L214) | — |
| GET | `api/assessments/:id/report` | [getAssessmentReport](../backend/src/modules/assessment/assessment.controller.ts#L226) | — |

## question-bank

| Method | API path | Handler | Findings |
|---|---|---|---|
| POST | `api/question-bank` | [create](../backend/src/modules/assessment/question-bank.controller.ts#L49) | — |
| GET | `api/question-bank` | [list](../backend/src/modules/assessment/question-bank.controller.ts#L59) | — |
| PATCH | `api/question-bank/:id` | [update](../backend/src/modules/assessment/question-bank.controller.ts#L69) | — |
| DELETE | `api/question-bank/:id` | [remove](../backend/src/modules/assessment/question-bank.controller.ts#L80) | — |

## student/assessments

| Method | API path | Handler | Findings |
|---|---|---|---|
| GET | `api/student/assessments` | [listStudentAssessments](../backend/src/modules/assessment/student-assessment.controller.ts#L48) | — |
| GET | `api/student/assessments/:id` | [getStudentAssessment](../backend/src/modules/assessment/student-assessment.controller.ts#L58) | — |
| POST | `api/student/assessments/:id/start` | [startAttempt](../backend/src/modules/assessment/student-assessment.controller.ts#L68) | — |

## student/assessment-attempts

| Method | API path | Handler | Findings |
|---|---|---|---|
| PUT | `api/student/assessment-attempts/:attemptId/answers` | [saveAnswers](../backend/src/modules/assessment/student-attempt.controller.ts#L40) | F10 |
| POST | `api/student/assessment-attempts/:attemptId/submit` | [submitAttempt](../backend/src/modules/assessment/student-attempt.controller.ts#L51) | — |
| GET | `api/student/assessment-attempts/:attemptId/result` | [getAttemptResult](../backend/src/modules/assessment/student-attempt.controller.ts#L61) | F23 |

## auth

| Method | API path | Handler | Findings |
|---|---|---|---|
| POST | `api/auth/login` | [loginWithPassword](../backend/src/modules/auth/auth.controller.ts#L16) | F01, F13, F16, F17 |
| POST | `api/auth/refresh` | [refresh](../backend/src/modules/auth/auth.controller.ts#L27) | F02, F13 |

## notification

| Method | API path | Handler | Findings |
|---|---|---|---|
| POST | `api/notification/verify-email` | [verifyEmailPost](../backend/src/modules/notifications/notifications.controller.ts#L56) | F05, F18 |
| GET | `api/notification/verify-email` | [verifyEmailGet](../backend/src/modules/notifications/notifications.controller.ts#L66) | F05, F18 |
| POST | `api/notification/verify-email/password` | [completeVerificationPassword](../backend/src/modules/notifications/notifications.controller.ts#L73) | F03, F04, F18 |
| POST | `api/notification/forgot-password` | [forgotPassword](../backend/src/modules/notifications/notifications.controller.ts#L86) | F19 |
| POST | `api/notification/reset-password` | [resetPassword](../backend/src/modules/notifications/notifications.controller.ts#L96) | F18 |
| POST | `api/notification/send` | [sendNotification](../backend/src/modules/notifications/notifications.controller.ts#L109) | F06, F07 |
| GET | `api/notification` | [getUserNotifications](../backend/src/modules/notifications/notifications.controller.ts#L125) | — |
| PATCH | `api/notification/read-all` | [markAllAsRead](../backend/src/modules/notifications/notifications.controller.ts#L141) | — |
| PATCH | `api/notification/:id/read` | [markAsRead](../backend/src/modules/notifications/notifications.controller.ts#L151) | — |
| PUT | `api/notification/update_fcm_token` | [updateFcmToken](../backend/src/modules/notifications/notifications.controller.ts#L162) | — |
| DELETE | `api/notification/update_fcm_token` | [removeFcmToken](../backend/src/modules/notifications/notifications.controller.ts#L178) | — |
| POST | `api/notification/create_format` | [createTemplate](../backend/src/modules/notifications/notifications.controller.ts#L190) | — |
| GET | `api/notification/get_all_formats` | [getAllTemplates](../backend/src/modules/notifications/notifications.controller.ts#L206) | — |
| GET | `api/notification/get_format/:id` | [getTemplateById](../backend/src/modules/notifications/notifications.controller.ts#L217) | F08 |
| PUT | `api/notification/update_format/:id` | [updateTemplate](../backend/src/modules/notifications/notifications.controller.ts#L226) | F08 |
| DELETE | `api/notification/delete_format/:id` | [deleteTemplate](../backend/src/modules/notifications/notifications.controller.ts#L239) | F08 |

## organisations

| Method | API path | Handler | Findings |
|---|---|---|---|
| POST | `api/organisations/create` | [create](../backend/src/modules/organisations/organisations.controller.ts#L183) | F13 |
| GET | `api/organisations/current` | [findCurrentOrg](../backend/src/modules/organisations/organisations.controller.ts#L192) | — |
| GET | `api/organisations/get/:id` | [findOrgById](../backend/src/modules/organisations/organisations.controller.ts#L209) | — |
| GET | `api/organisations` | [findOrganisationList](../backend/src/modules/organisations/organisations.controller.ts#L227) | — |
| GET | `api/organisations/:orgId/org-admins` | [findOrganisationAdmins](../backend/src/modules/organisations/organisations.controller.ts#L238) | F11 |
| PUT | `api/organisations/update/:id` | [update](../backend/src/modules/organisations/organisations.controller.ts#L247) | F13, F22 |
| POST | `api/organisations/branches/create` | [createBranch](../backend/src/modules/organisations/organisations.controller.ts#L263) | F13 |
| PUT | `api/organisations/branches/update/:id` | [updateBranch](../backend/src/modules/organisations/organisations.controller.ts#L276) | F13 |
| GET | `api/organisations/branches/get/:id` | [getBranchById](../backend/src/modules/organisations/organisations.controller.ts#L290) | — |
| GET | `api/organisations/branches` | [getBranchListByOrgId](../backend/src/modules/organisations/organisations.controller.ts#L302) | — |
| GET | `api/organisations/branches/:branchId/summary` | [getBranchSummary](../backend/src/modules/organisations/organisations.controller.ts#L313) | — |
| GET | `api/organisations/staff` | [getOrganisationStaff](../backend/src/modules/organisations/organisations.controller.ts#L324) | — |
| GET | `api/organisations/staff/page` | [getOrganisationStaffPage](../backend/src/modules/organisations/organisations.controller.ts#L339) | — |
| PUT | `api/organisations/staff/update` | [updateOrganisationStaff](../backend/src/modules/organisations/organisations.controller.ts#L357) | F13 |
| POST | `api/organisations/staff/add` | [addOrganisationStaff](../backend/src/modules/organisations/organisations.controller.ts#L379) | F01, F13 |
| GET | `api/organisations/branches/:branchId/my-classes` | [teachingClasses](../backend/src/modules/organisations/organisations.controller.ts#L390) | — |
| POST | `api/organisations/branches/:branchId/classes/create` | [createBranchClass](../backend/src/modules/organisations/organisations.controller.ts#L404) | F13 |
| PUT | `api/organisations/branches/:branchId/classes/update/:id` | [updateBranchClass](../backend/src/modules/organisations/organisations.controller.ts#L415) | F13 |
| POST | `api/organisations/classes/create` | [createClass](../backend/src/modules/organisations/organisations.controller.ts#L428) | F13 |
| PUT | `api/organisations/classes/update/:id` | [updateClass](../backend/src/modules/organisations/organisations.controller.ts#L442) | F13 |
| GET | `api/organisations/classes` | [getClassListByOrgId](../backend/src/modules/organisations/organisations.controller.ts#L457) | — |
| GET | `api/organisations/branches/:branchId/classes` | [getClassListByBranch](../backend/src/modules/organisations/organisations.controller.ts#L468) | — |
| POST | `api/organisations/branches/:branchId/class-sections/create` | [createClassSection](../backend/src/modules/organisations/organisations.controller.ts#L483) | F13 |
| PUT | `api/organisations/branches/:branchId/class-sections/update/:id` | [updateClassSection](../backend/src/modules/organisations/organisations.controller.ts#L497) | F13 |
| GET | `api/organisations/branches/:branchId/class-sections` | [getClassSectionList](../backend/src/modules/organisations/organisations.controller.ts#L512) | — |
| POST | `api/organisations/branches/:branchId/:academicSessionId/class-batches/create` | [createClassBatch](../backend/src/modules/organisations/organisations.controller.ts#L527) | — |
| PUT | `api/organisations/branches/:branchId/:academicSessionId/class-batches/update/:id` | [updateClassBatch](../backend/src/modules/organisations/organisations.controller.ts#L542) | — |
| GET | `api/organisations/branches/:branchId/:academicSessionId/class-batches` | [getClassBatchList](../backend/src/modules/organisations/organisations.controller.ts#L558) | — |
| POST | `api/organisations/academic-sessions/create` | [createOrgAcademicSession](../backend/src/modules/organisations/organisations.controller.ts#L574) | F13 |
| PUT | `api/organisations/academic-sessions/update/:id` | [updateOrgAcademicSession](../backend/src/modules/organisations/organisations.controller.ts#L588) | F13 |
| GET | `api/organisations/academic-sessions` | [getOrgAcademicSessionList](../backend/src/modules/organisations/organisations.controller.ts#L603) | — |
| GET | `api/organisations/academic-sessions/:id` | [getOrgAcademicSessionById](../backend/src/modules/organisations/organisations.controller.ts#L613) | — |
| POST | `api/organisations/branches/:branchId/subjects` | [assignBranchSubject](../backend/src/modules/organisations/organisations.controller.ts#L627) | — |
| POST | `api/organisations/subjects/create` | [createSubject](../backend/src/modules/organisations/organisations.controller.ts#L639) | F13 |
| PUT | `api/organisations/subjects/update/:id` | [updateSubject](../backend/src/modules/organisations/organisations.controller.ts#L653) | F13 |
| GET | `api/organisations/subjects` | [getSubjectListByOrgId](../backend/src/modules/organisations/organisations.controller.ts#L667) | — |
| GET | `api/organisations/subjects/:id` | [getSubjectById](../backend/src/modules/organisations/organisations.controller.ts#L680) | — |
| POST | `api/organisations/class-subjects/create` | [createClassSubjectMapping](../backend/src/modules/organisations/organisations.controller.ts#L694) | F13 |
| PUT | `api/organisations/class-subjects/update/:id` | [updateClassSubjectMapping](../backend/src/modules/organisations/organisations.controller.ts#L707) | F13 |
| GET | `api/organisations/branches/:branchId/:academicSessionId/sections/:sectionId/subjects` | [listSectionSubjects](../backend/src/modules/organisations/organisations.controller.ts#L729) | — |
| POST | `api/organisations/branches/:branchId/:academicSessionId/section-subjects/create` | [createSectionSubjectMapping](../backend/src/modules/organisations/organisations.controller.ts#L742) | F13 |
| PUT | `api/organisations/branches/:branchId/:academicSessionId/section-subjects/update/:id` | [updateSectionSubjectMapping](../backend/src/modules/organisations/organisations.controller.ts#L757) | F13 |
| GET | `api/organisations/branches/:branchId/:academicSessionId/batches/:batchId/subjects` | [listBatchSubjects](../backend/src/modules/organisations/organisations.controller.ts#L774) | — |
| POST | `api/organisations/branches/:branchId/:academicSessionId/batch-subjects/create` | [createBatchSubjectMapping](../backend/src/modules/organisations/organisations.controller.ts#L787) | F13, F22 |
| PUT | `api/organisations/branches/:branchId/:academicSessionId/batch-subjects/update/:id` | [updateBatchSubjectMapping](../backend/src/modules/organisations/organisations.controller.ts#L802) | F13, F22 |
| GET | `api/organisations/branches/:branchId/students` | [getBranchStudentList](../backend/src/modules/organisations/organisations.controller.ts#L818) | — |
| POST | `api/organisations/branches/:branchId/batches/:batchId/students/add-existing` | [addExistingStudentToBatch](../backend/src/modules/organisations/organisations.controller.ts#L830) | — |
| PUT | `api/organisations/branches/:branchId/students/:studentId` | [updateBranchStudent](../backend/src/modules/organisations/organisations.controller.ts#L844) | — |
| GET | `api/organisations/branches/:branchId/:groupType/:groupId/students/:studentId/attendance` | [getStudentAttendance](../backend/src/modules/organisations/organisations.controller.ts#L864) | — |
| PUT | `api/organisations/branches/:branchId/:groupType/:groupId/students/:studentId/attendance` | [setStudentAttendance](../backend/src/modules/organisations/organisations.controller.ts#L882) | — |
| GET | `api/organisations/branches/:branchId/:groupType/:groupId/students` | [getStudentList](../backend/src/modules/organisations/organisations.controller.ts#L900) | — |
| POST | `api/organisations/students/add` | [addStudentToOrg](../backend/src/modules/organisations/organisations.controller.ts#L915) | F01 |
| GET | `api/organisations/branches/:branchId/classes/:classId/syllabus` | [getClassSyllabus](../backend/src/modules/organisations/organisations.controller.ts#L928) | — |
| PUT | `api/organisations/branches/:branchId/classes/:classId/syllabus` | [setClassSyllabus](../backend/src/modules/organisations/organisations.controller.ts#L942) | — |
| GET | `api/organisations/branches/:branchId/classes/:classId/:groupType/:groupId/syllabus` | [getTeacherSyllabus](../backend/src/modules/organisations/organisations.controller.ts#L956) | — |
| POST | `api/organisations/branches/:branchId/classes/:classId/:groupType/:groupId/syllabus/topics/:topicId/start` | [startTeacherSyllabusTopic](../backend/src/modules/organisations/organisations.controller.ts#L984) | — |
| POST | `api/organisations/branches/:branchId/classes/:classId/:groupType/:groupId/syllabus/topics/:topicId/complete` | [completeTeacherSyllabusTopic](../backend/src/modules/organisations/organisations.controller.ts#L1013) | — |
| GET | `api/organisations/branches/:branchId/student-dashboard` | [getStudentDashboard](../backend/src/modules/organisations/organisations.controller.ts#L1042) | — |
| GET | `api/organisations/branches/:branchId/student-classes` | [getStudentClasses](../backend/src/modules/organisations/organisations.controller.ts#L1057) | — |
| GET | `api/organisations/branches/:branchId/student-classes/:groupType/:groupId/syllabus` | [getStudentSubjectSyllabus](../backend/src/modules/organisations/organisations.controller.ts#L1072) | — |
| GET | `api/organisations/branches/:branchId/student-classes/:groupType/:groupId/attendance` | [getStudentOwnAttendance](../backend/src/modules/organisations/organisations.controller.ts#L1097) | — |
| GET | `api/organisations/branches/:branchId/student-classes/:groupType/:groupId/study-materials` | [getStudentSubjectStudyMaterials](../backend/src/modules/organisations/organisations.controller.ts#L1114) | — |
| GET | `api/organisations/branches/:branchId/student-classes/:groupType/:groupId/study-materials/:materialId/content` | [getStudentStudyMaterialContent](../backend/src/modules/organisations/organisations.controller.ts#L1139) | — |
| POST | `api/organisations/org-page/create` | [createOrgPage](../backend/src/modules/organisations/organisations.controller.ts#L1168) | F13 |
| GET | `api/organisations/org-page` | [getOrgPage](../backend/src/modules/organisations/organisations.controller.ts#L1185) | — |
| GET | `api/organisations/org-page/stub/:stub` | [getOrgPageByStub](../backend/src/modules/organisations/organisations.controller.ts#L1197) | — |
| GET | `api/organisations/org-page/check-stub` | [checkOrgPageStub](../backend/src/modules/organisations/organisations.controller.ts#L1208) | — |
| PUT | `api/organisations/org-page/update` | [updateOrgPage](../backend/src/modules/organisations/organisations.controller.ts#L1220) | F13 |
| GET | `api/organisations/branches/:branchId/classes/:classId/study-materials` | [getStudyMaterials](../backend/src/modules/organisations/organisations.controller.ts#L1237) | — |
| GET | `api/organisations/branches/:branchId/classes/:classId/study-materials/ai-documents` | [getStudyMaterialAiDocuments](../backend/src/modules/organisations/organisations.controller.ts#L1254) | — |
| POST | `api/organisations/branches/:branchId/classes/:classId/study-materials/:materialId/process-ai` | [processStudyMaterialAi](../backend/src/modules/organisations/organisations.controller.ts#L1277) | — |
| GET | `api/organisations/branches/:branchId/classes/:classId/study-materials/:materialId/content` | [getTeacherStudyMaterialContent](../backend/src/modules/organisations/organisations.controller.ts#L1312) | — |
| POST | `api/organisations/branches/:branchId/classes/:classId/study-materials` | [createStudyMaterial](../backend/src/modules/organisations/organisations.controller.ts#L1339) | — |
| PUT | `api/organisations/branches/:branchId/classes/:classId/study-materials/:materialId` | [updateStudyMaterial](../backend/src/modules/organisations/organisations.controller.ts#L1356) | — |

## public/organisations

| Method | API path | Handler | Findings |
|---|---|---|---|
| GET | `api/public/organisations/org-page/:stub` | [getPublicOrgPageByStub](../backend/src/modules/organisations/public-organisations.controller.ts#L11) | — |
| GET | `api/public/organisations/org-pages/stubs` | [getPublicOrgPageStubs](../backend/src/modules/organisations/public-organisations.controller.ts#L18) | — |

## rbac

| Method | API path | Handler | Findings |
|---|---|---|---|
| GET | `api/rbac/ai-context` | [aiContext](../backend/src/modules/rbac/rbac.controller.ts#L29) | — |
| POST | `api/rbac/roles` | [createRole](../backend/src/modules/rbac/rbac.controller.ts#L36) | F13, F15 |
| PUT | `api/rbac/roles/:roleId` | [updateRole](../backend/src/modules/rbac/rbac.controller.ts#L45) | F13, F15, F21 |
| GET | `api/rbac/roles` | [getAllRoles](../backend/src/modules/rbac/rbac.controller.ts#L53) | — |
| GET | `api/rbac/branch-roles` | [getBranchRoles](../backend/src/modules/rbac/rbac.controller.ts#L61) | — |
| GET | `api/rbac/permissions` | [getAllPermissions](../backend/src/modules/rbac/rbac.controller.ts#L69) | — |
| POST | `api/rbac/roles/:roleId/permissions` | [assignPermissionsToRole](../backend/src/modules/rbac/rbac.controller.ts#L77) | F13, F15 |
| GET | `api/rbac/roles/:roleId/permissions` | [getRolePermissions](../backend/src/modules/rbac/rbac.controller.ts#L85) | F21 |
| POST | `api/rbac/users/:userId/roles` | [assignRolesToUser](../backend/src/modules/rbac/rbac.controller.ts#L93) | F15 |
| POST | `api/rbac/organisations/:orgId/users/:userId/roles` | [assignRolesToUserInOrganisation](../backend/src/modules/rbac/rbac.controller.ts#L101) | — |
| DELETE | `api/rbac/users/:userId/assignments/:roleId` | [revokeCurrentOrgAssignment](../backend/src/modules/rbac/rbac.controller.ts#L117) | — |
| DELETE | `api/rbac/organisations/:orgId/users/:userId/assignments/:roleId` | [revokeAssignment](../backend/src/modules/rbac/rbac.controller.ts#L131) | — |
| PUT | `api/rbac/users/:userId/memberships/:branchId` | [updateCurrentOrgBranchMembership](../backend/src/modules/rbac/rbac.controller.ts#L146) | — |
| PUT | `api/rbac/organisations/:orgId/users/:userId/memberships/:branchId` | [updateBranchMembership](../backend/src/modules/rbac/rbac.controller.ts#L163) | — |
| PUT | `api/rbac/assignments` | [grantAssignment](../backend/src/modules/rbac/rbac.controller.ts#L180) | — |
| GET | `api/rbac/users/:userId/roles` | [getUserRoles](../backend/src/modules/rbac/rbac.controller.ts#L194) | F21 |

## storage

| Method | API path | Handler | Findings |
|---|---|---|---|
| POST | `api/storage/upload-url` | [requestUploadUrl](../backend/src/modules/storage/storage.controller.ts#L25) | — |
| GET | `api/storage/download-url` | [getDownloadUrl](../backend/src/modules/storage/storage.controller.ts#L35) | F09, F20 |

## users

| Method | API path | Handler | Findings |
|---|---|---|---|
| POST | `api/users` | [create](../backend/src/modules/users/users.controller.ts#L19) | F01, F13 |
| GET | `api/users` | [findAll](../backend/src/modules/users/users.controller.ts#L26) | — |
| GET | `api/users/me/assignments` | [currentAssignments](../backend/src/modules/users/users.controller.ts#L33) | — |
| GET | `api/users/me` | [findCurrentUser](../backend/src/modules/users/users.controller.ts#L38) | — |
| PATCH | `api/users/me` | [updateOwnPhone](../backend/src/modules/users/users.controller.ts#L45) | F12, F14 |
| POST | `api/users/update-password` | [updateOwnPassword](../backend/src/modules/users/users.controller.ts#L56) | F03 |
| GET | `api/users/:id` | [findById](../backend/src/modules/users/users.controller.ts#L66) | — |
| PATCH | `api/users/:id` | [update](../backend/src/modules/users/users.controller.ts#L73) | F12, F13 |
