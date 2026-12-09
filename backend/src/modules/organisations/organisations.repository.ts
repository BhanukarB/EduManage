import {
    BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable,
    InternalServerErrorException, NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import * as bcrypt from 'bcrypt';
import { plainToInstance } from 'class-transformer';
import type { Knex } from 'knex';
import knexConnection from '../../db/connector/knex';
import { rethrowIfDatabaseUnavailable } from '../../db/database-errors';
import { CreateOrganisationDto, OrganisationAdminDto, OrganisationDto, UpdateOrganisationDto } from './dtos/organisation.dto';
import { CreateOrgPageDto, OrgPageDto, UpdateOrgPageDto } from './dtos/org-page.dto';
import {
    CreateStudyMaterialDto,
    GetStudyMaterialsQueryDto,
    StudyMaterialItemDto,
    StudyMaterialPageDto,
    UpdateStudyMaterialDto,
} from './dtos/study-material.dto';
import { BranchDto, CreateBranchDto, UpdateBranchDto } from './dtos/branch.dto';
import { ClassDto, CreateClassDto, TeachingClassDto, UpdateClassDto } from './dtos/class.dto';
import { ClassSectionDto, CreateClassSectionDto, UpdateClassSectionDto } from './dtos/class-section.dto';
import { ClassBatchDto, CreateClassBatchDto, UpdateClassBatchDto } from './dtos/class-batch.dto';
import { CreateOrgAcademicSessionDto, OrgAcademicSessionDto, UpdateOrgAcademicSessionDto } from './dtos/org-academic-session.dto';
import { CreateSubjectDto, SubjectDto, UpdateSubjectDto } from './dtos/subject.dto';
import {
    ClassSubjectMappingDto,
    CreateClassSubjectMappingDto,
    UpdateClassSubjectMappingDto,
} from './dtos/class-subject-mapping.dto';
import {
    CreateSectionSubjectMappingDto, SectionSubjectDto, SectionSubjectMappingDto, UpdateSectionSubjectMappingDto,
} from './dtos/section-subject-mapping.dto';
import {
    BatchSubjectDto, BatchSubjectMappingDto, CreateBatchSubjectMappingDto, UpdateBatchSubjectMappingDto,
} from './dtos/batch-subject-mapping.dto';
import {
    AttendanceSubject,
    AttendanceRangeDto,
    StudentAttendanceHistory,
    SetStudentAttendanceDto,
    StudentListQueryDto,
    StudentListPage,
    StudentGroupType,
    AddStudentToOrgDto,
    AddStudentToOrgResultDto,
    BranchStudentListQueryDto,
    BranchStudentListPage,
    AddExistingStudentToBatchDto,
    AddExistingStudentToBatchResultDto,
    UpdateBranchStudentDto,
    UpdateBranchStudentResultDto,
} from './dtos/add-student-to-org.dto';
import {
    ClassSyllabusDto,
    SetClassSyllabusDto,
    SyllabusTopicDto,
    TeacherSyllabusDto,
    TeacherSyllabusTopicActionDto,
    TeacherSyllabusTopicDto,
} from './dtos/syllabus.dto';
import { AddOrganisationStaffDto, OrganisationStaffDto, UpdateOrganisationStaffDto, OrganisationStaffPageDto, StaffPageQueryDto } from './dtos/organisation-staff.dto';
import { StudentDashboardDto } from './dtos/student-dashboard.dto';
import { StudentClassesResponseDto, StudentEnrollmentInfoDto, StudentSubjectDto } from './dtos/student-classes.dto';
import { RoleType } from '../../utils/enums/roleType';
import { OrganisationType } from '../../utils/enums/organisation';

const organisationColumns = [
    'id', 'name', 'tagline', 'type', 'email_id as emailId', 'phone_number as phoneNumber',
    'logo', 'address', 'status', 'created_at as createdAt', 'updated_at as updatedAt',
];

const classSubjectColumns = [
    'id', 'org_id as orgId', 'branch_id as branchId', 'class_id as classId',
    'section_id as sectionId', 'batch_id as batchId', 'subject_id as subjectId',
    'class_start_time as classStartTime', 'class_end_time as classEndTime',
    'is_active as isActive', 'created_at as createdAt',
];

const branchColumns = [
    'id', 'org_id as orgId', 'branch_name as branchName', 'branch_code as branchCode',
    'type', 'email_id as emailId', 'phone_number as phoneNumber',
    knexConnection.raw('images[1] as "logo"'),
    'address', 'status', 'created_at as createdAt', 'updated_at as updatedAt',
];

const classColumns = [
    'id', 'org_id as orgId', 'class_name as className', 'class_code as classCode',
    'description', 'status', 'created_at as createdAt', 'updated_at as updatedAt',
];

const classSectionColumns = [
    's.id', 'c.org_id as orgId', 's.branch_id as branchId',
    's.class_id as classId',
    's.section_code as sectionCode', 's.capacity', 's.daily_start_time as dailyStartTime',
    's.daily_end_time as dailyEndTime', 's.status', 's.created_at as createdAt', 's.updated_at as updatedAt',
];

const classBatchColumns = [
    'id', 'org_id as orgId', 'branch_id as branchId', 'academic_session_id as academicSessionId',
    'class_id as classId', 'batch_code as batchCode', 'batch_name as batchName',
    'daily_start_time as dailyStartTime', 'daily_end_time as dailyEndTime',
    'start_date as startDate', 'end_date as endDate', 'capacity', 'status',
    'created_at as createdAt', 'updated_at as updatedAt',
];

const academicSessionColumns = [
    'id', 'org_id as orgId', 'session_name as sessionName', 'start_date as startDate',
    'end_date as endDate', 'status', 'created_at as createdAt', 'updated_at as updatedAt',
];

const subjectColumns = [
    'id', 'organisation_id as orgId', 'subject_name as subjectName', 'subject_code as subjectCode',
    'description', 'status', 'created_at as createdAt', 'updated_at as updatedAt',
];

@Injectable()
export class OrganisationsRepository {
    async teacherGroupSubjects(
        orgId: string, branchId: string, userId: string, groupType: StudentGroupType, groupId: string,
        trx?: Knex.Transaction,
    ): Promise<AttendanceSubject[]> {
        const section = groupType === StudentGroupType.Sections;
        const db = trx ?? knexConnection;
        return db(section ? 'section_subjects_table as m' : 'batch_subjects_table as m')
            .join(section ? 'sections_table as g' : 'batches_table as g', 'g.id', section ? 'm.section_id' : 'm.batch_id')
            .join('classes as c', 'c.id', 'g.class_id')
            .join('subjects_table as sub', 'sub.id', 'm.subject_id')
            .join('academic_sessions_table as ses', 'ses.id', 'm.academic_session_id')
            .where({ 'g.id': groupId, 'g.branch_id': branchId, 'c.org_id': orgId, 'sub.organisation_id': orgId,
                'ses.org_id': orgId, 'ses.status': 1, 'm.teacher_user_id': userId })
            .modify(builder => { if (trx) builder.forShare(); })
            .orderBy(['sub.subject_name', 'sub.id'])
            .select('sub.id as subjectId', 'sub.subject_name as subjectName');
    }

    async getStudentAttendance(
        orgId: string, branchId: string, groupType: StudentGroupType, groupId: string,
        studentId: string, range: AttendanceRangeDto,
    ): Promise<StudentAttendanceHistory> {
        const groupColumn = groupType === StudentGroupType.Sections ? 'section_id' : 'batch_id';
        const [student, rows] = await Promise.all([
            knexConnection('organisation_student_table')
                .where({ id: studentId, org_id: orgId, branch_id: branchId, [groupColumn]: groupId, status: 1 }).first('id'),
            knexConnection('student_attendence_table')
                .where({ org_student_id: studentId, subject_id: range.subjectId, [groupColumn]: groupId })
                .whereBetween('attendence_date', [range.startDate, range.endDate])
                .orderBy('attendence_date')
                .select<{ date: string }[]>(knexConnection.raw("to_char(attendence_date, 'YYYY-MM-DD') as date")),
        ]);
        if (!student) throw new NotFoundException('Student is not enrolled in this group');
        return { presentDates: rows.map(row => row.date) };
    }

    async setStudentAttendance(
        orgId: string, branchId: string, groupType: StudentGroupType, groupId: string,
        studentId: string, teacherId: string, data: SetStudentAttendanceDto, date: string,
    ): Promise<void> {
        const groupColumn = groupType === StudentGroupType.Sections ? 'section_id' : 'batch_id';
        await knexConnection.transaction(async (trx) => {
            const subjects = await this.teacherGroupSubjects(orgId, branchId, teacherId, groupType, groupId, trx);
            if (!subjects.some(subject => subject.subjectId === data.subjectId)) {
                throw new ForbiddenException('You are not assigned to teach this subject in this group');
            }
            const student = await trx('organisation_student_table')
                .where({ id: studentId, org_id: orgId, branch_id: branchId, [groupColumn]: groupId, status: 1 })
                .forUpdate().first('user_id');
            if (!student) throw new NotFoundException('Student is not enrolled in this group');
            const key = { org_student_id: studentId, subject_id: data.subjectId, attendence_date: date, [groupColumn]: groupId };
            const attendance = trx('student_attendence_table');
            if (data.present) {
                await attendance.insert({ ...key, id: randomUUID(), user_id: student.user_id, teacher_user_id: teacherId })
                    .onConflict(['org_student_id', 'subject_id', 'attendence_date', groupColumn]).ignore();
            } else {
                await attendance.where(key).del();
            }
        });
    }

    private async paginateWithCount<T, C extends Record<string, unknown>>(
        requestedPage: number,
        pageSize: number,
        countQuery: Promise<C | undefined>,
        selectPage: (page: number) => Promise<T[]>,
    ): Promise<{ items: T[]; total: number; page: number; count: C | undefined }> {
        if (requestedPage === 1) {
            const [count, items] = await Promise.all([countQuery, selectPage(1)]);
            return { items, total: Number(count?.total ?? 0), page: 1, count };
        }
        const count = await countQuery;
        const total = Number(count?.total ?? 0);
        const page = Math.min(requestedPage, Math.max(1, Math.ceil(total / pageSize)));
        const items = total > 0 ? await selectPage(page) : [];
        return { items, total, page, count };
    }

    async getStudentList(orgId: string, branchId: string, groupType: StudentGroupType, groupId: string, query: StudentListQueryDto,
        subjectId: string | null, date: string, subjects: AttendanceSubject[]): Promise<StudentListPage> {
        const section = groupType === StudentGroupType.Sections;
        const groupRow = await knexConnection(section ? 'sections_table as g' : 'batches_table as g')
            .join('classes as c', 'c.id', 'g.class_id')
            .where({ 'g.id': groupId, 'g.branch_id': branchId, 'c.org_id': orgId })
            .first('g.class_id as classId', 'c.class_name as className',
                ...(section ? ['g.section_code as code'] : ['g.batch_code as code', 'g.batch_name as batchName', 'g.academic_session_id as academicSessionId']));
        if (!groupRow) throw new NotFoundException('Class group not found in this branch');
        const { code, batchName, ...group } = groupRow;
        const list = knexConnection('organisation_student_table as s')
            .join('users_table as u', 'u.id', 's.user_id')
            .where({ 's.org_id': orgId, 's.branch_id': branchId, [section ? 's.section_id' : 's.batch_id']: groupId, 's.status': 1 });
        if (subjectId) {
            list.leftJoin('student_attendence_table as a', function () {
                this.on('a.org_student_id', 's.id')
                    .onVal('a.subject_id', subjectId).onVal('a.attendence_date', date)
                    .onVal(section ? 'a.section_id' : 'a.batch_id', groupId);
            });
        }
        const countQuery = list.clone().count('* as total')
            .count({ presentCount: subjectId ? 'a.id' : knexConnection.raw('null') }).first();
        const { pageSize } = query;
        const selectStudents = (targetPage: number) => list
            .orderBy(['u.first_name', 'u.last_name', 's.enrollment_number', 's.id'])
            .limit(pageSize).offset((targetPage - 1) * pageSize)
            .select(knexConnection.raw(subjectId ? 'a.id is not null as present' : 'null::boolean as present'),
                's.id', 's.user_id as userId', 's.enrollment_number as enrollmentNumber', 'u.first_name as firstName',
                'u.middle_name as middleName', 'u.last_name as lastName', 'u.email_id as emailId', 'u.phone_number as phoneNumber');

        const { items: students, total, page, count } = await this.paginateWithCount(
            query.page,
            pageSize,
            countQuery,
            selectStudents,
        );

        const guardiansByStudent = new Map<string, Array<{
            firstName: string; middleName: string | null; lastName: string; phoneNumber: string | null;
        }>>();
        if (students.length > 0) {
            const guardians = await knexConnection('student_guardian_table as link')
                .join('users_table as g', 'g.id', 'link.guardian_user_id')
                .whereIn('link.student_user_id', students.map(student => student.userId))
                .orderBy(['g.first_name', 'g.id'])
                .select('link.student_user_id as userId', 'g.first_name as firstName', 'g.middle_name as middleName',
                    'g.last_name as lastName', 'g.phone_number as phoneNumber');
            for (const { userId, firstName, middleName, lastName, phoneNumber } of guardians) {
                const existing = guardiansByStudent.get(userId);
                const contact = { firstName, middleName, lastName, phoneNumber };
                if (existing) existing.push(contact);
                else guardiansByStudent.set(userId, [contact]);
            }
        }
        const items = students.map(({ userId, ...student }) => ({
            ...student,
            guardians: guardiansByStudent.get(userId) ?? [],
        }));
        return { presentCount: Number(count?.presentCount ?? 0), subjectId, date, subjects, group: { ...group, name: section ? `Section ${code}` : batchName || code }, items, total, page, pageSize };
    }

    async getBranchStudentList(orgId: string, branchId: string, query: BranchStudentListQueryDto): Promise<BranchStudentListPage> {
        const latestPerUser = knexConnection('organisation_student_table')
            .distinctOn('user_id')
            .where({ org_id: orgId, branch_id: branchId, status: 1 })
            .modify((qb) => {
                if (query.classId) qb.andWhere({ class_id: query.classId });
            })
            .orderBy([
                { column: 'user_id', order: 'asc' },
                { column: 'updated_at', order: 'desc' },
                { column: 'id', order: 'desc' },
            ])
            .select('id', 'user_id', 'enrollment_number', 'class_id', 'batch_id', 'section_id');

        const list = knexConnection
            .with('latest', latestPerUser)
            .from('latest as s')
            .join('users_table as u', 'u.id', 's.user_id')
            .join('classes as c', 'c.id', 's.class_id');

        if (query.excludeBatchId) {
            list.whereNotExists(
                knexConnection('organisation_student_table as ex')
                    .whereRaw('ex.user_id = s.user_id')
                    .andWhere({
                        'ex.org_id': orgId,
                        'ex.branch_id': branchId,
                        'ex.batch_id': query.excludeBatchId,
                        'ex.status': 1,
                    }),
            );
        }

        const search = query.search?.trim();
        if (search) {
            const term = `%${search}%`;
            list.andWhere((builder) => {
                builder
                    .whereRaw("concat_ws(' ', u.first_name, u.middle_name, u.last_name) ILIKE ?", [term])
                    .orWhere('u.email_id', 'ilike', term)
                    .orWhere('s.enrollment_number', 'ilike', term);
            });
        }

        const countQuery = list.clone().count('* as total').first();
        const { pageSize } = query;
        const selectItems = (targetPage: number) => list
            .clone()
            .leftJoin('batches_table as b', 'b.id', 's.batch_id')
            .leftJoin('sections_table as sec', 'sec.id', 's.section_id')
            .orderBy(['u.first_name', 'u.last_name', 's.enrollment_number', 's.id'])
            .limit(pageSize)
            .offset((targetPage - 1) * pageSize)
            .select(
                's.id',
                's.user_id as userId',
                's.enrollment_number as enrollmentNumber',
                'u.first_name as firstName',
                'u.middle_name as middleName',
                'u.last_name as lastName',
                'u.email_id as emailId',
                'u.phone_number as phoneNumber',
                's.class_id as classId',
                'c.class_name as className',
                's.batch_id as batchId',
                knexConnection.raw('coalesce(b.batch_name, b.batch_code) as "batchName"'),
                's.section_id as sectionId',
                'sec.section_code as sectionCode',
            );

        const { items, total, page } = await this.paginateWithCount(
            query.page,
            pageSize,
            countQuery,
            selectItems,
        );

        return { items, total, page, pageSize };
    }

    async addExistingStudentToBatch(
        orgId: string,
        branchId: string,
        batchId: string,
        data: AddExistingStudentToBatchDto,
    ): Promise<AddExistingStudentToBatchResultDto> {
        try {
            return await knexConnection.transaction(async (trx) => {
                const [batch, existingStudent] = await Promise.all([
                trx('batches_table as b')
                    .leftJoin('academic_sessions_table as ses', function () {
                        this.on('ses.id', 'b.academic_session_id').andOn('ses.org_id', 'b.org_id');
                    })
                    .where({ 'b.id': batchId, 'b.org_id': orgId, 'b.branch_id': branchId })
                    .first('b.id', 'b.class_id', 'b.academic_session_id', 'ses.id as sessionId', 'ses.status as sessionStatus'),
                trx('organisation_student_table')
                    .where({ id: data.studentId, org_id: orgId, status: 1 })
                    .first('id', 'user_id', 'branch_id', 'class_id', 'batch_id', 'enrollment_number', 'enrollment_date'),
            ]);
            if (!batch) {
                throw new NotFoundException('Batch not found for this organisation and branch');
            }
            if (!batch.sessionId) {
                throw new NotFoundException('Academic session not found for this organisation');
            }
            if (batch.sessionStatus !== 1) {
                throw new BadRequestException('Changes can only be made for the active academic session');
            }
            if (!existingStudent) {
                throw new NotFoundException('Student not found in this organisation');
            }
            if (existingStudent.branch_id !== branchId) {
                throw new BadRequestException('Student does not belong to this branch');
            }
            if (existingStudent.class_id !== batch.class_id) {
                throw new BadRequestException('Student does not belong to this class');
            }

            const alreadyInBatch = await trx('organisation_student_table')
                .where({
                    user_id: existingStudent.user_id,
                    org_id: orgId,
                    branch_id: branchId,
                    batch_id: batchId,
                    status: 1,
                })
                .first('id');
            if (alreadyInBatch) {
                throw new ConflictException('Student is already enrolled in this batch');
            }

            const enrollmentDate = data.enrollmentDate ?? existingStudent.enrollment_date;
            const placement = {
                id: randomUUID(),
                academic_session_id: batch.academic_session_id,
                org_id: orgId,
                branch_id: branchId,
                user_id: existingStudent.user_id,
                class_id: batch.class_id,
                section_id: null,
                batch_id: batchId,
                enrollment_date: enrollmentDate,
            };

            const [student] = await trx('organisation_student_table')
                .insert({
                    ...placement,
                    enrollment_number: existingStudent.enrollment_number,
                    status: 1,
                })
                .returning([
                    'id', 'academic_session_id as academicSessionId', 'org_id as orgId',
                    'branch_id as branchId', 'user_id as userId', 'class_id as classId',
                    'section_id as sectionId', 'batch_id as batchId', 'enrollment_number as enrollmentNumber',
                    'enrollment_date as enrollmentDate', 'status', 'created_at as createdAt', 'updated_at as updatedAt',
                ]);

                await trx('student_enrollment').insert({
                    ...placement,
                    is_active: true,
                });

                return { student };
            });
        } catch (error) {
            rethrowIfDatabaseUnavailable(error);
            if (error instanceof HttpException) throw error;
            throw new InternalServerErrorException('Unable to add student to batch; all changes were rolled back');
        }
    }

    async updateBranchStudent(
        orgId: string,
        branchId: string,
        studentId: string,
        data: UpdateBranchStudentDto,
        requireGroup = false,
    ): Promise<UpdateBranchStudentResultDto> {
        if (data.sectionId && data.batchId) {
            throw new BadRequestException('A student cannot be enrolled in both a section and a batch');
        }
        if (requireGroup && !data.sectionId && !data.batchId) {
            throw new BadRequestException('Choose a section or batch for this student.');
        }

        try {
            return await knexConnection.transaction(async (trx) => {
                const [existing, branch, session, classMapping, section] = await Promise.all([
                trx('organisation_student_table')
                    .where({ id: studentId, org_id: orgId, branch_id: branchId, status: 1 })
                    .first('id', 'user_id', 'academic_session_id', 'class_id', 'section_id', 'batch_id', 'enrollment_date'),
                trx('branches').where({ id: branchId, org_id: orgId }).first('id', 'type'),
                data.academicSessionId
                    ? trx('academic_sessions_table').where({ id: data.academicSessionId, org_id: orgId }).first('id', 'status')
                    : trx('academic_sessions_table').where({ org_id: orgId, status: 1 }).first('id', 'status'),
                trx('branch_classes_table')
                    .join('classes as c', 'c.id', 'branch_classes_table.class_id')
                    .where({
                        'branch_classes_table.org_id': orgId,
                        'branch_classes_table.branch_id': branchId,
                        'branch_classes_table.class_id': data.classId,
                    })
                    .first('c.id'),
                data.sectionId
                    ? trx('sections_table').where({ id: data.sectionId, class_id: data.classId, branch_id: branchId }).first('id')
                    : Promise.resolve(true),
            ]);
            if (!existing) {
                throw new NotFoundException('Active student record not found in this branch');
            }
            if (!branch) throw new NotFoundException('Branch not found for this organisation');
            if (!session) throw new NotFoundException('Active academic session not found for this organisation');
            if (session.status !== 1) {
                throw new BadRequestException('Changes can only be made for the active academic session');
            }
            if (!classMapping) throw new NotFoundException('Class not found for this branch');
            if (data.sectionId && !section) {
                throw new NotFoundException('Section not found for this class and branch');
            }
            if (data.batchId) {
                const [batch, duplicateBatch] = await Promise.all([
                    trx('batches_table').where({
                        id: data.batchId,
                        org_id: orgId,
                        branch_id: branchId,
                        academic_session_id: session.id,
                        class_id: data.classId,
                    }).first('id'),
                    trx('organisation_student_table')
                        .where({
                            user_id: existing.user_id,
                            org_id: orgId,
                            branch_id: branchId,
                            batch_id: data.batchId,
                            status: 1,
                        })
                        .whereNot('id', studentId)
                        .first('id'),
                ]);
                if (!batch) {
                    throw new NotFoundException('Batch not found for this class, branch, and academic session');
                }
                if (duplicateBatch) {
                    throw new ConflictException('Student is already enrolled in this batch');
                }
            }

            if (data.classId !== existing.class_id) {
                await Promise.all([
                    trx('organisation_student_table')
                        .where({
                            user_id: existing.user_id,
                            org_id: orgId,
                            branch_id: branchId,
                            academic_session_id: session.id,
                            status: 1,
                        })
                        .whereNot('id', studentId)
                        .update({ status: 0, updated_at: trx.fn.now() }),
                    trx('student_enrollment')
                        .where({
                            user_id: existing.user_id,
                            org_id: orgId,
                            branch_id: branchId,
                            academic_session_id: session.id,
                            is_active: true,
                        })
                        .whereNot('id', studentId)
                        .update({ is_active: false }),
                ]);
            } else if (data.sectionId) {
                await Promise.all([
                    trx('organisation_student_table')
                        .where({
                            user_id: existing.user_id,
                            org_id: orgId,
                            branch_id: branchId,
                            academic_session_id: session.id,
                            status: 1,
                        })
                        .whereNotNull('section_id')
                        .whereNot('id', studentId)
                        .update({ status: 0, updated_at: trx.fn.now() }),
                    trx('student_enrollment')
                        .where({
                            user_id: existing.user_id,
                            org_id: orgId,
                            branch_id: branchId,
                            academic_session_id: session.id,
                            is_active: true,
                        })
                        .whereNotNull('section_id')
                        .whereNot('id', studentId)
                        .update({ is_active: false }),
                ]);
            }

            const userUpdates: Record<string, unknown> = {};
            if (data.firstName !== undefined) userUpdates.first_name = data.firstName.trim();
            if (data.middleName !== undefined) userUpdates.middle_name = data.middleName?.trim() || null;
            if (data.lastName !== undefined) userUpdates.last_name = data.lastName.trim();
            if (data.phoneNumber !== undefined) userUpdates.phone_number = data.phoneNumber?.trim() || null;
            if (Object.keys(userUpdates).length > 0) {
                userUpdates.updated_at = trx.fn.now();
                await trx('users_table')
                    .where({ id: existing.user_id, org_id: orgId })
                    .update(userUpdates);
            }

            const [student] = await trx('organisation_student_table')
                .where({ id: studentId, org_id: orgId, branch_id: branchId, status: 1 })
                .update({
                    academic_session_id: session.id,
                    class_id: data.classId,
                    section_id: data.sectionId ?? null,
                    batch_id: data.batchId ?? null,
                    updated_at: trx.fn.now(),
                })
                .returning([
                    'id', 'academic_session_id as academicSessionId', 'org_id as orgId',
                    'branch_id as branchId', 'user_id as userId', 'class_id as classId',
                    'section_id as sectionId', 'batch_id as batchId', 'enrollment_number as enrollmentNumber',
                    'enrollment_date as enrollmentDate', 'status', 'created_at as createdAt', 'updated_at as updatedAt',
                ]);

                await trx('student_enrollment')
                    .insert({
                        id: studentId,
                        academic_session_id: session.id,
                        org_id: orgId,
                        branch_id: branchId,
                        user_id: existing.user_id,
                        class_id: data.classId,
                        section_id: data.sectionId ?? null,
                        batch_id: data.batchId ?? null,
                        enrollment_date: existing.enrollment_date,
                        is_active: true,
                    })
                    .onConflict('id')
                    .merge({
                        academic_session_id: session.id,
                        class_id: data.classId,
                        section_id: data.sectionId ?? null,
                        batch_id: data.batchId ?? null,
                        is_active: true,
                    });

                return { student };
            });
        } catch (error: unknown) {
            rethrowIfDatabaseUnavailable(error);
            if (error instanceof HttpException) throw error;
            if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: unknown }).code === '23505') {
                throw new ConflictException('Student is already enrolled in this class group');
            }
            throw new InternalServerErrorException('Unable to update student; all changes were rolled back');
        }
    }

    async addStudentToOrg(orgId: string, data: AddStudentToOrgDto): Promise<AddStudentToOrgResultDto> {
        if (data.sectionId && data.batchId) {
            throw new BadRequestException('A student cannot be enrolled in both a section and a batch');
        }
        const passwordHash = await bcrypt.hash('Password@123', 10);
        const userId = randomUUID();
        const studentId = randomUUID();
        try {
            return await knexConnection.transaction(async (trx) => {
                const [organisation, branch, session, classRecord, section, batch, existingUser, existingEnrollment, role] = await Promise.all([
                trx('organisations').where({ id: orgId }).first('id'),
                trx('branches').where({ id: data.branchId, org_id: orgId }).first('id'),
                trx('academic_sessions_table').where({ id: data.academicSessionId, org_id: orgId }).first('id', 'status'),
                trx('classes').where({ id: data.classId, org_id: orgId }).first('id'),
                data.sectionId
                    ? trx('sections_table').where({ id: data.sectionId, class_id: data.classId, branch_id: data.branchId }).first('id')
                    : Promise.resolve(true),
                data.batchId
                    ? trx('batches_table').where({
                        id: data.batchId, org_id: orgId, branch_id: data.branchId,
                        academic_session_id: data.academicSessionId, class_id: data.classId,
                    }).first('id')
                    : Promise.resolve(true),
                trx('users_table').whereRaw('lower(email_id) = lower(?)', [data.emailId]).first('id'),
                trx('organisation_student_table').where({ org_id: orgId, enrollment_number: data.enrollmentNumber }).first('id'),
                trx('roles_table').where({ role_name: 'student' }).first('id'),
            ]);
            if (!organisation) throw new NotFoundException('Organisation not found');
            if (!branch) throw new NotFoundException('Branch not found for this organisation');
            if (!session) throw new NotFoundException('Academic session not found for this organisation');
            if (session.status !== 1) throw new BadRequestException('Changes can only be made for the active academic session');
            if (!classRecord) throw new NotFoundException('Class not found for this organisation');
            if (data.sectionId && !section) throw new NotFoundException('Section not found for this class and branch');
            if (data.batchId && !batch) throw new NotFoundException('Batch not found for this class, branch, and academic session');
            if (existingUser) throw new ConflictException('A user with this email already exists');
            if (existingEnrollment) throw new ConflictException('Enrollment number already exists in this organisation');
            if (!role) throw new InternalServerErrorException('Student role is missing');

            const [user] = await trx('users_table').insert({
                id: userId,
                first_name: data.firstName,
                middle_name: data.middleName ?? null,
                last_name: data.lastName,
                email_id: data.emailId.toLowerCase(),
                password_hash: passwordHash,
                phone_number: data.phoneNumber ?? null,
                org_id: orgId,
                address: data.address ?? null,
            }).returning([
                'id', 'first_name as firstName', 'middle_name as middleName', 'last_name as lastName',
                'email_id as emailId', 'phone_number as phoneNumber', 'org_id as orgId', 'address',
                'created_at as createdAt', 'updated_at as updatedAt',
            ]);

            await trx('user_roles_table').insert({ id: randomUUID(), user_id: userId, role_id: role.id, org_id: orgId });
            if (data.guardianName?.trim() && data.guardianContact?.trim()) {
                const guardianId = randomUUID();
                const [firstName, ...lastName] = data.guardianName.trim().split(/\s+/);
                await trx('users_table').insert({ id: guardianId, first_name: firstName, last_name: lastName.join(' '),
                    org_id: orgId, phone_number: data.guardianContact.trim() });
                await trx('student_guardian_table').insert({ id: randomUUID(), student_user_id: userId,
                    guardian_user_id: guardianId, relation_type: 'Guardian' });
            }
            const placement = {
                id: studentId,
                academic_session_id: data.academicSessionId,
                org_id: orgId,
                branch_id: data.branchId,
                user_id: userId,
                class_id: data.classId,
                section_id: data.sectionId ?? null,
                batch_id: data.batchId ?? null,
                enrollment_date: data.enrollmentDate,
            };
            const [student] = await trx('organisation_student_table').insert({
                ...placement,
                enrollment_number: data.enrollmentNumber,
            }).returning([
                'id', 'academic_session_id as academicSessionId', 'org_id as orgId',
                'branch_id as branchId', 'user_id as userId', 'class_id as classId',
                'section_id as sectionId', 'batch_id as batchId', 'enrollment_number as enrollmentNumber',
                'enrollment_date as enrollmentDate', 'status', 'created_at as createdAt', 'updated_at as updatedAt',
            ]);
                await trx('student_enrollment').insert({ ...placement, is_active: true });
                return { user, student };
            });
        } catch (error: unknown) {
            rethrowIfDatabaseUnavailable(error);
            if (error instanceof HttpException) throw error;
            if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: unknown }).code === '23505') {
                throw new ConflictException('Student or user record already exists');
            }
            throw new InternalServerErrorException('Unable to add student to organisation; all changes were rolled back');
        }
    }

    private assertValidSubjectTimeSlot(startTime: string | null, endTime: string | null): void {
        if (startTime && endTime && startTime.padEnd(8, ':00') >= endTime.padEnd(8, ':00')) {
            throw new BadRequestException('Subject start time must be earlier than end time');
        }
    }

    private async assertActiveBranchTeacher(
        orgId: string,
        branchId: string,
        teacherUserId: string,
        db: Knex | Knex.Transaction = knexConnection,
    ): Promise<void> {
        const teacher = await db('organisation_staff_table as st')
            .join('user_roles_table as ur', function () {
                this.on('ur.user_id', 'st.user_id').andOn('ur.org_id', 'st.org_id');
            })
            .join('roles_table as r', 'r.id', 'ur.role_id')
            .where({
                'st.org_id': orgId,
                'st.user_id': teacherUserId,
                'st.status': 1,
                'ur.branch_id': branchId,
                'ur.is_active': true,
                'ur.is_deleted': false,
                'r.role_name': 'teacher',
            })
            .first('st.user_id')
            .forShare();
        if (!teacher) throw new BadRequestException('Choose an active teacher assigned to this branch');
    }

    async findSectionSubjectMappingById(
        orgId: string, branchId: string, academicSessionId: string, id: string,
    ): Promise<{ id: string; sectionId: string; startTime: string | null; endTime: string | null } | undefined> {
        return knexConnection('section_subjects_table as ss')
            .join('sections_table as s', 's.id', 'ss.section_id')
            .join('classes as c', 's.class_id', 'c.id')
            .where({
                'ss.id': id,
                'ss.academic_session_id': academicSessionId,
                's.branch_id': branchId,
                'c.org_id': orgId,
            })
            .first('ss.id', 'ss.section_id as sectionId', 'ss.start_time as startTime', 'ss.end_time as endTime');
    }

    async findBatchSubjectMappingById(
        orgId: string, branchId: string, academicSessionId: string, id: string,
    ): Promise<{ id: string; batchId: string; startTime: string | null; endTime: string | null } | undefined> {
        return knexConnection('batch_subjects_table as bs')
            .join('batches_table as b', 'b.id', 'bs.batch_id')
            .where({
                'bs.id': id,
                'bs.academic_session_id': academicSessionId,
                'b.org_id': orgId,
                'b.branch_id': branchId,
                'b.academic_session_id': academicSessionId,
            })
            .first('bs.id', 'bs.batch_id as batchId', 'bs.start_time as startTime', 'bs.end_time as endTime');
    }

    private queryGroupSubjects<T>(
        table: 'section_subjects_table' | 'batch_subjects_table',
        groupColumn: 'section_id' | 'batch_id',
        orgId: string,
        academicSessionId: string,
        groupId: string,
    ): Promise<T[]> {
        return knexConnection(`${table} as gs`)
            .join('subjects_table as s', 's.id', 'gs.subject_id')
            .leftJoin('users_table as u', function () {
                this.on('u.id', 'gs.teacher_user_id').andOn('u.org_id', 's.organisation_id');
            })
            .where({
                [`gs.${groupColumn}`]: groupId,
                'gs.academic_session_id': academicSessionId,
                's.organisation_id': orgId,
            })
            .select(
                'gs.id',
                's.id as subjectId',
                's.organisation_id as orgId',
                's.subject_name as subjectName',
                's.subject_code as subjectCode',
                's.description',
                's.status',
                'gs.teacher_user_id as teacherUserId',
                'u.first_name as teacherFirstName',
                'u.last_name as teacherLastName',
                'gs.start_time as startTime',
                'gs.end_time as endTime',
                'gs.created_at as createdAt',
                'gs.updated_at as updatedAt',
            )
            .orderBy('s.subject_name');
    }

    async listSectionSubjects(orgId: string, branchId: string, academicSessionId: string, sectionId: string): Promise<SectionSubjectDto[]> {
        const [, rows] = await Promise.all([
            this.findClassSectionById(sectionId, orgId, branchId),
            this.queryGroupSubjects<SectionSubjectDto>('section_subjects_table', 'section_id', orgId, academicSessionId, sectionId),
        ]);
        return rows;
    }

    async createSectionSubjectMapping(data: CreateSectionSubjectMappingDto): Promise<SectionSubjectMappingDto> {
        return this.saveSectionSubjectMapping(data.orgId, data.branchId, data.academicSessionId, data);
    }

    async updateSectionSubjectMapping(
        orgId: string, branchId: string, academicSessionId: string, id: string, data: UpdateSectionSubjectMappingDto,
    ): Promise<SectionSubjectMappingDto> {
        return this.saveSectionSubjectMapping(orgId, branchId, academicSessionId, data, id);
    }

    private async saveSectionSubjectMapping(
        orgId: string, branchId: string, academicSessionId: string, data: UpdateSectionSubjectMappingDto, id?: string,
    ): Promise<SectionSubjectMappingDto> {
        try {
            return await knexConnection.transaction(async (trx) => {
                const sections = trx('sections_table as s').join('classes as c', 's.class_id', 'c.id')
                    .where({ 's.branch_id': branchId, 'c.org_id': orgId }).select('s.id');
                const [session, current] = await Promise.all([
                    trx('academic_sessions_table').where({ id: academicSessionId, org_id: orgId }).first('status').forShare(),
                    id
                        ? trx('section_subjects_table').where({ id, academic_session_id: academicSessionId })
                            .whereIn('section_id', sections.clone()).first('section_id', 'subject_id', 'teacher_user_id', 'start_time', 'end_time').forUpdate()
                        : Promise.resolve(undefined),
                ]);
                if (!session) throw new NotFoundException('Academic session not found for this organisation');
                if (session.status !== 1) throw new BadRequestException('Choose the active academic session');
                if (id && !current) throw new NotFoundException('Section subject mapping not found in this branch and session');

                const sectionId = data.sectionId ?? current?.section_id;
                const subjectId = data.subjectId ?? current?.subject_id;
                const [sectionMatch, subject] = await Promise.all([
                    sections.where('s.id', sectionId).first().forShare(),
                    trx('branch_subjects_table as bs').join('subjects_table as s', 's.id', 'bs.subject_id')
                        .where({ 'bs.branch_id': branchId, 'bs.subject_id': subjectId, 's.organisation_id': orgId }).first('s.id').forShare(),
                    data.teacherUserId !== undefined && data.teacherUserId !== null
                        ? this.assertActiveBranchTeacher(orgId, branchId, data.teacherUserId, trx)
                        : Promise.resolve(),
                ]);
                if (!sectionMatch) {
                    throw new NotFoundException('Section not found for this branch');
                }
                if (!subject) throw new BadRequestException('Choose a subject assigned to this branch');

                const teacherUserId = data.teacherUserId !== undefined
                    ? data.teacherUserId
                    : (current?.teacher_user_id ?? null);
                const startTime = data.startTime !== undefined ? data.startTime : (current?.start_time ?? null);
                const endTime = data.endTime !== undefined ? data.endTime : (current?.end_time ?? null);
                this.assertValidSubjectTimeSlot(startTime, endTime);

                const values = {
                    section_id: sectionId,
                    subject_id: subjectId,
                    teacher_user_id: teacherUserId,
                    start_time: startTime,
                    end_time: endTime,
                };
                const mappings = trx('section_subjects_table');
                const write = id ? mappings.where({ id }).update({ ...values, updated_at: trx.fn.now() })
                    : mappings.insert({ ...values, id: randomUUID(), academic_session_id: academicSessionId });
                const [mapping] = await write.returning(['id', 'section_id as sectionId', 'subject_id as subjectId',
                    'academic_session_id as academicSessionId', 'teacher_user_id as teacherUserId',
                    'start_time as startTime', 'end_time as endTime',
                    'created_at as createdAt', 'updated_at as updatedAt']);
                return { ...mapping, orgId, branchId };
            });
        } catch (error: unknown) {
            if (typeof error === 'object' && error !== null && 'constraint' in error && error.constraint === 'section_subject_session_unique') {
                throw new ConflictException('This subject is already assigned to the section for this academic session');
            }
            throw error;
        }
    }

    async listBatchSubjects(orgId: string, branchId: string, academicSessionId: string, batchId: string): Promise<BatchSubjectDto[]> {
        const [, batch, rows] = await Promise.all([
            this.validateSessionScope(orgId, branchId, academicSessionId, false),
            knexConnection('batches_table')
                .where({ id: batchId, org_id: orgId, branch_id: branchId, academic_session_id: academicSessionId })
                .first('id'),
            this.queryGroupSubjects<BatchSubjectDto>('batch_subjects_table', 'batch_id', orgId, academicSessionId, batchId),
        ]);
        if (!batch) throw new NotFoundException('Batch not found for this organisation, branch, and academic session');
        return rows;
    }

    async createBatchSubjectMapping(data: CreateBatchSubjectMappingDto): Promise<BatchSubjectMappingDto> {
        const [, subject, batch] = await Promise.all([
            this.validateSessionScope(data.orgId, data.branchId, data.academicSessionId, true),
            knexConnection('subjects_table').where({ id: data.subjectId, organisation_id: data.orgId }).first('id'),
            knexConnection('batches_table')
                .where({ id: data.batchId, org_id: data.orgId, branch_id: data.branchId, academic_session_id: data.academicSessionId })
                .first('id'),
        ]);
        if (!subject) throw new NotFoundException('Subject not found for this organisation');
        if (!batch) throw new NotFoundException('Batch not found for this organisation, branch, and academic session');
        const startTime = data.startTime ?? null;
        const endTime = data.endTime ?? null;
        this.assertValidSubjectTimeSlot(startTime, endTime);
        const [mapping] = await knexConnection('batch_subjects_table')
            .insert({
                id: randomUUID(), batch_id: data.batchId, subject_id: data.subjectId,
                academic_session_id: data.academicSessionId, teacher_user_id: null,
                start_time: startTime, end_time: endTime,
            })
            .returning(['id', 'batch_id as batchId', 'subject_id as subjectId', 'academic_session_id as academicSessionId',
                'teacher_user_id as teacherUserId', 'start_time as startTime', 'end_time as endTime',
                'created_at as createdAt', 'updated_at as updatedAt']);
        return { ...mapping, orgId: data.orgId, branchId: data.branchId };
    }

    async updateBatchSubjectMapping(
        orgId: string, branchId: string, academicSessionId: string, id: string,
        data: UpdateBatchSubjectMappingDto,
    ): Promise<BatchSubjectMappingDto> {
        const [, current] = await Promise.all([
            this.validateSessionScope(orgId, branchId, academicSessionId, true),
            knexConnection('batch_subjects_table as bs')
                .join('batches_table as b', 'bs.batch_id', 'b.id')
                .where({ 'bs.id': id, 'bs.academic_session_id': academicSessionId, 'b.org_id': orgId, 'b.branch_id': branchId, 'b.academic_session_id': academicSessionId })
                .first('bs.batch_id as batchId', 'bs.subject_id as subjectId', 'bs.teacher_user_id as teacherUserId',
                    'bs.start_time as startTime', 'bs.end_time as endTime'),
        ]);
        if (!current) throw new NotFoundException('Batch subject mapping not found in this context');
        const batchId = data.batchId ?? current.batchId;
        const subjectId = data.subjectId ?? current.subjectId;
        const [subject, batch] = await Promise.all([
            knexConnection('subjects_table').where({ id: subjectId, organisation_id: orgId }).first('id'),
            knexConnection('batches_table').where({
                id: batchId, org_id: orgId, branch_id: branchId, academic_session_id: academicSessionId,
            }).first('id'),
            data.teacherUserId !== undefined && data.teacherUserId !== null
                ? this.assertActiveBranchTeacher(orgId, branchId, data.teacherUserId)
                : Promise.resolve(),
        ]);
        if (!subject) throw new NotFoundException('Subject not found for this organisation');
        if (!batch) throw new NotFoundException('Batch not found in this context');

        const teacherUserId = data.teacherUserId !== undefined ? data.teacherUserId : current.teacherUserId;
        const startTime = data.startTime !== undefined ? data.startTime : current.startTime;
        const endTime = data.endTime !== undefined ? data.endTime : current.endTime;
        this.assertValidSubjectTimeSlot(startTime, endTime);

        const cols = [
            'id', 'batch_id as batchId', 'subject_id as subjectId',
            'academic_session_id as academicSessionId', 'teacher_user_id as teacherUserId',
            'start_time as startTime', 'end_time as endTime',
            'created_at as createdAt', 'updated_at as updatedAt',
        ];
        if (
            data.batchId !== undefined || data.subjectId !== undefined || data.teacherUserId !== undefined
            || data.startTime !== undefined || data.endTime !== undefined
        ) {
            const [mapping] = await knexConnection('batch_subjects_table').where({ id }).update({
                batch_id: batchId,
                subject_id: subjectId,
                teacher_user_id: teacherUserId,
                start_time: startTime,
                end_time: endTime,
                updated_at: knexConnection.fn.now(),
            }).returning(cols);
            return { ...mapping, orgId, branchId };
        }
        const mapping = await knexConnection('batch_subjects_table').where({ id }).first(cols);
        return { ...mapping, orgId, branchId };
    }

    private async validateClassSubjectMapping(
        data: CreateClassSubjectMappingDto,
        db: Knex | Knex.Transaction = knexConnection,
    ): Promise<void> {
        if (Boolean(data.sectionId) === Boolean(data.batchId)) throw new BadRequestException('Select exactly one section or batch');
        if (data.classStartTime.padEnd(8, ':00') >= data.classEndTime.padEnd(8, ':00')) throw new BadRequestException('class end time must be after start time');
        const [branch, classRecord, subject, group] = await Promise.all([
            db('branches').where({ id: data.branchId, org_id: data.orgId }).first('id'),
            db('classes').where({ id: data.classId, org_id: data.orgId }).first('id'),
            db('subjects_table').where({ id: data.subjectId, organisation_id: data.orgId }).first('id'),
            data.sectionId
                ? db('sections_table').where({ id: data.sectionId, class_id: data.classId, branch_id: data.branchId }).first('id')
                : db('batches_table').where({ id: data.batchId, org_id: data.orgId, class_id: data.classId, branch_id: data.branchId }).first('id'),
        ]);
        if (!branch) throw new NotFoundException('Branch not found for this organisation');
        if (!classRecord) throw new NotFoundException('Class not found for this organisation');
        if (!subject) throw new NotFoundException('Subject not found for this organisation');
        if (!group) throw new NotFoundException('Section or batch not found for this class and branch');
    }

    async createClassSubjectMapping(data: CreateClassSubjectMappingDto): Promise<ClassSubjectMappingDto> {
        await this.validateClassSubjectMapping(data);
        const [mapping] = await knexConnection('class_subjects_table')
            .insert({
                id: randomUUID(), org_id: data.orgId, branch_id: data.branchId,
                class_id: data.classId, subject_id: data.subjectId,
                section_id: data.sectionId ?? null, batch_id: data.batchId ?? null,
                class_start_time: data.classStartTime, class_end_time: data.classEndTime,
                is_active: data.isActive ?? true,
            })
            .returning(classSubjectColumns);
        return mapping;
    }

    async updateClassSubjectMapping(
        orgId: string,
        id: string,
        data: UpdateClassSubjectMappingDto,
        actorBranchId?: string,
    ): Promise<ClassSubjectMappingDto> {
        return knexConnection.transaction(async (trx) => {
            const current = await trx('class_subjects_table').where({ id, org_id: orgId }).first(classSubjectColumns).forUpdate();
            if (!current) throw new NotFoundException('Class subject mapping not found for this organisation');
            if (actorBranchId && current.branchId !== actorBranchId) {
                throw new ForbiddenException('You do not have access to this branch');
            }
            const nextBranchId = data.branchId ?? current.branchId;
            if (actorBranchId && nextBranchId !== actorBranchId) {
                throw new ForbiddenException('You do not have access to this branch');
            }
            const updated: CreateClassSubjectMappingDto = {
                orgId,
                branchId: nextBranchId,
                classId: data.classId ?? current.classId,
                sectionId: data.sectionId === undefined ? current.sectionId : data.sectionId,
                batchId: data.batchId === undefined ? current.batchId : data.batchId,
                subjectId: data.subjectId ?? current.subjectId,
                classStartTime: data.classStartTime ?? current.classStartTime,
                classEndTime: data.classEndTime ?? current.classEndTime,
                isActive: data.isActive ?? current.isActive,
            };
            await this.validateClassSubjectMapping(updated, trx);
            const [mapping] = await trx('class_subjects_table').where({ id, org_id: orgId }).update({
                branch_id: updated.branchId, class_id: updated.classId,
                section_id: updated.sectionId ?? null, batch_id: updated.batchId ?? null,
                subject_id: updated.subjectId, class_start_time: updated.classStartTime, class_end_time: updated.classEndTime,
                is_active: updated.isActive,
            }).returning(classSubjectColumns);
            return mapping;
        });
    }

    async createSubject(data: CreateSubjectDto): Promise<SubjectDto> {
        const organisation = await knexConnection('organisations').where({ id: data.orgId }).first('id');
        if (!organisation) throw new NotFoundException('Organisation not found');
        const [subject] = await knexConnection('subjects_table')
            .insert({
                id: randomUUID(), organisation_id: data.orgId, subject_name: data.subjectName,
                subject_code: data.subjectCode, description: data.description ?? null,
            })
            .returning(subjectColumns);
        return subject;
    }

    async updateSubject(orgId: string, id: string, data: UpdateSubjectDto): Promise<SubjectDto> {
        const changes: Record<string, unknown> = {};
        if (data.subjectName !== undefined) changes.subject_name = data.subjectName;
        if (data.subjectCode !== undefined) changes.subject_code = data.subjectCode;
        if (data.description !== undefined) changes.description = data.description;
        if (!Object.keys(changes).length) return this.findSubjectById(orgId, id);
        changes.updated_at = knexConnection.fn.now();
        const [subject] = await knexConnection('subjects_table')
            .where({ id, organisation_id: orgId })
            .update(changes)
            .returning(subjectColumns);
        if (!subject) throw new NotFoundException('Subject not found for this organisation');
        return subject;
    }

    async assignBranchSubject(orgId: string, branchId: string, subjectId: string): Promise<void> {
        await knexConnection.transaction(async (trx) => {
            const [branch, subject] = await Promise.all([
                trx('branches').where({ id: branchId, org_id: orgId }).first('id').forShare(),
                trx('subjects_table').where({ id: subjectId, organisation_id: orgId }).first('id').forShare(),
            ]);
            if (!branch) throw new NotFoundException('Branch not found for this organisation');
            if (!subject) throw new NotFoundException('Subject not found for this organisation');
            await trx('branch_subjects_table').insert({ id: randomUUID(), branch_id: branchId, subject_id: subjectId })
                .onConflict(['branch_id', 'subject_id']).ignore();
        });
    }

    async findSubjectListByOrgId(orgId: string, branchId?: string): Promise<SubjectDto[]> {
        const subjectCols = branchId
            ? [
                's.id', 's.organisation_id as orgId', 's.subject_name as subjectName',
                's.subject_code as subjectCode', 's.description', 's.status',
                's.created_at as createdAt', 's.updated_at as updatedAt',
            ]
            : subjectColumns;
        const [organisation, subjects] = await Promise.all([
            knexConnection('organisations').where({ id: orgId }).first('id'),
            knexConnection('subjects_table as s')
                .where({ 's.organisation_id': orgId })
                .modify((query) => {
                    if (branchId) {
                        query.join('branch_subjects_table as bs', 'bs.subject_id', 's.id')
                            .where('bs.branch_id', branchId);
                    }
                })
                .select(subjectCols)
                .orderBy('s.subject_name', 'asc'),
        ]);
        if (!organisation) throw new NotFoundException('Organisation not found');
        return subjects;
    }

    async findSubjectById(orgId: string, id: string): Promise<SubjectDto> {
        const subject = await knexConnection('subjects_table')
            .where({ id, organisation_id: orgId })
            .select(subjectColumns)
            .first();
        if (!subject) throw new NotFoundException('Subject not found for this organisation');
        return subject;
    }

    private assertValidSessionDates(startDate: string | Date, endDate: string | Date): void {
        const start = new Date(startDate).getTime();
        const end = new Date(endDate).getTime();
        if (Number.isNaN(start) || Number.isNaN(end) || end < start) {
            throw new BadRequestException('Academic session end date must be on or after start date');
        }
    }

    async createOrgAcademicSession(data: CreateOrgAcademicSessionDto): Promise<OrgAcademicSessionDto> {
        const organisation = await knexConnection('organisations').where({ id: data.orgId }).first('id');
        if (!organisation) throw new NotFoundException('Organisation not found');
        this.assertValidSessionDates(data.startDate, data.endDate);
        const status = data.status ?? 1;
        return knexConnection.transaction(async (trx) => {
            if (status === 1) {
                await trx('academic_sessions_table')
                    .where({ org_id: data.orgId, status: 1 })
                    .update({ status: 0, updated_at: knexConnection.fn.now() });
            }
            const [session] = await trx('academic_sessions_table')
                .insert({
                    id: randomUUID(), org_id: data.orgId, session_name: data.sessionName ?? null,
                    start_date: data.startDate, end_date: data.endDate, status,
                })
                .returning(academicSessionColumns);
            return session;
        });
    }

    async updateOrgAcademicSession(
        orgId: string,
        id: string,
        data: UpdateOrgAcademicSessionDto,
    ): Promise<OrgAcademicSessionDto> {
        const existing = await knexConnection('academic_sessions_table')
            .where({ id, org_id: orgId })
            .first('id', 'start_date', 'end_date');
        if (!existing) throw new NotFoundException('Academic session not found for this organisation');
        if (data.startDate !== undefined || data.endDate !== undefined) {
            this.assertValidSessionDates(data.startDate ?? existing.start_date, data.endDate ?? existing.end_date);
        }
        const changes: Record<string, unknown> = {};
        if (data.sessionName !== undefined) changes.session_name = data.sessionName;
        if (data.startDate !== undefined) changes.start_date = data.startDate;
        if (data.endDate !== undefined) changes.end_date = data.endDate;
        if (data.status !== undefined) changes.status = data.status;
        if (!Object.keys(changes).length) return this.findOrgAcademicSessionById(orgId, id);
        changes.updated_at = knexConnection.fn.now();
        return knexConnection.transaction(async (trx) => {
            if (data.status === 1) {
                await trx('academic_sessions_table')
                    .where({ org_id: orgId, status: 1 })
                    .whereNot({ id })
                    .update({ status: 0, updated_at: knexConnection.fn.now() });
            }
            const [session] = await trx('academic_sessions_table')
                .where({ id, org_id: orgId })
                .update(changes)
                .returning(academicSessionColumns);
            return session;
        });
    }

    async findOrgAcademicSessionList(orgId: string): Promise<OrgAcademicSessionDto[]> {
        const [organisation, sessions] = await Promise.all([
            knexConnection('organisations').where({ id: orgId }).first('id'),
            knexConnection('academic_sessions_table')
                .where({ org_id: orgId })
                .select(academicSessionColumns)
                .orderBy([{ column: 'status', order: 'desc' }, { column: 'start_date', order: 'desc' }]),
        ]);
        if (!organisation) throw new NotFoundException('Organisation not found');
        return sessions;
    }

    async findOrgAcademicSessionById(orgId: string, id: string): Promise<OrgAcademicSessionDto> {
        const session = await knexConnection('academic_sessions_table')
            .where({ id, org_id: orgId })
            .select(academicSessionColumns)
            .first();
        if (!session) throw new NotFoundException('Academic session not found for this organisation');
        return session;
    }

    private assertValidBatchDates(startDate: string | Date, endDate: string | Date): void {
        const start = new Date(startDate).getTime();
        const end = new Date(endDate).getTime();
        if (Number.isNaN(start) || Number.isNaN(end) || end < start) {
            throw new BadRequestException('Batch end date must be on or after start date');
        }
    }

    async createClassBatch(data: CreateClassBatchDto): Promise<ClassBatchDto> {
        this.assertValidBatchDates(data.startDate, data.endDate);
        const [{ organisation, branch }, classRecord] = await Promise.all([
            this.validateSessionScope(data.orgId, data.branchId, data.academicSessionId, true),
            this.branchClassesQuery(data.orgId, data.branchId).where({ id: data.classId }).first('id'),
        ]);
        if (organisation.type !== OrganisationType.COACHING || branch.type !== OrganisationType.COACHING) {
            throw new BadRequestException('Batches can only be created for coaching organisations');
        }
        if (!classRecord) throw new NotFoundException('Class not found for this branch');
        const [batch] = await knexConnection('batches_table')
            .insert({
                id: randomUUID(), org_id: data.orgId, branch_id: data.branchId,
                academic_session_id: data.academicSessionId, class_id: data.classId,
                batch_code: data.batchCode, batch_name: data.batchName ?? null,
                daily_start_time: data.dailyStartTime ?? null, daily_end_time: data.dailyEndTime ?? null,
                start_date: data.startDate, end_date: data.endDate, capacity: data.capacity,
            })
            .returning(classBatchColumns);
        return batch;
    }

    async updateClassBatch(
        id: string,
        orgId: string,
        branchId: string,
        academicSessionId: string,
        data: UpdateClassBatchDto,
    ): Promise<ClassBatchDto> {
        const [, existing] = await Promise.all([
            this.validateSessionScope(orgId, branchId, academicSessionId, true),
            knexConnection('batches_table')
                .where({ id, org_id: orgId, branch_id: branchId, academic_session_id: academicSessionId })
                .first('id', 'start_date', 'end_date'),
        ]);
        if (!existing) throw new NotFoundException('Class batch not found for this organisation, branch, and academic session');
        if (data.startDate !== undefined || data.endDate !== undefined) {
            this.assertValidBatchDates(data.startDate ?? existing.start_date, data.endDate ?? existing.end_date);
        }
        const changes: Record<string, unknown> = {};
        if (data.batchCode !== undefined) changes.batch_code = data.batchCode;
        if (data.batchName !== undefined) changes.batch_name = data.batchName;
        if (data.dailyStartTime !== undefined) changes.daily_start_time = data.dailyStartTime;
        if (data.dailyEndTime !== undefined) changes.daily_end_time = data.dailyEndTime;
        if (data.startDate !== undefined) changes.start_date = data.startDate;
        if (data.endDate !== undefined) changes.end_date = data.endDate;
        if (data.capacity !== undefined) changes.capacity = data.capacity;
        if (Object.keys(changes).length) {
            changes.updated_at = knexConnection.fn.now();
            const [batch] = await knexConnection('batches_table')
                .where({ id, org_id: orgId, branch_id: branchId, academic_session_id: academicSessionId })
                .update(changes)
                .returning(classBatchColumns);
            return batch;
        }
        return this.findClassBatchById(id, orgId, branchId, academicSessionId);
    }

    async findClassBatchById(id: string, orgId: string, branchId: string, academicSessionId: string): Promise<ClassBatchDto> {
        const batch = await knexConnection('batches_table')
            .where({ id, org_id: orgId, branch_id: branchId, academic_session_id: academicSessionId })
            .select(classBatchColumns)
            .first();
        if (!batch) throw new NotFoundException('Class batch not found for this organisation, branch, and academic session');
        return batch;
    }

    async findClassBatchList(orgId: string, branchId: string, academicSessionId: string, classId?: string): Promise<ClassBatchDto[]> {
        const [, batches] = await Promise.all([
            this.validateSessionScope(orgId, branchId, academicSessionId),
            knexConnection('batches_table')
                .where({ org_id: orgId, branch_id: branchId, academic_session_id: academicSessionId })
                .modify((query) => { if (classId) query.where('class_id', classId); })
                .select(classBatchColumns)
                .orderBy('created_at', 'desc'),
        ]);
        return batches;
    }

    private async validateSessionScope(
        orgId: string,
        branchId: string,
        academicSessionId: string,
        requireActiveSession = false,
    ): Promise<{ organisation: { id: string; type: number }; branch: { id: string; type: number } }> {
        const [organisation, branch, academicSession] = await Promise.all([
            knexConnection('organisations').where({ id: orgId }).first('id', 'type'),
            knexConnection('branches').where({ id: branchId, org_id: orgId }).first('id', 'type'),
            knexConnection('academic_sessions_table').where({ id: academicSessionId, org_id: orgId }).first('id', 'status'),
        ]);
        if (!organisation) throw new NotFoundException('Organisation not found');
        if (!branch) throw new NotFoundException('Branch not found for this organisation');
        if (!academicSession) throw new NotFoundException('Academic session not found for this organisation');
        if (requireActiveSession && academicSession.status !== 1) {
            throw new BadRequestException('Changes can only be made for the active academic session');
        }
        return { organisation, branch };
    }

    async createClassSection(data: CreateClassSectionDto): Promise<ClassSectionDto> {
        const [branch, classRecord] = await Promise.all([
            knexConnection('branches').where({ id: data.branchId, org_id: data.orgId }).first('id', 'type'),
            this.branchClassesQuery(data.orgId, data.branchId).where({ id: data.classId }).first('id'),
        ]);
        if (!branch) throw new NotFoundException('Branch not found for this organisation');
        if (branch.type !== OrganisationType.SCHOOL) throw new BadRequestException('Sections are available for school branches');
        if (!classRecord) throw new NotFoundException('Class not found for this branch');
        const [section] = await knexConnection('sections_table')
            .insert({
                id: randomUUID(), class_id: data.classId, branch_id: data.branchId,
                section_code: data.sectionCode,
                capacity: data.capacity, daily_start_time: data.dailyStartTime ?? null,
                daily_end_time: data.dailyEndTime ?? null,
            })
            .returning(['id', 'class_id as classId', 'branch_id as branchId',
                'section_code as sectionCode', 'capacity', 'daily_start_time as dailyStartTime', 'daily_end_time as dailyEndTime',
                'status', 'created_at as createdAt', 'updated_at as updatedAt']);
        return { ...section, orgId: data.orgId };
    }

    async updateClassSection(
        id: string,
        orgId: string,
        branchId: string,
        data: UpdateClassSectionDto,
    ): Promise<ClassSectionDto> {
        const changes: Record<string, unknown> = {};
        if (data.sectionCode !== undefined) changes.section_code = data.sectionCode;
        if (data.capacity !== undefined) changes.capacity = data.capacity;
        if (data.dailyStartTime !== undefined) changes.daily_start_time = data.dailyStartTime;
        if (data.dailyEndTime !== undefined) changes.daily_end_time = data.dailyEndTime;
        if (!Object.keys(changes).length) {
            return this.findClassSectionById(id, orgId, branchId);
        }
        changes.updated_at = knexConnection.fn.now();
        const [section] = await knexConnection('sections_table')
            .where({ id, branch_id: branchId })
            .whereExists(knexConnection('classes as c').whereRaw('c.id = sections_table.class_id').andWhere('c.org_id', orgId))
            .update(changes)
            .returning(['id', 'branch_id as branchId', 'class_id as classId',
                'section_code as sectionCode', 'capacity', 'daily_start_time as dailyStartTime',
                'daily_end_time as dailyEndTime', 'status', 'created_at as createdAt', 'updated_at as updatedAt']);
        if (!section) throw new NotFoundException('Class section not found for this organisation and branch');
        return { ...section, orgId };
    }

    async findClassSectionById(id: string, orgId: string, branchId: string): Promise<ClassSectionDto> {
        const section = await knexConnection('sections_table as s')
            .join('classes as c', 's.class_id', 'c.id')
            .where({ 's.id': id, 's.branch_id': branchId, 'c.org_id': orgId })
            .select(classSectionColumns)
            .first();
        if (!section) throw new NotFoundException('Class section not found for this organisation and branch');
        return section;
    }

    async findClassSectionList(orgId: string, branchId: string, classId?: string): Promise<ClassSectionDto[]> {
        return knexConnection('sections_table as s')
            .join('classes as c', 's.class_id', 'c.id')
            .where({ 'c.org_id': orgId, 's.branch_id': branchId })
            .modify((query) => { if (classId) query.where('s.class_id', classId); })
            .select(classSectionColumns)
            .orderBy('s.created_at', 'desc');
    }

    async createClass(data: CreateClassDto): Promise<ClassDto> {
        const organisation = await knexConnection('organisations').where({ id: data.orgId }).first('id');
        if (!organisation) throw new NotFoundException('Organisation not found');
        const [createdClass] = await knexConnection('classes')
            .insert({
                id: randomUUID(), org_id: data.orgId, class_name: data.className,
                class_code: data.classCode, description: data.description ?? null,
            })
            .returning(classColumns);
        return createdClass;
    }

    async createBranchClass(orgId: string, branchId: string, data: Omit<CreateClassDto, 'orgId'>): Promise<ClassDto> {
        const branch = await knexConnection('branches').where({ id: branchId, org_id: orgId }).first('id');
        if (!branch) throw new NotFoundException('Branch not found for this organisation');
        return knexConnection.transaction(async (trx) => {
            const [created] = await trx('classes').insert({
                id: randomUUID(), org_id: orgId, class_name: data.className,
                class_code: data.classCode, description: data.description ?? null,
            }).returning(classColumns);
            await trx('branch_classes_table').insert({ id: randomUUID(), org_id: orgId, branch_id: branchId, class_id: created.id });
            return created;
        });
    }

    async updateBranchClass(
        orgId: string,
        branchId: string,
        id: string,
        data: UpdateClassDto,
        isBranchManager = false,
    ): Promise<ClassDto> {
        const mapping = await knexConnection('branch_classes_table').where({ org_id: orgId, branch_id: branchId, class_id: id }).first('id');
        if (!mapping) throw new NotFoundException('Class not found for this branch');
        if (isBranchManager) {
            const [otherMapping, otherSection, otherBatch] = await Promise.all([
                knexConnection('branch_classes_table')
                    .where({ org_id: orgId, class_id: id })
                    .whereNot('branch_id', branchId)
                    .first('id'),
                knexConnection('sections_table')
                    .where({ class_id: id })
                    .whereNot('branch_id', branchId)
                    .first('id'),
                knexConnection('batches_table')
                    .where({ org_id: orgId, class_id: id })
                    .whereNot('branch_id', branchId)
                    .first('id'),
            ]);
            if (otherMapping || otherSection || otherBatch) {
                throw new ForbiddenException('Shared classes can only be edited by an organisation administrator');
            }
        }
        const changes: Record<string, unknown> = {};
        if (data.className !== undefined) changes.class_name = data.className;
        if (data.classCode !== undefined) changes.class_code = data.classCode;
        if (data.description !== undefined) changes.description = data.description;
        if (Object.keys(changes).length) {
            changes.updated_at = knexConnection.fn.now();
            const [updated] = await knexConnection('classes').where({ id, org_id: orgId }).update(changes).returning(classColumns);
            return updated;
        }
        return this.findClassById(orgId, id);
    }

    async updateClass(orgId: string, id: string, data: UpdateClassDto): Promise<ClassDto> {
        const changes: Record<string, unknown> = {};
        if (data.className !== undefined) changes.class_name = data.className;
        if (data.classCode !== undefined) changes.class_code = data.classCode;
        if (data.description !== undefined) changes.description = data.description;
        if (Object.keys(changes).length === 0) return this.findClassById(orgId, id);
        changes.updated_at = knexConnection.fn.now();
        const [updatedClass] = await knexConnection('classes').where({ id, org_id: orgId }).update(changes).returning(classColumns);
        if (!updatedClass) throw new NotFoundException('Class not found for this organisation');
        return updatedClass;
    }

    async findClassById(orgId: string, id: string): Promise<ClassDto> {
        const foundClass = await knexConnection('classes').where({ id, org_id: orgId }).select(classColumns).first();
        if (!foundClass) throw new NotFoundException('Class not found for this organisation');
        return foundClass;
    }

    async findClassListByOrgId(orgId: string): Promise<ClassDto[]> {
        const [organisation, classes] = await Promise.all([
            knexConnection('organisations').where({ id: orgId }).first('id'),
            knexConnection('classes').where({ org_id: orgId }).select(classColumns).orderBy('created_at', 'desc'),
        ]);
        if (!organisation) throw new NotFoundException('Organisation not found');
        return classes;
    }

    async teachingClasses(orgId: string, branchId: string, userId: string): Promise<TeachingClassDto[]> {
        const sectionAssignments = knexConnection('section_subjects_table as ss')
            .join('sections_table as sec', 'sec.id', 'ss.section_id')
            .join('classes as c', 'c.id', 'sec.class_id')
            .join('subjects_table as sub', 'sub.id', 'ss.subject_id')
            .join('academic_sessions_table as ses', 'ses.id', 'ss.academic_session_id')
            .where({
                'ss.teacher_user_id': userId,
                'sec.branch_id': branchId,
                'c.org_id': orgId,
                'sub.organisation_id': orgId,
                'ses.org_id': orgId,
                'ses.status': 1,
            })
            .select(
                'ss.id',
                'c.id as classId',
                'c.class_name as className',
                'c.class_code as classCode',
                knexConnection.raw(`'section' as "groupType"`),
                'sec.id as groupId',
                'sec.section_code as groupName',
                'sec.section_code as groupCode',
                'sub.id as subjectId',
                'sub.subject_name as subjectName',
                'sub.subject_code as subjectCode',
                'ses.id as academicSessionId',
                'ses.session_name as sessionName',
                'ss.start_time as startTime',
                'ss.end_time as endTime',
            );

        const batchAssignments = knexConnection('batch_subjects_table as bs')
            .join('batches_table as b', 'b.id', 'bs.batch_id')
            .join('classes as c', 'c.id', 'b.class_id')
            .join('subjects_table as sub', 'sub.id', 'bs.subject_id')
            .join('academic_sessions_table as ses', 'ses.id', 'bs.academic_session_id')
            .where({
                'bs.teacher_user_id': userId,
                'b.org_id': orgId,
                'b.branch_id': branchId,
                'c.org_id': orgId,
                'sub.organisation_id': orgId,
                'ses.org_id': orgId,
                'ses.status': 1,
            })
            .select(
                'bs.id',
                'c.id as classId',
                'c.class_name as className',
                'c.class_code as classCode',
                knexConnection.raw(`'batch' as "groupType"`),
                'b.id as groupId',
                'b.batch_name as groupName',
                'b.batch_code as groupCode',
                'sub.id as subjectId',
                'sub.subject_name as subjectName',
                'sub.subject_code as subjectCode',
                'ses.id as academicSessionId',
                'ses.session_name as sessionName',
                'bs.start_time as startTime',
                'bs.end_time as endTime',
            );

        const [sections, batches] = await Promise.all([sectionAssignments, batchAssignments]);
        return [...sections, ...batches].sort((a, b) =>
            a.className.localeCompare(b.className)
            || a.groupName.localeCompare(b.groupName)
            || (a.startTime ?? '').localeCompare(b.startTime ?? '')
            || a.subjectName.localeCompare(b.subjectName),
        );
    }

    async findClassListByBranch(orgId: string, branchId: string, classId?: string): Promise<ClassDto[]> {
        const [branch, classes] = await Promise.all([
            knexConnection('branches').where({ id: branchId, org_id: orgId }).first('id'),
            this.branchClassesQuery(orgId, branchId)
                .modify((query) => { if (classId) query.where('id', classId); })
                .select(classColumns)
                .orderBy('created_at', 'desc'),
        ]);
        if (!branch) throw new NotFoundException('Branch not found for this organisation');
        return classes;
    }

    private branchClassesQuery(orgId: string, branchId: string) {
        const mappedClassIds = knexConnection('branch_classes_table').select('class_id').where({ org_id: orgId, branch_id: branchId });
        const sectionClassIds = knexConnection('sections_table')
            .select('class_id')
            .where({ branch_id: branchId });
        const batchClassIds = knexConnection('batches_table')
            .select('class_id')
            .where({ org_id: orgId, branch_id: branchId });

        return knexConnection('classes')
            .where({ org_id: orgId })
            .whereIn('id', mappedClassIds.union(sectionClassIds).union(batchClassIds));
    }

    async createBranch(data: CreateBranchDto): Promise<BranchDto> {
        const organisation = await knexConnection('organisations').where({ id: data.orgId }).first('id');
        if (!organisation) throw new NotFoundException('Organisation not found');
        const [branch] = await knexConnection('branches')
            .insert({
                id: randomUUID(), org_id: data.orgId, branch_name: data.branchName, branch_code: data.branchCode,
                type: data.type, email_id: data.emailId.toLowerCase(), phone_number: data.phoneNumber ?? null,
                images: data.logo ? [data.logo] : [],
                address: data.address ?? null,
            })
            .returning(branchColumns);
        return branch;
    }

    async updateBranch(id: string, data: UpdateBranchDto): Promise<BranchDto> {
        const changes: Record<string, unknown> = {};
        if (data.branchName !== undefined) changes.branch_name = data.branchName;
        if (data.branchCode !== undefined) changes.branch_code = data.branchCode;
        if (data.type !== undefined) changes.type = data.type;
        if (data.emailId !== undefined) changes.email_id = data.emailId.toLowerCase();
        if (data.phoneNumber !== undefined) changes.phone_number = data.phoneNumber;
        if (data.logo !== undefined) changes.images = data.logo ? [data.logo] : [];
        if (data.address !== undefined) changes.address = data.address;
        if (Object.keys(changes).length === 0) return this.findBranchById(id);
        changes.updated_at = knexConnection.fn.now();
        const [branch] = await knexConnection('branches').where({ id }).update(changes).returning(branchColumns);
        if (!branch) throw new NotFoundException('Branch not found');
        return branch;
    }

    async findBranchById(id: string): Promise<BranchDto> {
        const branch = await knexConnection('branches').where({ id }).select(branchColumns).first();
        if (!branch) throw new NotFoundException('Branch not found');
        return branch;
    }

    async findBranchListByOrgId(orgId: string): Promise<BranchDto[]> {
        const [organisation, branches] = await Promise.all([
            knexConnection('organisations').where({ id: orgId }).first('id'),
            knexConnection('branches').where({ org_id: orgId }).select(branchColumns).orderBy('created_at', 'desc'),
        ]);
        if (!organisation) throw new NotFoundException('Organisation not found');
        return branches;
    }

    private organisationStaffBaseQuery(orgId: string) {
        return knexConnection('organisation_staff_table as s')
            .join('users_table as u', function () {
                this.on('s.user_id', 'u.id').andOn('s.org_id', 'u.org_id');
            })
            .where('s.org_id', orgId)
            .whereNot('s.status', 2);
    }

    private organisationStaffCountQuery(orgId: string, branchId?: string) {
        return this.organisationStaffBaseQuery(orgId).modify((query) => {
            if (branchId) {
                query.whereExists(
                    knexConnection('user_roles_table as ur_scope')
                        .where({ 'ur_scope.org_id': orgId, 'ur_scope.branch_id': branchId, 'ur_scope.is_deleted': false })
                        .andWhereRaw('ur_scope.user_id = s.user_id')
                        .select(1),
                );
            }
        });
    }

    private organisationStaffQuery(orgId: string, branchId?: string) {
        return this.organisationStaffBaseQuery(orgId)
            .modify(query => {
                if (branchId) {
                    const roles = knexConnection('user_roles_table').where({ org_id: orgId, branch_id: branchId, is_deleted: false })
                        .distinctOn('user_id').select('org_id', 'user_id', 'branch_id', 'is_active')
                        .orderBy('user_id').orderBy('is_active', 'desc');
                    query.join(roles.as('m'), function () {
                        this.on('m.org_id', 's.org_id').andOn('m.user_id', 's.user_id');
                    });
                }
            })
            .select(
                's.id', 's.user_id as userId', 'u.first_name as firstName', 'u.last_name as lastName',
                'u.email_id as emailId', 'u.phone_number as phoneNumber', branchId ? 'm.branch_id as branchId' : 's.branch_id as branchId',
                's.designation', branchId ? 'm.is_active as status' : 's.status',
            );
    }

    async findOrganisationStaff(orgId: string, branchId?: string): Promise<OrganisationStaffDto[]> {
        const rows = await this.organisationStaffQuery(orgId, branchId).orderBy('u.first_name');
        return rows.map((row: OrganisationStaffDto) => ({ ...row, status: Number(row.status) }));
    }

    async findOrganisationStaffPage(orgId: string, { branchId, roleId, page, pageSize }: StaffPageQueryDto): Promise<OrganisationStaffPageDto> {
        const studentRoles = knexConnection('user_roles_table as ur')
            .join('roles_table as r', 'r.id', 'ur.role_id')
            .where('ur.user_id', knexConnection.ref('s.user_id'))
            .where('r.role_name', 'student')
            .where((scope) => scope.where('ur.org_id', orgId).orWhereNull('ur.org_id'));
        const staff = this.organisationStaffQuery(orgId, branchId).whereNotExists(studentRoles);
        const staffCount = this.organisationStaffCountQuery(orgId, branchId).whereNotExists(studentRoles);
        if (roleId) {
            const usersWithRole = knexConnection('user_roles_table as ur')
                .join('roles_table as r', 'r.id', 'ur.role_id')
                .where('ur.user_id', knexConnection.ref('s.user_id'))
                .where({ 'ur.org_id': orgId, 'r.id': roleId, 'r.role_type': RoleType.BRANCH_LEVEL })
                .modify(query => { if (branchId) query.where('ur.branch_id', branchId); })
                .select(1);
            staff.whereExists(usersWithRole);
            staffCount.whereExists(usersWithRole);
        }
        const [count, items] = await Promise.all([
            staffCount.count('* as total').first(),
            staff.orderBy(['u.first_name', 'u.last_name', 's.id']).limit(pageSize).offset((page - 1) * pageSize),
        ]);
        return { items: items.map((row: OrganisationStaffDto) => ({ ...row, status: Number(row.status) })), total: Number(count?.total ?? 0), page, pageSize };
    }

    async addOrganisationStaff(data: AddOrganisationStaffDto & { orgId: string }): Promise<OrganisationStaffDto> {
        if (!data.firstName?.trim() || !data.lastName?.trim() || !data.designation?.trim() || !data.emailId?.trim() || !data.joiningDate) {
            throw new BadRequestException('First name, last name, email, designation, and joining date are required');
        }
        return knexConnection.transaction(async (trx) => {
            const [branch, role, existingUser] = await Promise.all([
                trx('branches').where({ id: data.branchId, org_id: data.orgId }).first('id'),
                trx('roles_table').where({ id: data.roleId, role_type: RoleType.BRANCH_LEVEL }).whereNot('role_name', 'student').first('id'),
                trx('users_table').whereRaw('lower(email_id) = lower(?)', [data.emailId])
                    .first('id', 'org_id as orgId', 'first_name as firstName', 'last_name as lastName', 'email_id as emailId', 'phone_number as phoneNumber'),
            ]);
            if (!branch) throw new NotFoundException('Branch not found for this organisation');
            if (!role) throw new BadRequestException('Select a valid branch-level role');
            let user = existingUser;
            if (user && user.orgId !== data.orgId) throw new ConflictException('A user with this email already exists outside this organisation');
            if (!user) {
                const [createdUser] = await trx('users_table').insert({
                    id: randomUUID(), first_name: data.firstName, last_name: data.lastName,
                    email_id: data.emailId.toLowerCase(), password_hash: await bcrypt.hash('Password@123', 10),
                    phone_number: data.phoneNumber ?? null, org_id: data.orgId,
                }).returning(['id', 'org_id as orgId', 'first_name as firstName', 'last_name as lastName', 'email_id as emailId', 'phone_number as phoneNumber']);
                user = createdUser;
            }
            const person = { org_id: data.orgId, user_id: user.id };
            const scope = { ...person, branch_id: data.branchId };
            await trx('organisation_staff_table').insert({
                id: randomUUID(), ...scope, designation: data.designation,
                joining_date: data.joiningDate, status: 1,
            }).onConflict(['org_id', 'user_id']).ignore();
            const [profile, membership] = await Promise.all([
                trx('organisation_staff_table').where(person).forUpdate().first('id', 'status', 'designation'),
                trx('user_roles_table').where(scope).orderBy('is_active', 'desc').first('is_active'),
            ]);
            if (profile.status !== 1) throw new ConflictException('Staff profile is inactive');
            if (membership && !membership.is_active) throw new ConflictException('Branch membership is inactive');
            await trx('user_roles_table').insert({ id: randomUUID(), ...scope, role_id: role.id }).onConflict().ignore();
            return {
                id: profile.id,
                userId: user.id,
                firstName: user.firstName,
                lastName: user.lastName,
                emailId: user.emailId,
                phoneNumber: user.phoneNumber,
                branchId: data.branchId,
                designation: profile.designation,
                status: 1,
            };
        });
    }

    async updateOrganisationStaff(data: UpdateOrganisationStaffDto & { orgId: string }, managerBranchId?: string): Promise<OrganisationStaffDto> {
        if (data.status !== undefined && (![0, 1, 2].includes(data.status) || !Number.isInteger(data.status))) {
            throw new BadRequestException('Staff status must be INACTIVE (0), ACTIVE (1), or DELETED (2)');
        }
        if (data.designation !== undefined && typeof data.designation !== 'string') {
            throw new BadRequestException('Designation must be a string');
        }
        return knexConnection.transaction(async (trx) => {
            const { orgId, staffId } = data;
            const [existing, targetBranch] = await Promise.all([
                trx('organisation_staff_table')
                    .where({ id: staffId, org_id: orgId })
                    .forUpdate().first('id', 'user_id', 'status'),
                !managerBranchId && data.branchId
                    ? trx('branches').where({ id: data.branchId, org_id: orgId }).first('id')
                    : Promise.resolve(true),
            ]);
            if (!existing) throw new NotFoundException('Staff member not found for this organisation');
            if (managerBranchId) {
                if (data.designation !== undefined || (data.branchId !== undefined && data.branchId !== managerBranchId)) {
                    throw new ForbiddenException('Shared employment changes require organisation authority');
                }
                const scope = { org_id: orgId, user_id: existing.user_id, branch_id: managerBranchId };
                const staff = await this.organisationStaffQuery(orgId, managerBranchId).transacting(trx).where('s.id', staffId).first();
                if (!staff) throw new ForbiddenException('You do not have access to this staff member');
                if (data.status !== undefined) await trx('user_roles_table').where(scope)
                    .update({ is_active: data.status === 1, is_deleted: data.status === 2 });
                return { ...staff, status: data.status ?? Number(staff.status) };
            }
            if (data.branchId && !targetBranch) {
                throw new NotFoundException('Branch not found for this organisation');
            }
            const changes: Record<string, unknown> = {};
            if (data.status !== undefined) changes.status = data.status;
            if (data.designation !== undefined) changes.designation = data.designation;
            if (data.branchId !== undefined) changes.branch_id = data.branchId;
            if (Object.keys(changes).length) {
                changes.updated_at = trx.fn.now();
                await trx('organisation_staff_table').where({ id: staffId, org_id: orgId }).update(changes);
            }
            const staff = await trx('organisation_staff_table as s')
                .join('users_table as u', 's.user_id', 'u.id')
                .where({ 's.org_id': orgId, 's.id': staffId })
                .first(
                    's.id', 's.user_id as userId', 'u.first_name as firstName', 'u.last_name as lastName',
                    'u.email_id as emailId', 'u.phone_number as phoneNumber', 's.branch_id as branchId',
                    's.designation', 's.status',
                );
            return staff;
        });
    }

    async getBranchSummary(orgId: string, branchId: string, countsOnly = false) {
        const classes = this.branchClassesQuery(orgId, branchId);
        const [branch, staffCount, studentCount, classData] = await Promise.all([
            knexConnection('branches').where({ id: branchId, org_id: orgId }).select(branchColumns).first(),
            this.organisationStaffCountQuery(orgId, branchId).count('* as count').first(),
            knexConnection('organisation_student_table').where({ org_id: orgId, branch_id: branchId, status: 1 }).countDistinct('user_id as count').first(),
            countsOnly
                ? classes.count('* as count').first().then((row) => ({ classCount: Number(row?.count ?? 0) }))
                : classes.select('id', 'class_name as className', 'class_code as classCode').then((rows) => ({
                    classes: rows.sort((a, b) => a.className.localeCompare(b.className)),
                })),
        ]);
        if (!branch) throw new NotFoundException('Branch not found');
        return { branch, staffCount: Number(staffCount?.count ?? 0), studentCount: Number(studentCount?.count ?? 0), ...classData };
    }

    async createOrg(data: CreateOrganisationDto): Promise<OrganisationDto> {
        const [organisation] = await knexConnection('organisations')
            .insert({
                id: randomUUID(), name: data.name, tagline: data.tagline ?? null, type: data.type,
                email_id: data.emailId.toLowerCase(), phone_number: data.phoneNumber ?? null,
                logo: data.logo ?? null, address: data.address ?? null,
            })
            .returning(organisationColumns);
        return organisation;
    }

    async getOrganisationCounts(orgId: string): Promise<{ branchCount: number; staffCount: number }> {
        const [branches, staff] = await Promise.all([
            knexConnection('branches').where({ org_id: orgId }).count('* as count').first(),
            knexConnection('organisation_staff_table as s')
                .join('users_table as u', 's.user_id', 'u.id')
                .where('s.org_id', orgId)
                .whereNot('s.status', 2)
                .count('* as count').first(),
        ]);
        return { branchCount: Number(branches?.count ?? 0), staffCount: Number(staff?.count ?? 0) };
    }

    async findOrgById(id: string): Promise<OrganisationDto> {
        const organisation = await knexConnection('organisations').where({ id }).select(organisationColumns).first();
        if (!organisation) throw new NotFoundException('Organisation not found');
        return organisation;
    }

    async findOrganisationList(): Promise<OrganisationDto[]> {
        return knexConnection('organisations').select(organisationColumns).orderBy('created_at', 'desc');
    }

    async findOrganisationAdmins(orgId: string): Promise<OrganisationAdminDto[]> {
        return knexConnection('users_table as u')
            .join('user_roles_table as ur', function joinOrganisationRole() {
                this.on('ur.user_id', '=', 'u.id').andOn('ur.org_id', '=', 'u.org_id');
            })
            .join('roles_table as r', 'r.id', 'ur.role_id')
            .where('u.org_id', orgId)
            .andWhere('r.role_name', 'org_admin')
            .distinct('u.id', 'u.first_name as firstName', 'u.last_name as lastName', 'u.email_id as emailId', 'u.phone_number as phoneNumber', 'u.org_id as orgId')
            .orderBy('u.first_name', 'asc');
    }

    async updateOrg(id: string, data: UpdateOrganisationDto): Promise<OrganisationDto> {
        const changes: Record<string, unknown> = {};
        if (data.name !== undefined) changes.name = data.name;
        if (data.tagline !== undefined) changes.tagline = data.tagline;
        if (data.type !== undefined) changes.type = data.type;
        if (data.emailId !== undefined) changes.email_id = data.emailId.toLowerCase();
        if (data.phoneNumber !== undefined) changes.phone_number = data.phoneNumber;
        if (data.logo !== undefined) changes.logo = data.logo;
        if (data.address !== undefined) changes.address = data.address;
        if (Object.keys(changes).length === 0) return this.findOrgById(id);

        changes.updated_at = knexConnection.fn.now();
        const [organisation] = await knexConnection('organisations').where({ id }).update(changes).returning(organisationColumns);
        if (!organisation) throw new NotFoundException('Organisation not found');
        return organisation;
    }

    async getClassSyllabus(
        orgId: string,
        branchId: string,
        classId: string,
        subjectId: string,
        academicSessionId: string,
    ): Promise<ClassSyllabusDto> {
        const rows = await knexConnection('syllabus_table as s')
            .leftJoin('syllabus_topics as t', knexConnection.raw('t.syllabus_id = s.id::text'))
            .where({
                's.org_id': orgId,
                's.branch_id': branchId,
                's.class_id': classId,
                's.subject_id': subjectId,
                's.academic_session_id': academicSessionId,
            })
            .select<{ id: string; topicId: string | null; syllabusId: string | null; topic: string | null; details: string | null }[]>(
                's.id',
                't.id as topicId',
                't.syllabus_id as syllabusId',
                't.topic',
                't.details',
            );

        if (!rows.length) {
            return {
                syllabusId: null,
                orgId,
                branchId,
                classId,
                subjectId,
                academicSessionId,
                topics: [],
            };
        }

        const syllabusId = rows[0].id;
        const topics: SyllabusTopicDto[] = rows
            .filter((row): row is typeof row & { topicId: string; syllabusId: string; topic: string } => row.topicId !== null)
            .map((row) => ({
                id: row.topicId,
                syllabusId: row.syllabusId,
                topic: row.topic,
                details: row.details,
            }));

        return {
            syllabusId,
            orgId,
            branchId,
            classId,
            subjectId,
            academicSessionId,
            topics,
        };
    }

    async setClassSyllabus(
        orgId: string,
        branchId: string,
        classId: string,
        data: SetClassSyllabusDto,
    ): Promise<ClassSyllabusDto> {
        const topicIds = data.topics.flatMap(({ id }) => id ? [id.toLowerCase()] : []);
        if (new Set(topicIds).size !== topicIds.length) {
            throw new BadRequestException('Each topic ID may appear only once');
        }
        return knexConnection.transaction(async (trx) => {
            const [branchClass, subject, session] = await Promise.all([
                // Lock the existing branch-class row even when this is the first syllabus save.
                trx('branch_classes_table as bc')
                    .join('classes as c', 'c.id', 'bc.class_id')
                    .where({ 'bc.branch_id': branchId, 'bc.class_id': classId, 'c.org_id': orgId })
                    .forUpdate('bc')
                    .first('c.id'),
                trx('subjects_table').where({ id: data.subjectId, organisation_id: orgId }).first('id'),
                trx('academic_sessions_table').where({ id: data.academicSessionId, org_id: orgId }).first('id'),
            ]);
            if (!branchClass) throw new NotFoundException('Class not found in this branch');
            if (!subject) throw new NotFoundException('Subject not found in this organisation');
            if (!session) throw new NotFoundException('Academic session not found in this organisation');

            const scope = {
                org_id: orgId,
                branch_id: branchId,
                class_id: classId,
                subject_id: data.subjectId,
                academic_session_id: data.academicSessionId,
            };
            const matches = await trx('syllabus_table').where(scope).limit(2).select<{ id: string }[]>('id');
            if (matches.length > 1) {
                throw new ConflictException('Multiple syllabuses already exist for this class, subject and session');
            }
            const syllabusId = matches[0]?.id ?? randomUUID();
            if (matches.length) {
                await trx('syllabus_table').where({ id: syllabusId }).update({ updated_at: trx.fn.now() });
            } else {
                await trx('syllabus_table').insert({ id: syllabusId, ...scope });
            }

            const existingTopics = await trx('syllabus_topics')
                .where({ syllabus_id: syllabusId })
                .select<{ id: string }[]>('id');
            const existingIds = new Set(existingTopics.map((row) => row.id));
            const keptIds = new Set<string>();
            const toUpdate: Array<{ id: string; topic: string; details: string | null }> = [];
            const toInsert: Array<{ id: string; syllabus_id: string; topic: string; details: string | null }> = [];
            const finalTopics: SyllabusTopicDto[] = [];

            for (const item of data.topics) {
                const topicTitle = item.topic.trim();
                const topicDetails = item.details?.trim() || null;
                const id = item.id?.toLowerCase();
                if (id && existingIds.has(id)) {
                    keptIds.add(id);
                    toUpdate.push({ id, topic: topicTitle, details: topicDetails });
                    finalTopics.push({ id, syllabusId, topic: topicTitle, details: topicDetails });
                } else {
                    const newId = randomUUID();
                    keptIds.add(newId);
                    toInsert.push({ id: newId, syllabus_id: syllabusId, topic: topicTitle, details: topicDetails });
                    finalTopics.push({ id: newId, syllabusId, topic: topicTitle, details: topicDetails });
                }
            }

            if (toUpdate.length > 0) {
                const placeholders = toUpdate.map(() => '(?::uuid, ?::text, ?::text)').join(', ');
                const bindings = toUpdate.flatMap((row) => [row.id, row.topic, row.details]);
                await trx.raw(
                    `UPDATE syllabus_topics AS st
                     SET topic = v.topic, details = v.details
                     FROM (VALUES ${placeholders}) AS v(id, topic, details)
                     WHERE st.id = v.id AND st.syllabus_id = ?`,
                    [...bindings, syllabusId],
                );
            }
            if (toInsert.length > 0) {
                await trx('syllabus_topics').insert(toInsert);
            }

            const removedIds = existingTopics.map((row) => row.id).filter((id) => !keptIds.has(id));
            if (removedIds.length > 0) {
                await trx('batch_section_syllabus')
                    .where({ syllabus_id: syllabusId })
                    .whereIn('syllabus_topic_id', removedIds)
                    .del();
                await trx('syllabus_topics')
                    .where({ syllabus_id: syllabusId })
                    .whereIn('id', removedIds)
                    .del();
            }

            return {
                syllabusId,
                orgId,
                branchId,
                classId,
                subjectId: data.subjectId,
                academicSessionId: data.academicSessionId,
                topics: finalTopics,
            };
        });
    }

    private async resolveTeacherSyllabusContext(
        orgId: string,
        branchId: string,
        classId: string,
        groupType: StudentGroupType,
        groupId: string,
        teacherUserId: string,
        subjectId: string,
        academicSessionId?: string,
        trx?: Knex.Transaction,
    ): Promise<{ academicSessionId: string; groupColumn: 'section_id' | 'batch_id' }> {
        const db = trx ?? knexConnection;
        const isSection = groupType === StudentGroupType.Sections;
        const groupColumn = isSection ? 'section_id' : 'batch_id';

        const [groupRow, activeSession] = await Promise.all([
            db(isSection ? 'sections_table as g' : 'batches_table as g')
                .join('classes as c', 'c.id', 'g.class_id')
                .where({ 'g.id': groupId, 'g.branch_id': branchId, 'g.class_id': classId, 'c.org_id': orgId })
                .first(isSection ? ['g.id'] : ['g.id', 'g.academic_session_id as academicSessionId']),
            !academicSessionId && isSection
                ? db('academic_sessions_table').where({ org_id: orgId, status: 1 }).first('id')
                : Promise.resolve(undefined),
        ]);
        if (!groupRow) {
            throw new NotFoundException('Class group not found in this branch');
        }

        let resolvedSessionId = academicSessionId;
        if (!resolvedSessionId) {
            if (!isSection && groupRow.academicSessionId) {
                resolvedSessionId = groupRow.academicSessionId;
            } else {
                const sessionRow = activeSession ?? await db('academic_sessions_table')
                    .where({ org_id: orgId, status: 1 })
                    .first('id');
                if (!sessionRow) {
                    throw new BadRequestException('No active academic session found');
                }
                resolvedSessionId = sessionRow.id;
            }
        }

        const assignment = await db(isSection ? 'section_subjects_table' : 'batch_subjects_table')
            .where({
                [groupColumn]: groupId,
                subject_id: subjectId,
                academic_session_id: resolvedSessionId,
                teacher_user_id: teacherUserId,
            })
            .first('id');
        if (!assignment) {
            throw new ForbiddenException('You are not assigned to teach this subject in this group');
        }

        return { academicSessionId: resolvedSessionId!, groupColumn };
    }

    async getTeacherSyllabus(
        orgId: string,
        branchId: string,
        classId: string,
        groupType: StudentGroupType,
        groupId: string,
        teacherUserId: string,
        subjectId: string,
        academicSessionId?: string,
    ): Promise<TeacherSyllabusDto> {
        const { academicSessionId: resolvedSessionId, groupColumn } = await this.resolveTeacherSyllabusContext(
            orgId,
            branchId,
            classId,
            groupType,
            groupId,
            teacherUserId,
            subjectId,
            academicSessionId,
        );

        const syllabus = await knexConnection('syllabus_table')
            .where({
                org_id: orgId,
                branch_id: branchId,
                class_id: classId,
                subject_id: subjectId,
                academic_session_id: resolvedSessionId,
            })
            .first('id');

        if (!syllabus) {
            return {
                syllabusId: null,
                classId,
                subjectId,
                academicSessionId: resolvedSessionId,
                topics: [],
            };
        }

        const topics = await knexConnection('syllabus_topics as t')
            .leftJoin('batch_section_syllabus as bss', function joinTeacherProgress() {
                this.on(knexConnection.raw('bss.syllabus_topic_id = t.id::text'))
                    .andOnVal('bss.syllabus_id', '=', syllabus.id)
                    .andOnVal(`bss.${groupColumn}`, '=', groupId);
            })
            .where('t.syllabus_id', syllabus.id)
            .select<TeacherSyllabusTopicDto[]>(
                't.id',
                't.syllabus_id as syllabusId',
                't.topic',
                't.details',
                'bss.id as progressId',
                'bss.study_material as studyMaterial',
                knexConnection.raw("to_char(bss.started_on, 'YYYY-MM-DD') as \"startedOn\""),
                knexConnection.raw("to_char(bss.covered_on, 'YYYY-MM-DD') as \"coveredOn\""),
                'bss.teacher_user_id as teacherUserId',
            );

        return {
            syllabusId: syllabus.id,
            classId,
            subjectId,
            academicSessionId: resolvedSessionId,
            topics,
        };
    }

    startTeacherSyllabusTopic(
        orgId: string, branchId: string, classId: string, groupType: StudentGroupType,
        groupId: string, topicId: string, teacherUserId: string, data: TeacherSyllabusTopicActionDto,
    ): Promise<TeacherSyllabusTopicDto> {
        return this.updateTeacherSyllabusTopicStatus('start', orgId, branchId, classId, groupType, groupId, topicId, teacherUserId, data);
    }

    completeTeacherSyllabusTopic(
        orgId: string, branchId: string, classId: string, groupType: StudentGroupType,
        groupId: string, topicId: string, teacherUserId: string, data: TeacherSyllabusTopicActionDto,
    ): Promise<TeacherSyllabusTopicDto> {
        return this.updateTeacherSyllabusTopicStatus('complete', orgId, branchId, classId, groupType, groupId, topicId, teacherUserId, data);
    }

    private async updateTeacherSyllabusTopicStatus(
        action: 'start' | 'complete',
        orgId: string,
        branchId: string,
        classId: string,
        groupType: StudentGroupType,
        groupId: string,
        topicId: string,
        teacherUserId: string,
        data: TeacherSyllabusTopicActionDto,
    ): Promise<TeacherSyllabusTopicDto> {
        return knexConnection.transaction(async (trx) => {
            const { academicSessionId, groupColumn } = await this.resolveTeacherSyllabusContext(
                orgId, branchId, classId, groupType, groupId, teacherUserId, data.subjectId, data.academicSessionId, trx,
            );

            const topicRow = await trx('syllabus_table as s')
                .join('syllabus_topics as t', trx.raw('t.syllabus_id = s.id::text'))
                .where({
                    's.org_id': orgId,
                    's.branch_id': branchId,
                    's.class_id': classId,
                    's.subject_id': data.subjectId,
                    's.academic_session_id': academicSessionId,
                    't.id': topicId,
                })
                .first('t.id', 't.syllabus_id as syllabusId', 't.topic', 't.details');
            if (!topicRow) {
                throw new NotFoundException('Syllabus topic not found');
            }

            const existing = await trx('batch_section_syllabus')
                .where({
                    syllabus_id: topicRow.syllabusId,
                    syllabus_topic_id: topicId,
                    [groupColumn]: groupId,
                })
                .forUpdate()
                .first('id', 'study_material', 'started_on', 'covered_on');

            const today = new Date().toISOString().slice(0, 10);
            let progressId: string;
            let startedOn: string;
            let coveredOn: string | null = null;
            let studyMaterial = data.studyMaterial ?? null;

            if (action === 'start') {
                if (existing?.started_on) {
                    throw new BadRequestException('Topic has already been started');
                }
                progressId = existing?.id ?? randomUUID();
                startedOn = today;
                if (existing) {
                    await trx('batch_section_syllabus')
                        .where({ id: existing.id })
                        .update({
                            teacher_user_id: teacherUserId,
                            started_on: today,
                            ...(data.studyMaterial !== undefined ? { study_material: data.studyMaterial } : {}),
                        });
                    studyMaterial = data.studyMaterial !== undefined ? data.studyMaterial : (existing.study_material ?? null);
                } else {
                    await trx('batch_section_syllabus').insert({
                        id: progressId,
                        syllabus_id: topicRow.syllabusId,
                        syllabus_topic_id: topicId,
                        [groupColumn]: groupId,
                        teacher_user_id: teacherUserId,
                        study_material: data.studyMaterial ?? null,
                        started_on: today,
                        covered_on: null,
                    });
                }
            } else {
                if (!existing || !existing.started_on) {
                    throw new BadRequestException('Topic must be started before marking as complete');
                }
                if (existing.covered_on) {
                    throw new BadRequestException('Topic is already marked as complete');
                }
                progressId = existing.id;
                coveredOn = today;
                studyMaterial = (data.studyMaterial !== undefined ? data.studyMaterial : existing.study_material) ?? null;
                startedOn = existing.started_on instanceof Date
                    ? existing.started_on.toISOString().slice(0, 10)
                    : String(existing.started_on).slice(0, 10);
                await trx('batch_section_syllabus')
                    .where({ id: existing.id })
                    .update({
                        teacher_user_id: teacherUserId,
                        covered_on: today,
                        ...(data.studyMaterial !== undefined ? { study_material: data.studyMaterial } : {}),
                    });
            }

            return {
                id: topicRow.id,
                syllabusId: topicRow.syllabusId,
                topic: topicRow.topic,
                details: topicRow.details ?? null,
                progressId,
                studyMaterial,
                startedOn,
                coveredOn,
                teacherUserId,
            };
        });
    }

    async getStudentDashboard(orgId: string, branchId: string, userId: string): Promise<StudentDashboardDto> {
        const [enrollment, organisation, branch, activeAcademicSession, orgPage] = await Promise.all([
            knexConnection('organisation_student_table')
                .where({ user_id: userId, org_id: orgId, branch_id: branchId, status: 1 })
                .first('id'),
            knexConnection('organisations').where({ id: orgId }).select(organisationColumns).first(),
            knexConnection('branches').where({ id: branchId, org_id: orgId }).select(branchColumns).first(),
            knexConnection('academic_sessions_table')
                .where({ org_id: orgId, status: 1 })
                .orderBy('start_date', 'desc')
                .select(academicSessionColumns)
                .first(),
            knexConnection('org_page_table')
                .where({ org_id: orgId, status: 1 })
                .first<{ stub: string }>('stub'),
        ]);
        if (!enrollment) {
            throw new ForbiddenException('Student enrollment not found for this branch');
        }
        if (!organisation) throw new NotFoundException('Organisation not found');
        if (!branch) throw new NotFoundException('Branch not found');

        return {
            organisation,
            branch,
            activeAcademicSession: activeAcademicSession ?? null,
            orgPageStub: orgPage?.stub ?? null,
        };
    }

    async getStudentClasses(orgId: string, branchId: string, userId: string): Promise<StudentClassesResponseDto> {
        const activeAcademicSession = await knexConnection('academic_sessions_table')
            .where({ org_id: orgId, status: 1 })
            .orderBy('start_date', 'desc')
            .select(academicSessionColumns)
            .first();

        const rawEnrollments = await knexConnection('organisation_student_table as ost')
            .join('classes as c', 'c.id', 'ost.class_id')
            .leftJoin('sections_table as sec', 'sec.id', 'ost.section_id')
            .leftJoin('batches_table as b', 'b.id', 'ost.batch_id')
            .where({
                'ost.user_id': userId,
                'ost.org_id': orgId,
                'ost.branch_id': branchId,
                'ost.status': 1,
                'c.org_id': orgId,
            })
            .modify((qb) => {
                if (activeAcademicSession) {
                    qb.where('ost.academic_session_id', activeAcademicSession.id);
                }
            })
            .select<{
                orgStudentId: string;
                enrollmentNumber: string;
                enrollmentDate: string;
                classId: string;
                className: string;
                classCode: string;
                sectionId: string | null;
                sectionCode: string | null;
                batchId: string | null;
                batchName: string | null;
                batchCode: string | null;
            }[]>(
                'ost.id as orgStudentId',
                'ost.enrollment_number as enrollmentNumber',
                knexConnection.raw("to_char(ost.enrollment_date, 'YYYY-MM-DD') as \"enrollmentDate\""),
                'c.id as classId',
                'c.class_name as className',
                'c.class_code as classCode',
                'ost.section_id as sectionId',
                'sec.section_code as sectionCode',
                'ost.batch_id as batchId',
                'b.batch_name as batchName',
                'b.batch_code as batchCode',
            );

        if (rawEnrollments.length === 0) {
            const anyEnrollment = await knexConnection('organisation_student_table')
                .where({ user_id: userId, org_id: orgId, branch_id: branchId, status: 1 })
                .first('id');
            if (!anyEnrollment) {
                throw new ForbiddenException('Student enrollment not found for this branch');
            }
            return {
                activeAcademicSession: activeAcademicSession ?? null,
                enrollments: [],
                subjects: [],
            };
        }

        const enrollments: StudentEnrollmentInfoDto[] = [];
        const subjects: StudentSubjectDto[] = [];
        const sectionIds = new Set<string>();
        const batchIds = new Set<string>();
        const normalizedRows: Array<{
            row: (typeof rawEnrollments)[number];
            isSection: boolean;
            groupType: 'sections' | 'batches';
            groupId: string;
            groupName: string;
            groupCode: string | null;
        }> = [];

        for (const row of rawEnrollments) {
            const isSection = Boolean(row.sectionId);
            const groupType: 'sections' | 'batches' = isSection ? 'sections' : 'batches';
            const groupId = row.sectionId ?? row.batchId;
            if (!groupId) continue;

            const groupName = isSection ? (row.sectionCode ?? 'Section') : (row.batchName || row.batchCode || 'Batch');
            const groupCode = (isSection ? row.sectionCode : row.batchCode) ?? null;

            enrollments.push({
                orgStudentId: row.orgStudentId,
                enrollmentNumber: row.enrollmentNumber,
                enrollmentDate: row.enrollmentDate,
                classId: row.classId,
                className: row.className,
                classCode: row.classCode,
                groupType,
                groupId,
                groupName,
                groupCode,
            });
            normalizedRows.push({ row, isSection, groupType, groupId, groupName, groupCode });
            if (isSection) sectionIds.add(groupId);
            else batchIds.add(groupId);
        }

        if (activeAcademicSession && (sectionIds.size > 0 || batchIds.size > 0)) {
            const sessionId = activeAcademicSession.id;
            const fetchSubjects = (isSection: boolean, ids: string[]) => {
                if (ids.length === 0) return Promise.resolve([]);
                const mappingTable = isSection ? 'section_subjects_table as m' : 'batch_subjects_table as m';
                const groupCol = isSection ? 'm.section_id' : 'm.batch_id';
                return knexConnection(mappingTable)
                    .join('subjects_table as sub', 'sub.id', 'm.subject_id')
                    .leftJoin('users_table as u', function () {
                        this.on('u.id', 'm.teacher_user_id').andOn('u.org_id', 'sub.organisation_id');
                    })
                    .whereIn(groupCol, ids)
                    .where({
                        'm.academic_session_id': sessionId,
                        'sub.organisation_id': orgId,
                        'sub.status': 1,
                    })
                    .orderBy('sub.subject_name')
                    .select<{
                        groupId: string;
                        id: string;
                        subjectId: string;
                        subjectName: string;
                        subjectCode: string;
                        teacherUserId: string | null;
                        teacherFirstName: string | null;
                        teacherLastName: string | null;
                        teacherEmail: string | null;
                        startTime: string | null;
                        endTime: string | null;
                    }[]>(
                        `${groupCol} as groupId`,
                        'm.id',
                        'sub.id as subjectId',
                        'sub.subject_name as subjectName',
                        'sub.subject_code as subjectCode',
                        'm.teacher_user_id as teacherUserId',
                        'u.first_name as teacherFirstName',
                        'u.last_name as teacherLastName',
                        'u.email_id as teacherEmail',
                        'm.start_time as startTime',
                        'm.end_time as endTime',
                    );
            };

            const [sectionSubjects, batchSubjects] = await Promise.all([
                fetchSubjects(true, [...sectionIds]),
                fetchSubjects(false, [...batchIds]),
            ]);

            const groupByMap = (list: Awaited<ReturnType<typeof fetchSubjects>>) => {
                const map = new Map<string, Omit<typeof list[number], 'groupId'>[]>();
                for (const { groupId, ...sub } of list) {
                    const arr = map.get(groupId);
                    if (arr) arr.push(sub);
                    else map.set(groupId, [sub]);
                }
                return map;
            };
            const sectionMap = groupByMap(sectionSubjects);
            const batchMap = groupByMap(batchSubjects);

            for (const { row, isSection, groupType, groupId, groupName, groupCode } of normalizedRows) {
                const groupSubjects = (isSection ? sectionMap : batchMap).get(groupId) ?? [];
                for (const sub of groupSubjects) {
                    subjects.push({
                        ...sub,
                        orgStudentId: row.orgStudentId,
                        classId: row.classId,
                        className: row.className,
                        classCode: row.classCode,
                        groupType,
                        groupId,
                        groupName,
                        groupCode,
                    });
                }
            }
        }

        return {
            activeAcademicSession: activeAcademicSession ?? null,
            enrollments,
            subjects,
        };
    }

    async getStudentSubjectSyllabus(
        orgId: string,
        branchId: string,
        userId: string,
        groupType: StudentGroupType,
        groupId: string,
        subjectId: string,
    ): Promise<TeacherSyllabusDto> {
        const groupColumn = groupType === StudentGroupType.Sections ? 'section_id' : 'batch_id';
        const activeAcademicSession = await knexConnection('academic_sessions_table')
            .where({ org_id: orgId, status: 1 })
            .orderBy('start_date', 'desc')
            .first('id');
        if (!activeAcademicSession) {
            throw new NotFoundException('No active academic session found');
        }

        const mappingTable = groupType === StudentGroupType.Sections ? 'section_subjects_table' : 'batch_subjects_table';
        const [enrollment, mapping] = await Promise.all([
            knexConnection('organisation_student_table')
                .where({
                    user_id: userId,
                    org_id: orgId,
                    branch_id: branchId,
                    [groupColumn]: groupId,
                    academic_session_id: activeAcademicSession.id,
                    status: 1,
                })
                .first<{ id: string; class_id: string }>('id', 'class_id'),
            knexConnection(mappingTable)
                .where({
                    [groupColumn]: groupId,
                    subject_id: subjectId,
                    academic_session_id: activeAcademicSession.id,
                })
                .first('id'),
        ]);
        if (!enrollment) {
            throw new ForbiddenException('Student is not enrolled in this class group for the current session');
        }
        if (!mapping) {
            throw new NotFoundException('Subject is not mapped to your section or batch for the current session');
        }

        const rows = await knexConnection('syllabus_table as s')
            .leftJoin('syllabus_topics as t', knexConnection.raw('t.syllabus_id = s.id::text'))
            .leftJoin('batch_section_syllabus as bss', function joinStudentSyllabusProgress() {
                this.on(knexConnection.raw('bss.syllabus_topic_id = t.id::text'))
                    .andOn(knexConnection.raw('bss.syllabus_id = s.id::text'))
                    .andOnVal(`bss.${groupColumn}`, '=', groupId);
            })
            .where({
                's.org_id': orgId,
                's.branch_id': branchId,
                's.class_id': enrollment.class_id,
                's.subject_id': subjectId,
                's.academic_session_id': activeAcademicSession.id,
            })
            .select<(TeacherSyllabusTopicDto & { syllabusRecordId: string })[]>(
                's.id as syllabusRecordId',
                't.id',
                't.syllabus_id as syllabusId',
                't.topic',
                't.details',
                'bss.id as progressId',
                'bss.study_material as studyMaterial',
                knexConnection.raw("to_char(bss.started_on, 'YYYY-MM-DD') as \"startedOn\""),
                knexConnection.raw("to_char(bss.covered_on, 'YYYY-MM-DD') as \"coveredOn\""),
                'bss.teacher_user_id as teacherUserId',
            );

        if (!rows.length) {
            return {
                syllabusId: null,
                classId: enrollment.class_id,
                subjectId,
                academicSessionId: activeAcademicSession.id,
                topics: [],
            };
        }

        const syllabusId = rows[0].syllabusRecordId;
        const topics: TeacherSyllabusTopicDto[] = rows
            .filter((row) => row.id !== null)
            .map((row) => ({
                id: row.id,
                syllabusId: row.syllabusId,
                topic: row.topic,
                details: row.details,
                progressId: row.progressId,
                studyMaterial: row.studyMaterial,
                startedOn: row.startedOn,
                coveredOn: row.coveredOn,
                teacherUserId: row.teacherUserId,
            }));

        return {
            syllabusId,
            classId: enrollment.class_id,
            subjectId,
            academicSessionId: activeAcademicSession.id,
            topics,
        };
    }

    async getStudentOwnAttendance(
        orgId: string,
        branchId: string,
        userId: string,
        groupType: StudentGroupType,
        groupId: string,
        range: AttendanceRangeDto,
    ): Promise<StudentAttendanceHistory> {
        const groupColumn = groupType === StudentGroupType.Sections ? 'section_id' : 'batch_id';
        const [student, rows] = await Promise.all([
            knexConnection('organisation_student_table')
                .where({
                    user_id: userId,
                    org_id: orgId,
                    branch_id: branchId,
                    [groupColumn]: groupId,
                    status: 1,
                })
                .first('id'),
            knexConnection('student_attendence_table as a')
                .join('organisation_student_table as s', 's.id', 'a.org_student_id')
                .where({
                    's.user_id': userId,
                    's.org_id': orgId,
                    's.branch_id': branchId,
                    [`s.${groupColumn}`]: groupId,
                    's.status': 1,
                    'a.subject_id': range.subjectId,
                    [`a.${groupColumn}`]: groupId,
                })
                .whereBetween('a.attendence_date', [range.startDate, range.endDate])
                .orderBy('a.attendence_date')
                .select<{ date: string }[]>(knexConnection.raw("to_char(a.attendence_date, 'YYYY-MM-DD') as date")),
        ]);
        if (!student) {
            throw new ForbiddenException('Student is not enrolled in this group');
        }
        return { presentDates: rows.map((row) => row.date) };
    }

    async findActiveOrgPageByOrgId(orgId: string): Promise<OrgPageDto | undefined> {
        const row = await knexConnection('org_page_table')
            .where({ org_id: orgId, status: 1 })
            .first(this.orgPageColumns);
        return row ? plainToInstance(OrgPageDto, row) : undefined;
    }

    async findActiveOrgPageByStub(stub: string): Promise<OrgPageDto | undefined> {
        const row = await knexConnection('org_page_table as p')
            .join('organisations as o', 'o.id', 'p.org_id')
            .where({ 'p.stub': stub, 'p.status': 1, 'o.status': 1 })
            .first(this.orgPageColumns.map((col) => `p.${col}`));
        return row ? plainToInstance(OrgPageDto, row) : undefined;
    }

    async findOrgPublicSummary(orgId: string): Promise<{
        name: string;
        type: number;
        tagline: string | null;
        logo: string | null;
        emailId: string | null;
        phoneNumber: string | null;
    } | undefined> {
        const row = await knexConnection('organisations')
            .where({ id: orgId, status: 1 })
            .first<{
                name: string;
                type: number;
                tagline: string | null;
                logo: string | null;
                emailId: string | null;
                phoneNumber: string | null;
            }>([
                'name',
                'type',
                'tagline',
                knexConnection.raw('COALESCE(images[1], logo) as "logo"'),
                'email_id as emailId',
                'phone_number as phoneNumber',
            ]);
        return row;
    }

    async findActiveBranchesByOrgId(
        orgId: string,
    ): Promise<Array<{
        id: string;
        branchName: string;
        branchCode: string;
        phoneNumber: string | null;
        emailId: string;
        address: Record<string, unknown> | null;
    }>> {
        return knexConnection('branches')
            .where({ org_id: orgId, status: 1 })
            .orderBy('branch_name', 'asc')
            .select([
                'id',
                'branch_name as branchName',
                'branch_code as branchCode',
                'phone_number as phoneNumber',
                'email_id as emailId',
                'address',
            ]);
    }

    async findActivePublicOrgPageStubs(): Promise<Array<{ stub: string; updatedAt: Date }>> {
        return knexConnection('org_page_table as p')
            .join('organisations as o', 'o.id', 'p.org_id')
            .where({ 'p.status': 1, 'o.status': 1 })
            .orderBy('p.updated_at', 'desc')
            .select<Array<{ stub: string; updatedAt: Date }>>([
                'p.stub',
                'p.updated_at as updatedAt',
            ]);
    }

    async createOrgPage(orgId: string, stub: string, data: CreateOrgPageDto): Promise<OrgPageDto> {
        try {
            const [row] = await knexConnection('org_page_table')
                .insert({
                    id: randomUUID(),
                    org_id: orgId,
                    stub,
                    banner_images: JSON.stringify(data.bannerImages ?? []),
                    album_images: JSON.stringify(data.albumImages ?? []),
                    announcements: JSON.stringify(data.announcements ?? []),
                    contact_details: JSON.stringify(data.contactDetails ?? []),
                    social_media: JSON.stringify(data.socialMedia ?? []),
                    content_text: data.contentText ?? null,
                    featuring_faculty: JSON.stringify(data.featuringFaculty ?? []),
                    google_location: data.googleLocation ?? null,
                    branches: JSON.stringify(data.branches ?? []),
                    address: data.address ?? null,
                    primary_color: data.primaryColor ?? null,
                    seo_metadata: data.seoMetadata ? JSON.stringify(data.seoMetadata) : null,
                    status: 1,
                })
                .returning(this.orgPageColumns);
            return plainToInstance(OrgPageDto, row);
        } catch (error: unknown) {
            const pgError = error as { code?: string; constraint?: string };
            if (pgError?.code === '23505') {
                if (pgError.constraint === 'org_page_active_stub_unique') {
                    throw new ConflictException('This organisation page stub URL is already in use');
                }
                throw new ConflictException('An active organisation page already exists for this organisation');
            }
            throw error;
        }
    }

    async updateOrgPage(orgId: string, stub: string | undefined, data: UpdateOrgPageDto): Promise<OrgPageDto> {
        const updatePayload: Record<string, unknown> = {
            updated_at: knexConnection.fn.now(),
        };

        if (stub !== undefined) updatePayload.stub = stub;
        if (data.bannerImages !== undefined) updatePayload.banner_images = JSON.stringify(data.bannerImages);
        if (data.albumImages !== undefined) updatePayload.album_images = JSON.stringify(data.albumImages);
        if (data.announcements !== undefined) updatePayload.announcements = JSON.stringify(data.announcements);
        if (data.contactDetails !== undefined) updatePayload.contact_details = JSON.stringify(data.contactDetails);
        if (data.socialMedia !== undefined) updatePayload.social_media = JSON.stringify(data.socialMedia);
        if (data.contentText !== undefined) updatePayload.content_text = data.contentText;
        if (data.featuringFaculty !== undefined) updatePayload.featuring_faculty = JSON.stringify(data.featuringFaculty);
        if (data.googleLocation !== undefined) updatePayload.google_location = data.googleLocation;
        if (data.branches !== undefined) updatePayload.branches = JSON.stringify(data.branches);
        if (data.address !== undefined) updatePayload.address = data.address;
        if (data.primaryColor !== undefined) updatePayload.primary_color = data.primaryColor;
        if (data.seoMetadata !== undefined) {
            updatePayload.seo_metadata = data.seoMetadata ? JSON.stringify(data.seoMetadata) : null;
        }

        try {
            const [row] = await knexConnection('org_page_table')
                .where({ org_id: orgId, status: 1 })
                .update(updatePayload)
                .returning(this.orgPageColumns);

            if (!row) {
                throw new NotFoundException('Active organisation page not found');
            }
            return plainToInstance(OrgPageDto, row);
        } catch (error: unknown) {
            const pgError = error as { code?: string; constraint?: string };
            if (pgError?.code === '23505' && pgError.constraint === 'org_page_active_stub_unique') {
                throw new ConflictException('This organisation page stub URL is already in use');
            }
            throw error;
        }
    }

    private readonly orgPageColumns = [
        'id',
        'org_id as orgId',
        'stub',
        'banner_images as bannerImages',
        'album_images as albumImages',
        'announcements',
        'contact_details as contactDetails',
        'social_media as socialMedia',
        'content_text as contentText',
        'featuring_faculty as featuringFaculty',
        'google_location as googleLocation',
        'branches',
        'address',
        'primary_color as primaryColor',
        'seo_metadata as seoMetadata',
        'status',
        'created_at as createdAt',
        'updated_at as updatedAt',
    ];

    private mapStudyMaterialRow(
        row: {
            id: string;
            orgId: string;
            branchId: string | null;
            classId: string;
            subjectId: string | null;
            detail: string | null;
            topic: string;
            teacherUserId: string;
            firstName?: string | null;
            lastName?: string | null;
            materialUrl: string;
            materialType: number;
            isActive: boolean;
            aiDocumentId?: string | null;
            createdAt: Date;
            updatedAt: Date;
        },
        actorUid: string,
    ): StudyMaterialItemDto {
        const teacherName = [row.firstName, row.lastName].filter(Boolean).join(' ').trim() || null;
        return plainToInstance(StudyMaterialItemDto, {
            id: row.id,
            orgId: row.orgId,
            branchId: row.branchId,
            classId: row.classId,
            subjectId: row.subjectId,
            detail: row.detail ?? null,
            topic: row.topic,
            teacherUserId: row.teacherUserId,
            teacherName,
            isOwner: row.teacherUserId === actorUid,
            materialType: Number(row.materialType),
            isActive: Boolean(row.isActive),
            aiDocumentId: row.aiDocumentId ?? null,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        });
    }

    async findStudyMaterialsPage(
        orgId: string,
        branchId: string,
        classId: string,
        actorUid: string,
        query: GetStudyMaterialsQueryDto,
        allowedSubjectIds?: Knex.QueryBuilder,
    ): Promise<StudyMaterialPageDto> {
        const { pageSize, scope, isActive, subjectId, materialType, search } = query;

        if (scope === 'others' && isActive === false) {
            return { items: [], total: 0, page: 1, pageSize };
        }

        const base = knexConnection('study_material_table as sm')
            .leftJoin('users_table as u', knexConnection.raw('u.id::text = sm.teacher_user_id'))
            .where({
                'sm.org_id': orgId,
                'sm.branch_id': branchId,
                'sm.class_id': classId,
            });

        if (allowedSubjectIds) {
            base.whereIn('sm.subject_id', allowedSubjectIds);
        }
        if (subjectId) {
            base.andWhere('sm.subject_id', subjectId);
        }
        if (materialType !== undefined) {
            base.andWhere('sm.material_type', materialType);
        }

        if (scope === 'mine') {
            base.andWhere('sm.teacher_user_id', actorUid);
            if (isActive !== undefined) {
                base.andWhere('sm.is_active', isActive);
            }
        } else if (scope === 'others') {
            base.andWhere('sm.teacher_user_id', '!=', actorUid).andWhere('sm.is_active', true);
        } else {
            if (isActive === true) {
                base.andWhere('sm.is_active', true);
            } else if (isActive === false) {
                base.andWhere('sm.teacher_user_id', actorUid).andWhere('sm.is_active', false);
            } else {
                base.andWhere(function applyDefaultVisibility() {
                    this.where('sm.teacher_user_id', actorUid).orWhere('sm.is_active', true);
                });
            }
        }

        if (search?.trim()) {
            const term = `%${search.trim()}%`;
            base.andWhereRaw('sm.topic ILIKE ?', [term]);
        }

        const countRow = await base.clone().count<{ total: string | number }>('sm.id as total').first();
        const total = Number(countRow?.total ?? 0);
        const page = total === 0 ? 1 : Math.min(query.page, Math.ceil(total / pageSize));

        const rows = await base
            .clone()
            .select(
                'sm.id',
                'sm.org_id as orgId',
                'sm.branch_id as branchId',
                'sm.class_id as classId',
                'sm.subject_id as subjectId',
                'sm.detail',
                'sm.topic',
                'sm.teacher_user_id as teacherUserId',
                'u.first_name as firstName',
                'u.last_name as lastName',
                'sm.material_url as materialUrl',
                'sm.material_type as materialType',
                'sm.is_active as isActive',
                'sm.ai_document_id as aiDocumentId',
                'sm.created_at as createdAt',
                'sm.updated_at as updatedAt',
            )
            .orderBy('sm.created_at', 'desc')
            .limit(pageSize)
            .offset((page - 1) * pageSize);

        return {
            items: rows.map((row) => this.mapStudyMaterialRow(row, actorUid)),
            total,
            page,
            pageSize,
        };
    }

    async createStudyMaterial(
        orgId: string,
        branchId: string,
        classId: string,
        actorUid: string,
        data: CreateStudyMaterialDto,
    ): Promise<StudyMaterialItemDto> {
        const branchClass = await knexConnection('branch_classes_table')
            .where({ org_id: orgId, branch_id: branchId, class_id: classId })
            .first('id');
        if (!branchClass) {
            throw new NotFoundException('Class not found in this branch');
        }

        const id = randomUUID();
        await knexConnection('study_material_table').insert({
            id,
            org_id: orgId,
            branch_id: branchId,
            class_id: classId,
            subject_id: data.subjectId ?? null,
            detail: data.detail?.trim() ?? '',
            topic: data.topic.trim(),
            teacher_user_id: actorUid,
            material_url: data.materialUrl.trim(),
            material_type: data.materialType,
            is_active: data.isActive ?? true,
        });

        const row = await knexConnection('study_material_table as sm')
            .leftJoin('users_table as u', knexConnection.raw('u.id::text = sm.teacher_user_id'))
            .where({ 'sm.id': id })
            .first(
                'sm.id',
                'sm.org_id as orgId',
                'sm.branch_id as branchId',
                'sm.class_id as classId',
                'sm.subject_id as subjectId',
                'sm.detail',
                'sm.topic',
                'sm.teacher_user_id as teacherUserId',
                'u.first_name as firstName',
                'u.last_name as lastName',
                'sm.material_url as materialUrl',
                'sm.material_type as materialType',
                'sm.is_active as isActive',
                'sm.ai_document_id as aiDocumentId',
                'sm.created_at as createdAt',
                'sm.updated_at as updatedAt',
            );

        return this.mapStudyMaterialRow(row, actorUid);
    }

    async updateStudyMaterial(
        orgId: string,
        branchId: string,
        classId: string,
        materialId: string,
        actorUid: string,
        data: UpdateStudyMaterialDto,
    ): Promise<StudyMaterialItemDto> {
        const existing = await knexConnection('study_material_table')
            .where({
                id: materialId,
                org_id: orgId,
                branch_id: branchId,
                class_id: classId,
            })
            .first<{ id: string; teacher_user_id: string; material_url: string }>(
                'id',
                'teacher_user_id',
                'material_url',
            );

        if (!existing) {
            throw new NotFoundException('Study material not found');
        }
        if (existing.teacher_user_id !== actorUid) {
            throw new ForbiddenException('You can only update study material that you uploaded');
        }

        const updatePayload: Record<string, unknown> = {
            updated_at: knexConnection.fn.now(),
        };
        if (data.subjectId !== undefined) updatePayload.subject_id = data.subjectId;
        if (data.topic !== undefined) updatePayload.topic = data.topic.trim();
        if (data.detail !== undefined) updatePayload.detail = data.detail.trim();
        if (data.materialUrl !== undefined) {
            const nextUrl = data.materialUrl.trim();
            updatePayload.material_url = nextUrl;
            if (nextUrl !== existing.material_url) {
                updatePayload.ai_document_id = null;
            }
        }
        if (data.materialType !== undefined) updatePayload.material_type = data.materialType;
        if (data.isActive !== undefined) updatePayload.is_active = data.isActive;

        await knexConnection('study_material_table')
            .where({ id: materialId })
            .update(updatePayload);

        const row = await knexConnection('study_material_table as sm')
            .leftJoin('users_table as u', knexConnection.raw('u.id::text = sm.teacher_user_id'))
            .where({ 'sm.id': materialId })
            .first(
                'sm.id',
                'sm.org_id as orgId',
                'sm.branch_id as branchId',
                'sm.class_id as classId',
                'sm.subject_id as subjectId',
                'sm.detail',
                'sm.topic',
                'sm.teacher_user_id as teacherUserId',
                'u.first_name as firstName',
                'u.last_name as lastName',
                'sm.material_url as materialUrl',
                'sm.material_type as materialType',
                'sm.is_active as isActive',
                'sm.ai_document_id as aiDocumentId',
                'sm.created_at as createdAt',
                'sm.updated_at as updatedAt',
            );

        return this.mapStudyMaterialRow(row, actorUid);
    }

    async findStudentSubjectStudyMaterials(
        orgId: string,
        branchId: string,
        userId: string,
        groupType: StudentGroupType,
        groupId: string,
        query: GetStudyMaterialsQueryDto,
    ): Promise<StudyMaterialPageDto> {
        const groupColumn = groupType === StudentGroupType.Sections ? 'section_id' : 'batch_id';
        const activeAcademicSession = await knexConnection('academic_sessions_table')
            .where({ org_id: orgId, status: 1 })
            .orderBy('start_date', 'desc')
            .first('id');
        if (!activeAcademicSession) {
            throw new NotFoundException('No active academic session found');
        }

        const mappingTable = groupType === StudentGroupType.Sections ? 'section_subjects_table' : 'batch_subjects_table';
        const allowedSubjectIds = knexConnection(mappingTable)
            .where({
                [groupColumn]: groupId,
                academic_session_id: activeAcademicSession.id,
            })
            .select(knexConnection.raw('subject_id::text'));
        const [enrollment, mapping] = await Promise.all([
            knexConnection('organisation_student_table')
                .where({
                    user_id: userId,
                    org_id: orgId,
                    branch_id: branchId,
                    [groupColumn]: groupId,
                    academic_session_id: activeAcademicSession.id,
                    status: 1,
                })
                .first<{ id: string; class_id: string }>('id', 'class_id'),
            query.subjectId
                ? allowedSubjectIds.clone().where('subject_id', query.subjectId).first()
                : Promise.resolve({ id: 'skip' }),
        ]);

        if (!enrollment) {
            throw new ForbiddenException('Student is not enrolled in this class group for the current session');
        }
        if (!mapping) {
            throw new NotFoundException('Subject is not mapped to your section or batch for the current session');
        }

        return this.findStudyMaterialsPage(orgId, branchId, enrollment.class_id, userId, {
            ...query,
            scope: 'all',
            isActive: true,
        }, allowedSubjectIds);
    }

    async findTeacherViewableStudyMaterialKey(
        orgId: string,
        branchId: string,
        classId: string,
        materialId: string,
        actorUid: string,
    ): Promise<string> {
        const material = await knexConnection('study_material_table')
            .where({ id: materialId, org_id: orgId, branch_id: branchId, class_id: classId })
            .andWhere(function applyVisibility() {
                this.where('teacher_user_id', actorUid).orWhere('is_active', true);
            })
            .first<{ material_url: string }>('material_url');
        if (!material) throw new NotFoundException('Study material not found');
        return material.material_url;
    }

    async findStudentViewableStudyMaterialKey(
        orgId: string,
        branchId: string,
        userId: string,
        groupType: StudentGroupType,
        groupId: string,
        materialId: string,
    ): Promise<string> {
        const groupColumn = groupType === StudentGroupType.Sections ? 'section_id' : 'batch_id';
        const mappingTable = groupType === StudentGroupType.Sections ? 'section_subjects_table' : 'batch_subjects_table';
        const session = await knexConnection('academic_sessions_table')
            .where({ org_id: orgId, status: 1 })
            .orderBy('start_date', 'desc')
            .first<{ id: string }>('id');
        if (!session) throw new NotFoundException('No active academic session found');

        const material = await knexConnection('study_material_table as sm')
            .join('organisation_student_table as student', knexConnection.raw('student.class_id::text = sm.class_id'))
            .join(`${mappingTable} as mapping`, knexConnection.raw('mapping.subject_id::text = sm.subject_id'))
            .where({
                'sm.id': materialId,
                'sm.org_id': orgId,
                'sm.branch_id': branchId,
                'sm.is_active': true,
                'student.org_id': orgId,
                'student.branch_id': branchId,
                'student.user_id': userId,
                'student.academic_session_id': session.id,
                'student.status': 1,
                [`student.${groupColumn}`]: groupId,
                [`mapping.${groupColumn}`]: groupId,
                'mapping.academic_session_id': session.id,
            })
            .first<{ materialUrl: string }>('sm.material_url as materialUrl');
        if (!material) throw new NotFoundException('Study material not found');
        return material.materialUrl;
    }

    async findStudyMaterialForAiProcessing(
        orgId: string,
        branchId: string,
        classId: string,
        materialId: string,
        actorUid: string,
    ): Promise<{
        id: string;
        subjectId: string | null;
        materialUrl: string;
        topic: string;
        materialType: number;
        aiDocumentId: string | null;
    }> {
        const material = await knexConnection('study_material_table')
            .where({
                id: materialId,
                org_id: orgId,
                branch_id: branchId,
                class_id: classId,
            })
            .first<{
                id: string;
                subject_id: string | null;
                material_url: string;
                topic: string;
                material_type: number;
                teacher_user_id: string;
                is_active: boolean;
                ai_document_id: string | null;
            }>(
                'id',
                'subject_id',
                'material_url',
                'topic',
                'material_type',
                'teacher_user_id',
                'is_active',
                'ai_document_id',
            );

        if (!material) {
            throw new NotFoundException('Study material not found');
        }
        if (material.teacher_user_id !== actorUid && !material.is_active) {
            throw new ForbiddenException('You do not have access to process this study material');
        }
        if (Number(material.material_type) !== 2) {
            throw new BadRequestException('Only study materials can be processed for AI question generation');
        }

        return {
            id: material.id,
            subjectId: material.subject_id,
            materialUrl: material.material_url,
            topic: material.topic,
            materialType: Number(material.material_type),
            aiDocumentId: material.ai_document_id,
        };
    }

    async setStudyMaterialAiDocumentId(materialId: string, aiDocumentId: string): Promise<void> {
        await knexConnection('study_material_table')
            .where({ id: materialId })
            .update({
                ai_document_id: aiDocumentId,
                updated_at: knexConnection.fn.now(),
            });
    }

    async findClassStudyMaterialAiDocuments(
        orgId: string,
        branchId: string,
        classId: string,
        actorUid: string,
        subjectId?: string,
    ): Promise<{ id: string; topic: string; aiDocumentId: string; subjectId: string | null }[]> {
        const query = knexConnection('study_material_table as sm')
            .where({
                'sm.org_id': orgId,
                'sm.branch_id': branchId,
                'sm.class_id': classId,
                'sm.material_type': 2,
            })
            .whereNotNull('sm.ai_document_id')
            .andWhere(function applyVisibility() {
                this.where('sm.teacher_user_id', actorUid).orWhere('sm.is_active', true);
            });

        if (subjectId) {
            query.andWhere('sm.subject_id', subjectId);
        }

        const rows = await query
            .select<{ id: string; topic: string; aiDocumentId: string; subjectId: string | null }[]>(
                'sm.id',
                'sm.topic',
                'sm.ai_document_id as aiDocumentId',
                'sm.subject_id as subjectId',
            )
            .orderBy('sm.created_at', 'desc');

        return rows;
    }
}
