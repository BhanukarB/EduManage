import { createHash } from 'crypto';
import { Readable } from 'stream';
import * as CFB from 'cfb';
import WordExtractor from 'word-extractor';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CreateOrganisationDto, OrganisationAdminDto, OrganisationDto, UpdateOrganisationDto } from './dtos/organisation.dto';
import {
  CheckOrgPageStubDto,
  CreateOrgPageDto,
  OrgPageAnnouncementItem,
  OrgPageDto,
  OrgPageFacultyDto,
  OrgPageImageItem,
  UpdateOrgPageDto,
} from './dtos/org-page.dto';
import {
  CreateStudyMaterialDto,
  GetStudyMaterialsQueryDto,
  ProcessStudyMaterialAiResponseDto,
  StudyMaterialAiDocumentDto,
  StudyMaterialItemDto,
  StudyMaterialPageDto,
  UpdateStudyMaterialDto,
} from './dtos/study-material.dto';
import { isValidOrgPageSlug, normalizeOrgPageSlug } from '../../utils/constants/org-page-slugs';
import { sanitizeRichHtml } from '../../utils/html-sanitizer';
import { OrganisationsRepository } from './organisations.repository';
import { RbacService } from '../rbac/rbac.service';
import { StorageEntityType } from '../storage/enums/storage.enum';
import { StorageService } from '../storage/storage.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  NotificationEventCode,
  NotificationRecordType,
} from '../notifications/enums/notification.enum';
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
import { CreateSectionSubjectMappingDto, SectionSubjectDto, SectionSubjectMappingDto, UpdateSectionSubjectMappingDto } from './dtos/section-subject-mapping.dto';
import { BatchSubjectDto, BatchSubjectMappingDto, CreateBatchSubjectMappingDto, UpdateBatchSubjectMappingDto } from './dtos/batch-subject-mapping.dto';
import {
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
import { AddOrganisationStaffDto, OrganisationStaffDto, UpdateOrganisationStaffDto, OrganisationStaffPageDto, StaffPageQueryDto } from './dtos/organisation-staff.dto';
import {
  ClassSyllabusDto,
  SetClassSyllabusDto,
  TeacherSyllabusDto,
  TeacherSyllabusTopicActionDto,
  TeacherSyllabusTopicDto,
} from './dtos/syllabus.dto';
import { StudentDashboardDto } from './dtos/student-dashboard.dto';
import { StudentClassesResponseDto } from './dtos/student-classes.dto';
import { Logger } from '../../logger';
import type { StoredObject } from '../storage/interfaces/storage.interface';

@Injectable()
export class OrganisationsService {
  private readonly logger = new Logger(OrganisationsService.name);

  constructor(
    private readonly organisationsRepository: OrganisationsRepository,
    private readonly rbacService: RbacService,
    private readonly storageService: StorageService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  async createOrg(data: CreateOrganisationDto, actorId: string): Promise<OrganisationDto> {
    try {
      if (data.logo) {
        await this.storageService.verifyUpload({
          objectKey: data.logo,
          entityType: StorageEntityType.ORGANISATION,
          actorId,
          targetOrgId: null,
        });
      }

      const org = await this.organisationsRepository.createOrg(data);
      this.logger.log(`Created organisation ${org.id}`);
      return this.withOrganisationLogoUrl(org);
    } catch (error) {
      this.logger.error('Failed to create organisation', error);
      throw error;
    }
  }

  async getOrganisationOverview(id: string): Promise<OrganisationDto & { branchCount: number; staffCount: number }> {
    try {
      const [organisation, counts] = await Promise.all([
        this.organisationsRepository.findOrgById(id),
        this.organisationsRepository.getOrganisationCounts(id),
      ]);
      const withUrl = await this.withOrganisationLogoUrl(organisation);
      return { ...withUrl, ...counts };
    } catch (error) {
      this.logger.error(`Failed to fetch overview for organisation ${id}`, error);
      throw error;
    }
  }

  async findOrgById(id: string): Promise<OrganisationDto> {
    try {
      const org = await this.organisationsRepository.findOrgById(id);
      return this.withOrganisationLogoUrl(org);
    } catch (error) {
      this.logger.error(`Failed to find organisation ${id}`, error);
      throw error;
    }
  }

  async findOrganisationList(): Promise<OrganisationDto[]> {
    try {
      const organisations = await this.organisationsRepository.findOrganisationList();
      return Promise.all(organisations.map((org) => this.withOrganisationLogoUrl(org)));
    } catch (error) {
      this.logger.error('Failed to fetch organisation list', error);
      throw error;
    }
  }

  async findOrganisationAdmins(actorId: string, orgId: string): Promise<OrganisationAdminDto[]> {
    try {
      return await this.organisationsRepository.findOrganisationAdmins(orgId);
    } catch (error) {
      this.logger.error(`Failed to fetch admins for organisation ${orgId} by actor ${actorId}`, error);
      throw error;
    }
  }

  async updateOrg(id: string, data: UpdateOrganisationDto, actorId: string): Promise<OrganisationDto> {
    try {
      const existing = await this.organisationsRepository.findOrgById(id);
      const previousKey = existing.logo ?? null;
      const incomingKey = data.logo;

      if (incomingKey !== undefined && incomingKey !== null && incomingKey !== previousKey) {
        await this.storageService.verifyUpload({
          objectKey: incomingKey,
          entityType: StorageEntityType.ORGANISATION,
          actorId,
          targetEntityId: id,
          targetOrgId: id,
        });
      }

      const org = await this.organisationsRepository.updateOrg(id, data);
      if (previousKey && incomingKey !== undefined && incomingKey !== previousKey) {
        await this.storageService.deleteIfUnreferenced(previousKey);
      }
      this.logger.log(`Updated organisation ${id}`);
      return this.withOrganisationLogoUrl(org);
    } catch (error) {
      this.logger.error(`Failed to update organisation ${id}`, error);
      throw error;
    }
  }

  async teachingClasses(orgId: string, branchId: string, userId: string): Promise<TeachingClassDto[]> {
    try {
      return await this.organisationsRepository.teachingClasses(orgId, branchId, userId);
    } catch (error) {
      this.logger.error(`Failed to fetch teaching classes for user ${userId} in branch ${branchId}`, error);
      throw error;
    }
  }

  async createBranch(data: CreateBranchDto, actorId: string): Promise<BranchDto> {
    try {
      if (data.logo) {
        await this.storageService.verifyUpload({
          objectKey: data.logo,
          entityType: StorageEntityType.BRANCH,
          actorId,
          targetOrgId: data.orgId,
        });
      }

      const branch = await this.organisationsRepository.createBranch(data);
      this.logger.log(`Created branch ${branch.id}`);
      return this.withBranchLogoUrl(branch);
    } catch (error) {
      this.logger.error('Failed to create branch', error);
      throw error;
    }
  }

  async updateBranch(id: string, data: UpdateBranchDto, actorId: string): Promise<BranchDto> {
    try {
      const existing = await this.organisationsRepository.findBranchById(id);
      const previousKey = existing.logo ?? null;
      const incomingKey = data.logo;

      if (incomingKey !== undefined && incomingKey !== null && incomingKey !== previousKey) {
        await this.storageService.verifyUpload({
          objectKey: incomingKey,
          entityType: StorageEntityType.BRANCH,
          actorId,
          targetEntityId: id,
          targetOrgId: existing.orgId,
        });
      }

      const branch = await this.organisationsRepository.updateBranch(id, data);
      if (previousKey && incomingKey !== undefined && incomingKey !== previousKey) {
        await this.storageService.deleteIfUnreferenced(previousKey);
      }
      this.logger.log(`Updated branch ${id}`);
      return this.withBranchLogoUrl(branch);
    } catch (error) {
      this.logger.error(`Failed to update branch ${id}`, error);
      throw error;
    }
  }

  async getBranchById(id: string): Promise<BranchDto> {
    try {
      const branch = await this.organisationsRepository.findBranchById(id);
      return this.withBranchLogoUrl(branch);
    } catch (error) {
      this.logger.error(`Failed to fetch branch ${id}`, error);
      throw error;
    }
  }

  async getBranchListByOrgId(orgId: string): Promise<BranchDto[]> {
    try {
      const branches = await this.organisationsRepository.findBranchListByOrgId(orgId);
      return Promise.all(branches.map((branch) => this.withBranchLogoUrl(branch)));
    } catch (error) {
      this.logger.error(`Failed to fetch branches for organisation ${orgId}`, error);
      throw error;
    }
  }

  async getBranchSummary(orgId: string, branchId: string, countsOnly?: boolean) {
    try {
      const summary = await this.organisationsRepository.getBranchSummary(orgId, branchId, countsOnly);
      if (summary && 'branch' in summary && summary.branch) {
        return {
          ...summary,
          branch: await this.withBranchLogoUrl(summary.branch),
        };
      }
      return summary;
    } catch (error) {
      this.logger.error(`Failed to fetch summary for branch ${branchId} in org ${orgId}`, error);
      throw error;
    }
  }

  async getOrganisationStaff(orgId: string, branchId?: string): Promise<OrganisationStaffDto[]> {
    try {
      return await this.organisationsRepository.findOrganisationStaff(orgId, branchId);
    } catch (error) {
      this.logger.error(`Failed to fetch staff for organisation ${orgId}`, error);
      throw error;
    }
  }

  async getOrganisationStaffPage(orgId: string, query: StaffPageQueryDto): Promise<OrganisationStaffPageDto> {
    try {
      return await this.organisationsRepository.findOrganisationStaffPage(orgId, query);
    } catch (error) {
      this.logger.error(`Failed to fetch staff page for organisation ${orgId}`, error);
      throw error;
    }
  }

  async addOrganisationStaff(data: AddOrganisationStaffDto & { orgId: string }): Promise<OrganisationStaffDto> {
    try {
      const staff = await this.organisationsRepository.addOrganisationStaff(data);
      this.logger.log(`Added staff member to organisation ${data.orgId}`);
      await this.sendVerificationEmailSafe({
        userId: staff.userId,
        orgId: data.orgId,
        name: `${staff.firstName} ${staff.lastName}`.trim(),
        emailId: staff.emailId,
      });
      return staff;
    } catch (error) {
      this.logger.error(`Failed to add staff member to organisation ${data.orgId}`, error);
      throw error;
    }
  }

  async updateOrganisationStaff(data: UpdateOrganisationStaffDto & { orgId: string }, managerBranchId?: string): Promise<OrganisationStaffDto> {
    try {
      const staff = await this.organisationsRepository.updateOrganisationStaff(data, managerBranchId);
      this.logger.log(`Updated staff member ${data.staffId} in organisation ${data.orgId}`);
      return staff;
    } catch (error) {
      this.logger.error(`Failed to update staff member ${data.staffId} in organisation ${data.orgId}`, error);
      throw error;
    }
  }

  async createClass(data: CreateClassDto): Promise<ClassDto> {
    try {
      const created = await this.organisationsRepository.createClass(data);
      this.logger.log(`Created class ${created.id}`);
      return created;
    } catch (error) {
      this.logger.error('Failed to create class', error);
      throw error;
    }
  }

  async createBranchClass(orgId: string, branchId: string, data: Omit<CreateClassDto, 'orgId'>): Promise<ClassDto> {
    try {
      const created = await this.organisationsRepository.createBranchClass(orgId, branchId, data);
      this.logger.log(`Created branch class ${created.id} in branch ${branchId}`);
      return created;
    } catch (error) {
      this.logger.error(`Failed to create branch class in branch ${branchId}`, error);
      throw error;
    }
  }

  async updateBranchClass(orgId: string, branchId: string, id: string, data: UpdateClassDto): Promise<ClassDto> {
    try {
      const updated = await this.organisationsRepository.updateBranchClass(orgId, branchId, id, data);
      this.logger.log(`Updated branch class ${id} in branch ${branchId}`);
      return updated;
    } catch (error) {
      this.logger.error(`Failed to update branch class ${id} in branch ${branchId}`, error);
      throw error;
    }
  }

  async updateClass(id: string, data: UpdateClassDto): Promise<ClassDto> {
    try {
      const updated = await this.organisationsRepository.updateClass(id, data);
      this.logger.log(`Updated class ${id}`);
      return updated;
    } catch (error) {
      this.logger.error(`Failed to update class ${id}`, error);
      throw error;
    }
  }

  async getClassListByOrgId(orgId: string): Promise<ClassDto[]> {
    try {
      return await this.organisationsRepository.findClassListByOrgId(orgId);
    } catch (error) {
      this.logger.error(`Failed to fetch classes for organisation ${orgId}`, error);
      throw error;
    }
  }

  async getClassListByBranch(orgId: string, branchId: string, classId?: string): Promise<ClassDto[]> {
    try {
      return await this.organisationsRepository.findClassListByBranch(orgId, branchId, classId);
    } catch (error) {
      this.logger.error(`Failed to fetch classes for branch ${branchId} in org ${orgId}`, error);
      throw error;
    }
  }

  async createClassSection(data: CreateClassSectionDto): Promise<ClassSectionDto> {
    try {
      const section = await this.organisationsRepository.createClassSection(data);
      this.logger.log(`Created class section ${section.id}`);
      return section;
    } catch (error) {
      this.logger.error('Failed to create class section', error);
      throw error;
    }
  }

  async updateClassSection(
    id: string,
    orgId: string,
    branchId: string,
    data: UpdateClassSectionDto,
  ): Promise<ClassSectionDto> {
    try {
      const section = await this.organisationsRepository.updateClassSection(id, orgId, branchId, data);
      this.logger.log(`Updated class section ${id}`);
      return section;
    } catch (error) {
      this.logger.error(`Failed to update class section ${id}`, error);
      throw error;
    }
  }

  async getClassSectionList(orgId: string, branchId: string, classId?: string): Promise<ClassSectionDto[]> {
    try {
      return await this.organisationsRepository.findClassSectionList(orgId, branchId, classId);
    } catch (error) {
      this.logger.error(`Failed to fetch class sections for branch ${branchId} in org ${orgId}`, error);
      throw error;
    }
  }

  async createClassBatch(data: CreateClassBatchDto): Promise<ClassBatchDto> {
    try {
      const batch = await this.organisationsRepository.createClassBatch(data);
      this.logger.log(`Created class batch ${batch.id}`);
      return batch;
    } catch (error) {
      this.logger.error('Failed to create class batch', error);
      throw error;
    }
  }

  async updateClassBatch(
    id: string,
    orgId: string,
    branchId: string,
    academicSessionId: string,
    data: UpdateClassBatchDto,
  ): Promise<ClassBatchDto> {
    try {
      const batch = await this.organisationsRepository.updateClassBatch(id, orgId, branchId, academicSessionId, data);
      this.logger.log(`Updated class batch ${id}`);
      return batch;
    } catch (error) {
      this.logger.error(`Failed to update class batch ${id}`, error);
      throw error;
    }
  }

  async getClassBatchList(orgId: string, branchId: string, academicSessionId: string, classId?: string): Promise<ClassBatchDto[]> {
    try {
      return await this.organisationsRepository.findClassBatchList(orgId, branchId, academicSessionId, classId);
    } catch (error) {
      this.logger.error(`Failed to fetch class batches for branch ${branchId} in org ${orgId}`, error);
      throw error;
    }
  }

  async createOrgAcademicSession(data: CreateOrgAcademicSessionDto): Promise<OrgAcademicSessionDto> {
    try {
      const session = await this.organisationsRepository.createOrgAcademicSession(data);
      this.logger.log(`Created academic session ${session.id}`);
      return session;
    } catch (error) {
      this.logger.error('Failed to create academic session', error);
      throw error;
    }
  }

  async updateOrgAcademicSession(
    orgId: string,
    id: string,
    data: UpdateOrgAcademicSessionDto,
  ): Promise<OrgAcademicSessionDto> {
    try {
      const session = await this.organisationsRepository.updateOrgAcademicSession(orgId, id, data);
      this.logger.log(`Updated academic session ${id} for org ${orgId}`);
      return session;
    } catch (error) {
      this.logger.error(`Failed to update academic session ${id} for org ${orgId}`, error);
      throw error;
    }
  }

  async getOrgAcademicSessionList(orgId: string): Promise<OrgAcademicSessionDto[]> {
    try {
      return await this.organisationsRepository.findOrgAcademicSessionList(orgId);
    } catch (error) {
      this.logger.error(`Failed to fetch academic sessions for org ${orgId}`, error);
      throw error;
    }
  }

  async getOrgAcademicSessionById(orgId: string, id: string): Promise<OrgAcademicSessionDto> {
    try {
      return await this.organisationsRepository.findOrgAcademicSessionById(orgId, id);
    } catch (error) {
      this.logger.error(`Failed to fetch academic session ${id} for org ${orgId}`, error);
      throw error;
    }
  }

  async createSubject(data: CreateSubjectDto): Promise<SubjectDto> {
    try {
      const subject = await this.organisationsRepository.createSubject(data);
      this.logger.log(`Created subject ${subject.id}`);
      return subject;
    } catch (error) {
      this.logger.error('Failed to create subject', error);
      throw error;
    }
  }

  async updateSubject(orgId: string, id: string, data: UpdateSubjectDto): Promise<SubjectDto> {
    try {
      const subject = await this.organisationsRepository.updateSubject(orgId, id, data);
      this.logger.log(`Updated subject ${id} for org ${orgId}`);
      return subject;
    } catch (error) {
      this.logger.error(`Failed to update subject ${id} for org ${orgId}`, error);
      throw error;
    }
  }

  async assignBranchSubject(orgId: string, branchId: string, subjectId: string): Promise<void> {
    try {
      await this.organisationsRepository.assignBranchSubject(orgId, branchId, subjectId);
      this.logger.log(`Assigned subject ${subjectId} to branch ${branchId}`);
    } catch (error) {
      this.logger.error(`Failed to assign subject ${subjectId} to branch ${branchId}`, error);
      throw error;
    }
  }

  async getSubjectListByOrgId(orgId: string, branchId?: string): Promise<SubjectDto[]> {
    try {
      return await this.organisationsRepository.findSubjectListByOrgId(orgId, branchId);
    } catch (error) {
      this.logger.error(`Failed to fetch subjects for org ${orgId}`, error);
      throw error;
    }
  }

  async getSubjectById(orgId: string, id: string): Promise<SubjectDto> {
    try {
      return await this.organisationsRepository.findSubjectById(orgId, id);
    } catch (error) {
      this.logger.error(`Failed to fetch subject ${id} for org ${orgId}`, error);
      throw error;
    }
  }

  async createClassSubjectMapping(data: CreateClassSubjectMappingDto): Promise<ClassSubjectMappingDto> {
    try {
      const mapping = await this.organisationsRepository.createClassSubjectMapping(data);
      this.logger.log(`Created class subject mapping ${mapping.id}`);
      return mapping;
    } catch (error) {
      this.logger.error('Failed to create class subject mapping', error);
      throw error;
    }
  }

  async updateClassSubjectMapping(
    orgId: string,
    id: string,
    data: UpdateClassSubjectMappingDto,
  ): Promise<ClassSubjectMappingDto> {
    try {
      const mapping = await this.organisationsRepository.updateClassSubjectMapping(orgId, id, data);
      this.logger.log(`Updated class subject mapping ${id} for org ${orgId}`);
      return mapping;
    } catch (error) {
      this.logger.error(`Failed to update class subject mapping ${id} for org ${orgId}`, error);
      throw error;
    }
  }

  private assertNoSubjectTimeOverlap(
    subjects: Array<{ id: string; subjectName: string; startTime?: string | null; endTime?: string | null }>,
    targetId: string | undefined,
    startTime: string | null | undefined,
    endTime: string | null | undefined,
  ): void {
    const normalize = (value: string): string => value.padEnd(8, ':00');
    if (startTime && endTime && normalize(startTime) >= normalize(endTime)) {
      throw new BadRequestException('Subject start time must be earlier than end time');
    }
    if (!startTime || !endTime) return;
    const nextStart = normalize(startTime);
    const nextEnd = normalize(endTime);
    const conflict = subjects.find((item) => (
      item.id !== targetId
      && item.startTime
      && item.endTime
      && nextStart < normalize(item.endTime)
      && nextEnd > normalize(item.startTime)
    ));
    if (conflict) {
      throw new BadRequestException(`Time slot overlaps with ${conflict.subjectName}`);
    }
  }

  async listSectionSubjects(orgId: string, branchId: string, academicSessionId: string, sectionId: string): Promise<SectionSubjectDto[]> {
    return this.organisationsRepository.listSectionSubjects(orgId, branchId, academicSessionId, sectionId);
  }

  async createSectionSubjectMapping(data: CreateSectionSubjectMappingDto): Promise<SectionSubjectMappingDto> {
    try {
      if (data.startTime !== undefined || data.endTime !== undefined) {
        const subjects = await this.organisationsRepository.listSectionSubjects(
          data.orgId, data.branchId, data.academicSessionId, data.sectionId,
        );
        this.assertNoSubjectTimeOverlap(subjects, undefined, data.startTime, data.endTime);
      }
      const mapping = await this.organisationsRepository.createSectionSubjectMapping(data);
      this.logger.log(`Created section subject mapping ${mapping.id}`);
      return mapping;
    } catch (error) {
      this.logger.error('Failed to create section subject mapping', error);
      throw error;
    }
  }

  async updateSectionSubjectMapping(
    orgId: string, branchId: string, academicSessionId: string, id: string, data: UpdateSectionSubjectMappingDto,
  ): Promise<SectionSubjectMappingDto> {
    try {
      if (data.startTime !== undefined || data.endTime !== undefined || data.sectionId !== undefined) {
        const current = await this.organisationsRepository.findSectionSubjectMappingById(orgId, branchId, academicSessionId, id);
        const sectionId = data.sectionId ?? current?.sectionId;
        if (sectionId) {
          const subjects = await this.organisationsRepository.listSectionSubjects(orgId, branchId, academicSessionId, sectionId);
          const effectiveStart = data.startTime !== undefined ? data.startTime : current?.startTime;
          const effectiveEnd = data.endTime !== undefined ? data.endTime : current?.endTime;
          this.assertNoSubjectTimeOverlap(subjects, id, effectiveStart, effectiveEnd);
        }
      }
      const mapping = await this.organisationsRepository.updateSectionSubjectMapping(orgId, branchId, academicSessionId, id, data);
      this.logger.log(`Updated section subject mapping ${id}`);
      return mapping;
    } catch (error) {
      this.logger.error(`Failed to update section subject mapping ${id}`, error);
      throw error;
    }
  }

  async listBatchSubjects(orgId: string, branchId: string, academicSessionId: string, batchId: string): Promise<BatchSubjectDto[]> {
    return this.organisationsRepository.listBatchSubjects(orgId, branchId, academicSessionId, batchId);
  }

  async createBatchSubjectMapping(data: CreateBatchSubjectMappingDto): Promise<BatchSubjectMappingDto> {
    try {
      if (data.startTime !== undefined || data.endTime !== undefined) {
        const subjects = await this.organisationsRepository.listBatchSubjects(
          data.orgId, data.branchId, data.academicSessionId, data.batchId,
        );
        this.assertNoSubjectTimeOverlap(subjects, undefined, data.startTime, data.endTime);
      }
      const mapping = await this.organisationsRepository.createBatchSubjectMapping(data);
      this.logger.log(`Created batch subject mapping ${mapping.id}`);
      return mapping;
    } catch (error) {
      this.logger.error('Failed to create batch subject mapping', error);
      throw error;
    }
  }

  async updateBatchSubjectMapping(
    orgId: string, branchId: string, academicSessionId: string, id: string, data: UpdateBatchSubjectMappingDto,
  ): Promise<BatchSubjectMappingDto> {
    try {
      if (data.startTime !== undefined || data.endTime !== undefined || data.batchId !== undefined) {
        const current = await this.organisationsRepository.findBatchSubjectMappingById(orgId, branchId, academicSessionId, id);
        const batchId = data.batchId ?? current?.batchId;
        if (batchId) {
          const subjects = await this.organisationsRepository.listBatchSubjects(orgId, branchId, academicSessionId, batchId);
          const effectiveStart = data.startTime !== undefined ? data.startTime : current?.startTime;
          const effectiveEnd = data.endTime !== undefined ? data.endTime : current?.endTime;
          this.assertNoSubjectTimeOverlap(subjects, id, effectiveStart, effectiveEnd);
        }
      }
      const mapping = await this.organisationsRepository.updateBatchSubjectMapping(orgId, branchId, academicSessionId, id, data);
      this.logger.log(`Updated batch subject mapping ${id}`);
      return mapping;
    } catch (error) {
      this.logger.error(`Failed to update batch subject mapping ${id}`, error);
      throw error;
    }
  }

  async getStudentAttendance(
    orgId: string, branchId: string, groupType: StudentGroupType, groupId: string,
    studentId: string, teacherId: string, range: AttendanceRangeDto,
  ): Promise<StudentAttendanceHistory> {
    if (range.startDate > range.endDate) throw new BadRequestException('Start date must be on or before end date');
    const subjects = await this.organisationsRepository.teacherGroupSubjects(orgId, branchId, teacherId, groupType, groupId);
    if (!subjects.some(subject => subject.subjectId === range.subjectId)) {
      throw new ForbiddenException('You are not assigned to teach this subject in this group');
    }
    return this.organisationsRepository.getStudentAttendance(orgId, branchId, groupType, groupId, studentId, range);
  }

  async setStudentAttendance(
    orgId: string, branchId: string, groupType: StudentGroupType, groupId: string,
    studentId: string, teacherId: string, data: SetStudentAttendanceDto,
  ): Promise<void> {
    await this.organisationsRepository.setStudentAttendance(orgId, branchId, groupType, groupId,
      studentId, teacherId, data, data.date ?? new Date().toLocaleDateString('en-CA'));
  }

  async getStudentList(
    orgId: string,
    branchId: string,
    groupType: StudentGroupType,
    groupId: string,
    query: StudentListQueryDto,
    teacherUserId?: string,
  ): Promise<StudentListPage> {
    try {
      const subjects = teacherUserId
        ? await this.organisationsRepository.teacherGroupSubjects(orgId, branchId, teacherUserId, groupType, groupId)
        : [];
      const subjectId = query.subjectId ?? subjects[0]?.subjectId ?? null;
      if (teacherUserId && !subjects.some(subject => subject.subjectId === subjectId)) {
        throw new ForbiddenException('You are not assigned to teach this subject in this group');
      }
      return await this.organisationsRepository.getStudentList(orgId, branchId, groupType, groupId, query,
        subjectId, query.date ?? new Date().toLocaleDateString('en-CA'), subjects);
    } catch (error) {
      this.logger.error(`Failed to fetch student list for ${groupType} ${groupId}`, error);
      throw error;
    }
  }

  async getBranchStudentList(orgId: string, branchId: string, query: BranchStudentListQueryDto): Promise<BranchStudentListPage> {
    try {
      return await this.organisationsRepository.getBranchStudentList(orgId, branchId, query);
    } catch (error) {
      this.logger.error(`Failed to fetch student list for branch ${branchId}`, error);
      throw error;
    }
  }

  async addExistingStudentToBatch(
    orgId: string,
    branchId: string,
    batchId: string,
    data: AddExistingStudentToBatchDto,
  ): Promise<AddExistingStudentToBatchResultDto> {
    try {
      const result = await this.organisationsRepository.addExistingStudentToBatch(orgId, branchId, batchId, data);
      this.logger.log(`Added existing student ${data.studentId} to batch ${batchId}`);
      return result;
    } catch (error) {
      this.logger.error(`Failed to add existing student ${data.studentId} to batch ${batchId}`, error);
      throw error;
    }
  }

  async updateBranchStudent(
    orgId: string,
    branchId: string,
    studentId: string,
    data: UpdateBranchStudentDto,
    requireGroup = false,
  ): Promise<UpdateBranchStudentResultDto> {
    try {
      const result = await this.organisationsRepository.updateBranchStudent(orgId, branchId, studentId, data, requireGroup);
      this.logger.log(`Updated student ${studentId} in branch ${branchId}`);
      return result;
    } catch (error) {
      this.logger.error(`Failed to update student ${studentId} in branch ${branchId}`, error);
      throw error;
    }
  }

  async addStudentToOrg(orgId: string, data: AddStudentToOrgDto, requireGroup = false): Promise<AddStudentToOrgResultDto> {
    try {
      if (requireGroup && !data.sectionId && !data.batchId) {
        throw new BadRequestException('Choose a section or batch for this student.');
      }
      if (Boolean(data.guardianName?.trim()) !== Boolean(data.guardianContact?.trim())) {
        throw new BadRequestException('Provide both guardian name and guardian contact.');
      }
      const result = await this.organisationsRepository.addStudentToOrg(orgId, data);
      this.logger.log(`Added student to organisation ${orgId}`);
      if (typeof result.user.id === 'string') {
        await this.sendVerificationEmailSafe({
          userId: result.user.id,
          orgId,
          name: [data.firstName, data.middleName, data.lastName]
            .filter(Boolean)
            .join(' ')
            .trim(),
          emailId: data.emailId,
          enrollmentId: data.enrollmentNumber,
          role: 'Student',
        });
      }
      return result;
    } catch (error) {
      this.logger.error(`Failed to add student to organisation ${orgId}`, error);
      throw error;
    }
  }

  async getClassSyllabus(
    orgId: string,
    branchId: string,
    classId: string,
    subjectId: string,
    academicSessionId: string,
  ): Promise<ClassSyllabusDto> {
    return this.organisationsRepository.getClassSyllabus(orgId, branchId, classId, subjectId, academicSessionId);
  }

  async setClassSyllabus(
    orgId: string,
    branchId: string,
    classId: string,
    data: SetClassSyllabusDto,
  ): Promise<ClassSyllabusDto> {
    const result = await this.organisationsRepository.setClassSyllabus(orgId, branchId, classId, data);
    this.logger.log(`Set syllabus for class ${classId}, subject ${data.subjectId}, session ${data.academicSessionId}`);
    return result;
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
    return this.organisationsRepository.getTeacherSyllabus(
      orgId,
      branchId,
      classId,
      groupType,
      groupId,
      teacherUserId,
      subjectId,
      academicSessionId,
    );
  }

  async startTeacherSyllabusTopic(
    orgId: string,
    branchId: string,
    classId: string,
    groupType: StudentGroupType,
    groupId: string,
    topicId: string,
    teacherUserId: string,
    data: TeacherSyllabusTopicActionDto,
  ): Promise<TeacherSyllabusTopicDto> {
    const result = await this.organisationsRepository.startTeacherSyllabusTopic(
      orgId,
      branchId,
      classId,
      groupType,
      groupId,
      topicId,
      teacherUserId,
      data,
    );
    this.logger.log(`Teacher ${teacherUserId} started syllabus topic ${topicId} for ${groupType}/${groupId}`);
    return result;
  }

  async completeTeacherSyllabusTopic(
    orgId: string,
    branchId: string,
    classId: string,
    groupType: StudentGroupType,
    groupId: string,
    topicId: string,
    teacherUserId: string,
    data: TeacherSyllabusTopicActionDto,
  ): Promise<TeacherSyllabusTopicDto> {
    const result = await this.organisationsRepository.completeTeacherSyllabusTopic(
      orgId,
      branchId,
      classId,
      groupType,
      groupId,
      topicId,
      teacherUserId,
      data,
    );
    this.logger.log(`Teacher ${teacherUserId} completed syllabus topic ${topicId} for ${groupType}/${groupId}`);
    return result;
  }

  async getStudentDashboard(orgId: string, branchId: string, userId: string): Promise<StudentDashboardDto> {
    const dashboard = await this.organisationsRepository.getStudentDashboard(orgId, branchId, userId);
    const [organisation, branch] = await Promise.all([
      this.withOrganisationLogoUrl(dashboard.organisation),
      this.withBranchLogoUrl(dashboard.branch),
    ]);
    return { ...dashboard, organisation, branch };
  }

  private async withOrganisationLogoUrl(org: OrganisationDto): Promise<OrganisationDto> {
    const logoUrl = await this.storageService.getPresignedDownloadUrl(org.logo);
    return {
      ...org,
      logo: org.logo ?? null,
      logoUrl,
    };
  }

  private async withBranchLogoUrl(branch: BranchDto): Promise<BranchDto> {
    const logoUrl = await this.storageService.getPresignedDownloadUrl(branch.logo);
    return {
      ...branch,
      logo: branch.logo ?? null,
      logoUrl,
    };
  }

  async getStudentClasses(orgId: string, branchId: string, userId: string): Promise<StudentClassesResponseDto> {
    return this.organisationsRepository.getStudentClasses(orgId, branchId, userId);
  }

  async getStudentSubjectSyllabus(
    orgId: string,
    branchId: string,
    userId: string,
    groupType: StudentGroupType,
    groupId: string,
    subjectId: string,
  ): Promise<TeacherSyllabusDto> {
    return this.organisationsRepository.getStudentSubjectSyllabus(orgId, branchId, userId, groupType, groupId, subjectId);
  }

  async getStudentOwnAttendance(
    orgId: string,
    branchId: string,
    userId: string,
    groupType: StudentGroupType,
    groupId: string,
    range: AttendanceRangeDto,
  ): Promise<StudentAttendanceHistory> {
    return this.organisationsRepository.getStudentOwnAttendance(orgId, branchId, userId, groupType, groupId, range);
  }

  async createOrgPage(orgId: string, data: CreateOrgPageDto): Promise<OrgPageDto> {
    const [organisation, existingPage] = await Promise.all([
      this.organisationsRepository.findOrgById(orgId),
      this.organisationsRepository.findActiveOrgPageByOrgId(orgId),
    ]);

    if (existingPage) {
      throw new ConflictException('An active organisation page already exists for this organisation');
    }

    const rawStub = data.stub?.trim() || organisation.name;
    const normalizedStub = normalizeOrgPageSlug(rawStub);

    if (!isValidOrgPageSlug(normalizedStub)) {
      throw new BadRequestException(
        'Organisation page stub must be 3-64 characters, start and end with a letter or number, and not use a reserved route name',
      );
    }

    const stubInUse = await this.organisationsRepository.findActiveOrgPageByStub(normalizedStub);
    if (stubInUse) {
      throw new ConflictException('This organisation page stub URL is already in use');
    }

    const normalizedData = await this.normalizeOrgPageWritePayload(orgId, data);
    const page = await this.organisationsRepository.createOrgPage(orgId, normalizedStub, normalizedData);
    this.logger.log(`Created org page ${page.id} for organisation ${orgId} with stub "${normalizedStub}"`);
    return this.enrichOrgPage(page, { filterExpiredAnnouncements: false });
  }

  async getOrgPageByOrgId(orgId: string): Promise<OrgPageDto> {
    const page = await this.organisationsRepository.findActiveOrgPageByOrgId(orgId);
    if (!page) {
      throw new NotFoundException('Active organisation page not found');
    }
    return this.enrichOrgPage(page, { filterExpiredAnnouncements: false });
  }

  async getOrgPageByStub(stub: string): Promise<OrgPageDto> {
    const normalizedStub = stub.trim().toLowerCase();
    if (!isValidOrgPageSlug(normalizedStub)) {
      throw new NotFoundException('Active organisation page not found');
    }
    const page = await this.organisationsRepository.findActiveOrgPageByStub(normalizedStub);
    if (!page) {
      throw new NotFoundException('Active organisation page not found');
    }
    return this.enrichOrgPage(page, { filterExpiredAnnouncements: true });
  }

  async getActivePublicOrgPageStubs(): Promise<Array<{ stub: string; updatedAt: Date }>> {
    const rows = await this.organisationsRepository.findActivePublicOrgPageStubs();
    return rows.filter((row) => isValidOrgPageSlug(row.stub));
  }

  async checkOrgPageStubAvailability(stub: string, orgId?: string): Promise<CheckOrgPageStubDto> {
    const normalizedStub = normalizeOrgPageSlug(stub);

    if (!isValidOrgPageSlug(normalizedStub)) {
      return { stub: normalizedStub, available: false };
    }

    const existing = await this.organisationsRepository.findActiveOrgPageByStub(normalizedStub);
    const available = !existing || (Boolean(orgId) && existing.orgId === orgId);
    return { stub: normalizedStub, available };
  }

  async updateOrgPage(orgId: string, data: UpdateOrgPageDto): Promise<OrgPageDto> {
    const existing = await this.organisationsRepository.findActiveOrgPageByOrgId(orgId);
    if (!existing) {
      throw new NotFoundException('Active organisation page not found');
    }

    let normalizedStub: string | undefined;
    if (data.stub !== undefined) {
      normalizedStub = normalizeOrgPageSlug(data.stub);
      if (!isValidOrgPageSlug(normalizedStub)) {
        throw new BadRequestException(
          'Organisation page stub must be 3-64 characters, start and end with a letter or number, and not use a reserved route name',
        );
      }
      if (normalizedStub !== existing.stub) {
        const stubInUse = await this.organisationsRepository.findActiveOrgPageByStub(normalizedStub);
        if (stubInUse && stubInUse.orgId !== orgId) {
          throw new ConflictException('This organisation page stub URL is already in use');
        }
      }
    }

    const normalizedData = await this.normalizeOrgPageWritePayload(orgId, data);
    const updated = await this.organisationsRepository.updateOrgPage(orgId, normalizedStub, normalizedData);
    this.logger.log(`Updated org page ${updated.id} for organisation ${orgId}`);
    return this.enrichOrgPage(updated, { filterExpiredAnnouncements: false });
  }

  private normalizeImageList(items: OrgPageImageItem[] | undefined): OrgPageImageItem[] | undefined {
    if (items === undefined) return undefined;
    return items
      .map((item): OrgPageImageItem | null => {
        if (typeof item === 'string') {
          const publicUrl = this.storageService.toPublicImageUrl(item.trim());
          return publicUrl || null;
        }
        if (item && typeof item === 'object' && typeof item.url === 'string') {
          const publicUrl = this.storageService.toPublicImageUrl(item.url.trim());
          if (!publicUrl) return null;
          const focalX =
            typeof item.focalX === 'number' && Number.isFinite(item.focalX)
              ? Math.min(100, Math.max(0, Math.round(item.focalX)))
              : undefined;
          const focalY =
            typeof item.focalY === 'number' && Number.isFinite(item.focalY)
              ? Math.min(100, Math.max(0, Math.round(item.focalY)))
              : undefined;
          return {
            url: publicUrl,
            ...(item.alt?.trim() ? { alt: item.alt.trim() } : {}),
            ...(item.caption?.trim() ? { caption: item.caption.trim() } : {}),
            ...(focalX !== undefined ? { focalX } : {}),
            ...(focalY !== undefined ? { focalY } : {}),
          };
        }
        return null;
      })
      .filter((item): item is OrgPageImageItem => item !== null);
  }

  private sanitizeContentText(contentText: Record<string, unknown> | null | undefined): Record<string, unknown> | null | undefined {
    if (contentText === undefined) return undefined;
    if (contentText === null) return null;
    const html = typeof contentText.html === 'string' ? sanitizeRichHtml(contentText.html) : undefined;
    return {
      ...contentText,
      ...(html !== undefined ? { html } : {}),
    };
  }

  private async normalizeOrgPageWritePayload<T extends CreateOrgPageDto | UpdateOrgPageDto>(
    orgId: string,
    data: T,
  ): Promise<T> {
    const featuringFaculty =
      data.featuringFaculty !== undefined
        ? await Promise.all(
            data.featuringFaculty.map(async (f): Promise<OrgPageFacultyDto> => {
              if (!f.image) return f;
              const published = await this.storageService.publishImageToPublic(f.image, orgId, 'faculty');
              const { image: _dropped, ...rest } = f;
              return published ? { ...rest, image: published } : rest;
            }),
          )
        : undefined;

    const seoMetadata =
      data.seoMetadata !== undefined
        ? data.seoMetadata
          ? {
              ...data.seoMetadata,
              ...(data.seoMetadata.ogImage
                ? { ogImage: this.storageService.toPublicImageUrl(data.seoMetadata.ogImage) || undefined }
                : {}),
            }
          : null
        : undefined;

    return {
      ...data,
      ...(data.bannerImages !== undefined ? { bannerImages: this.normalizeImageList(data.bannerImages) } : {}),
      ...(data.albumImages !== undefined ? { albumImages: this.normalizeImageList(data.albumImages) } : {}),
      ...(data.contentText !== undefined ? { contentText: this.sanitizeContentText(data.contentText) } : {}),
      ...(featuringFaculty !== undefined ? { featuringFaculty } : {}),
      ...(seoMetadata !== undefined ? { seoMetadata } : {}),
    };
  }

  private filterAnnouncements(items: OrgPageAnnouncementItem[], filterExpired: boolean): OrgPageAnnouncementItem[] {
    const now = Date.now();
    return items.filter((item) => {
      if (typeof item === 'string') {
        return item.trim().length > 0;
      }
      if (!item || typeof item !== 'object' || typeof item.text !== 'string' || !item.text.trim()) {
        return false;
      }
      if (filterExpired && item.expiresAt) {
        const expiryMs = Date.parse(item.expiresAt);
        if (Number.isFinite(expiryMs) && expiryMs <= now) {
          return false;
        }
      }
      return true;
    });
  }

  private async enrichOrgPage(
    page: OrgPageDto,
    options: { filterExpiredAnnouncements: boolean },
  ): Promise<OrgPageDto> {
    const [orgSummary, activeBranches] = await Promise.all([
      this.organisationsRepository.findOrgPublicSummary(page.orgId),
      this.organisationsRepository.findActiveBranchesByOrgId(page.orgId),
    ]);

    const publishedLogo = orgSummary?.logo
      ? await this.storageService.publishImageToPublic(orgSummary.logo, page.orgId, 'logo')
      : null;

    const configuredBranchMap = new Map((page.branches ?? []).map((b) => [b.branchId, b]));
    const enrichedBranches = activeBranches.map((dbBranch) => {
      const override = configuredBranchMap.get(dbBranch.id);
      return {
        branchId: dbBranch.id,
        branchName: override?.branchName ?? dbBranch.branchName,
        branchCode: override?.branchCode ?? dbBranch.branchCode,
        phoneNumber: override?.phoneNumber ?? dbBranch.phoneNumber ?? undefined,
        ...(override?.whatsappContact ? { whatsappContact: override.whatsappContact } : {}),
        email: override?.email ?? dbBranch.emailId ?? undefined,
        ...(override?.googleLocation ? { googleLocation: override.googleLocation } : {}),
        address: override?.address ?? dbBranch.address ?? undefined,
      };
    });

    const featuringFaculty = (page.featuringFaculty ?? []).map((faculty) => {
      const publicImg = faculty.image ? this.storageService.toPublicImageUrl(faculty.image) : '';
      return publicImg ? { ...faculty, image: publicImg } : { ...faculty, image: undefined };
    });

    const seoMetadata = page.seoMetadata
      ? {
          ...page.seoMetadata,
          ...(page.seoMetadata.ogImage
            ? { ogImage: this.storageService.toPublicImageUrl(page.seoMetadata.ogImage) || undefined }
            : {}),
        }
      : page.seoMetadata;

    const baseContacts = page.contactDetails ?? [];
    const hasAnyPhone = baseContacts.some((c) => Boolean(c.phoneNumber?.trim()));
    const hasAnyEmail = baseContacts.some((c) => Boolean(c.email?.trim()));
    const orgFallbackContact =
      orgSummary && ((!hasAnyPhone && orgSummary.phoneNumber) || (!hasAnyEmail && orgSummary.emailId))
        ? {
            ...(!hasAnyPhone && orgSummary.phoneNumber ? { phoneNumber: orgSummary.phoneNumber } : {}),
            ...(!hasAnyEmail && orgSummary.emailId ? { email: orgSummary.emailId } : {}),
          }
        : null;
    const enrichedContactDetails =
      baseContacts.length === 0
        ? orgFallbackContact
          ? [orgFallbackContact]
          : []
        : orgFallbackContact
          ? [
              {
                ...baseContacts[0],
                ...(!baseContacts[0].phoneNumber && orgFallbackContact.phoneNumber
                  ? { phoneNumber: orgFallbackContact.phoneNumber }
                  : {}),
                ...(!baseContacts[0].email && orgFallbackContact.email ? { email: orgFallbackContact.email } : {}),
              },
              ...baseContacts.slice(1),
            ]
          : baseContacts;

    return {
      ...page,
      ...(orgSummary
        ? {
            organisation: {
              name: orgSummary.name,
              type: orgSummary.type,
              tagline: orgSummary.tagline ?? null,
              logo: publishedLogo,
            },
          }
        : {}),
      bannerImages: this.normalizeImageList(page.bannerImages ?? []) ?? [],
      albumImages: this.normalizeImageList(page.albumImages ?? []) ?? [],
      announcements: this.filterAnnouncements(page.announcements ?? [], options.filterExpiredAnnouncements),
      contactDetails: enrichedContactDetails,
      contentText: this.sanitizeContentText(page.contentText),
      featuringFaculty,
      branches: enrichedBranches,
      seoMetadata,
    };
  }

  async getStudyMaterials(
    orgId: string,
    branchId: string,
    classId: string,
    actorUid: string,
    query: GetStudyMaterialsQueryDto,
  ): Promise<StudyMaterialPageDto> {
    return this.organisationsRepository.findStudyMaterialsPage(orgId, branchId, classId, actorUid, query);
  }

  async createStudyMaterial(
    orgId: string,
    branchId: string,
    classId: string,
    actorUid: string,
    data: CreateStudyMaterialDto,
  ): Promise<StudyMaterialItemDto> {
    await this.storageService.verifyUpload({
      objectKey: data.materialUrl,
      entityType: StorageEntityType.STUDY_MATERIAL,
      actorId: actorUid,
      targetEntityId: classId,
      targetOrgId: orgId,
    });
    const created = await this.organisationsRepository.createStudyMaterial(
      orgId,
      branchId,
      classId,
      actorUid,
      data,
    );

    if (created.isActive && this.notificationsService) {
      const materialLabel = created.materialType === 1 ? 'Question Paper' : 'Study Material';
      const teacherName = created.teacherName?.trim() || 'Your teacher';
      const tab = created.materialType === 1 ? 'question-material' : 'study-material';
      const linkParams = new URLSearchParams({
        tab,
        materialId: created.id,
      });
      if (created.subjectId) {
        linkParams.set('subjectId', created.subjectId);
      }
      const link = `/my-classes?${linkParams.toString()}`;

      try {
        await this.notificationsService.triggerInAppEvent({
          orgId,
          eventCode: NotificationEventCode.STUDY_MATERIAL_UPLOADED,
          notificationType: NotificationRecordType.ACADEMIC,
          title: `New ${materialLabel}: ${created.topic}`,
          message: `${teacherName} uploaded ${materialLabel.toLowerCase()} for "${created.topic}".`,
          audience: {
            type: 'CLASS_SUBJECT',
            branchId,
            classId,
            subjectId: created.subjectId,
          },
          excludeUserIds: [actorUid],
          data: {
            branchId,
            classId,
            materialId: created.id,
            materialType: String(created.materialType),
            ...(created.subjectId ? { subjectId: created.subjectId } : {}),
            link,
          },
          idempotencyKey: `study-material:${created.id}`,
        });
      } catch (error) {
        this.logger.warn(
          `Failed to send study material notification for ${created.id}: ${String(error)}`,
        );
      }
    }

    return created;
  }

  async updateStudyMaterial(
    orgId: string,
    branchId: string,
    classId: string,
    materialId: string,
    actorUid: string,
    data: UpdateStudyMaterialDto,
  ): Promise<StudyMaterialItemDto> {
    if (data.materialUrl) {
      await this.storageService.verifyUpload({
        objectKey: data.materialUrl,
        entityType: StorageEntityType.STUDY_MATERIAL,
        actorId: actorUid,
        targetEntityId: classId,
        targetOrgId: orgId,
      });
    }
    return this.organisationsRepository.updateStudyMaterial(orgId, branchId, classId, materialId, actorUid, data);
  }

  async getStudentSubjectStudyMaterials(
    orgId: string,
    branchId: string,
    userId: string,
    groupType: StudentGroupType,
    groupId: string,
    query: GetStudyMaterialsQueryDto,
  ): Promise<StudyMaterialPageDto> {
    return this.organisationsRepository.findStudentSubjectStudyMaterials(
      orgId,
      branchId,
      userId,
      groupType,
      groupId,
      query,
    );
  }

  async getTeacherStudyMaterialContent(
    orgId: string,
    branchId: string,
    classId: string,
    materialId: string,
    actorUid: string,
  ): Promise<StoredObject> {
    const objectKey = await this.organisationsRepository.findTeacherViewableStudyMaterialKey(
      orgId,
      branchId,
      classId,
      materialId,
      actorUid,
    );
    const stored = await this.storageService.getStoredObject(objectKey);
    return this.prepareStudyMaterialForInlineView(stored);
  }

  async getStudentStudyMaterialContent(
    orgId: string,
    branchId: string,
    userId: string,
    groupType: StudentGroupType,
    groupId: string,
    materialId: string,
  ): Promise<StoredObject> {
    const objectKey = await this.organisationsRepository.findStudentViewableStudyMaterialKey(
      orgId,
      branchId,
      userId,
      groupType,
      groupId,
      materialId,
    );
    const stored = await this.storageService.getStoredObject(objectKey);
    return this.prepareStudyMaterialForInlineView(stored);
  }

  async getClassStudyMaterialAiDocuments(
    orgId: string,
    branchId: string,
    classId: string,
    actorUid: string,
    subjectId?: string,
  ): Promise<StudyMaterialAiDocumentDto[]> {
    return this.organisationsRepository.findClassStudyMaterialAiDocuments(
      orgId,
      branchId,
      classId,
      actorUid,
      subjectId,
    );
  }

  async processStudyMaterialAi(
    orgId: string,
    branchId: string,
    classId: string,
    materialId: string,
    actorUid: string,
    forwardHeaders: Record<string, string>,
  ): Promise<ProcessStudyMaterialAiResponseDto> {
    const material = await this.organisationsRepository.findStudyMaterialForAiProcessing(
      orgId,
      branchId,
      classId,
      materialId,
      actorUid,
    );

    const stored = await this.storageService.getStoredObject(material.materialUrl);
    const buffer = await this.readStreamToBuffer(stored.body);
    const mimeType = this.resolveAiMimeType(stored.contentType, material.materialUrl);
    if (!mimeType) {
      const validationError = 'Unsupported file type for AI processing';
      this.logFailedAiIngestion({
        stage: 'mime-validation',
        orgId,
        branchId,
        classId,
        materialId,
        upstreamStatus: null,
        validationError,
        fileSize: buffer.length,
        mimeType: stored.contentType,
      });
      throw new BadRequestException(validationError);
    }

    const sha256 = createHash('sha256').update(buffer).digest('hex');
    const fileName = this.extractFileName(material.materialUrl, material.topic, mimeType);
    const aiServiceUrl = process.env.AI_SERVICE_URL ?? 'http://127.0.0.1:3004';

    const ingestUrlRes = await fetch(new URL('ai/documents/ingest-url', aiServiceUrl), {
      method: 'POST',
      headers: {
        ...forwardHeaders,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ size: buffer.length, mimeType }),
    }).catch((err: unknown) => {
      this.logFailedAiIngestion(
        {
          stage: 'ingest-url',
          orgId,
          branchId,
          classId,
          materialId,
          upstreamStatus: null,
          validationError: null,
          fileSize: buffer.length,
          mimeType,
        },
        err,
      );
      throw new ServiceUnavailableException('AI service is temporarily unavailable');
    });

    if (!ingestUrlRes.ok) {
      const errBody = await ingestUrlRes.json().catch(() => null);
      const msg = this.extractUpstreamErrorMessage(errBody, 'Could not initiate AI document ingestion');
      this.logFailedAiIngestion({
        stage: 'ingest-url',
        orgId,
        branchId,
        classId,
        materialId,
        upstreamStatus: ingestUrlRes.status,
        validationError: msg,
        fileSize: buffer.length,
        mimeType,
      });
      if (ingestUrlRes.status === 403) throw new ForbiddenException(msg);
      if (ingestUrlRes.status === 400) throw new BadRequestException(msg);
      throw new ServiceUnavailableException(msg);
    }

    const { uploadId, url, headers } = (await ingestUrlRes.json()) as {
      uploadId: string;
      url: string;
      headers: Record<string, string>;
    };

    const putRes = await fetch(url, {
      method: 'PUT',
      headers,
      body: new Uint8Array(buffer),
    }).catch((err: unknown) => {
      this.logFailedAiIngestion(
        {
          stage: 'storage-upload',
          orgId,
          branchId,
          classId,
          materialId,
          upstreamStatus: null,
          validationError: null,
          fileSize: buffer.length,
          mimeType,
        },
        err,
      );
      throw new ServiceUnavailableException('Could not transfer document to AI storage');
    });
    if (!putRes.ok) {
      const validationError = `AI storage upload failed (${putRes.status})`;
      this.logFailedAiIngestion({
        stage: 'storage-upload',
        orgId,
        branchId,
        classId,
        materialId,
        upstreamStatus: putRes.status,
        validationError,
        fileSize: buffer.length,
        mimeType,
      });
      throw new ServiceUnavailableException(validationError);
    }

    const completeRes = await fetch(new URL('ai/documents/complete-ingest', aiServiceUrl), {
      method: 'POST',
      headers: {
        ...forwardHeaders,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        uploadId,
        fileName,
        mimeType,
        sha256,
      }),
    }).catch((err: unknown) => {
      this.logFailedAiIngestion(
        {
          stage: 'complete-ingest',
          orgId,
          branchId,
          classId,
          materialId,
          upstreamStatus: null,
          validationError: null,
          fileSize: buffer.length,
          mimeType,
        },
        err,
      );
      throw new ServiceUnavailableException('AI service is temporarily unavailable');
    });

    if (!completeRes.ok) {
      const errBody = await completeRes.json().catch(() => null);
      const msg = this.extractUpstreamErrorMessage(errBody, 'Could not complete AI document ingestion');
      this.logFailedAiIngestion({
        stage: 'complete-ingest',
        orgId,
        branchId,
        classId,
        materialId,
        upstreamStatus: completeRes.status,
        validationError: msg,
        fileSize: buffer.length,
        mimeType,
      });
      if (completeRes.status === 403) throw new ForbiddenException(msg);
      if (completeRes.status === 400) throw new BadRequestException(msg);
      throw new ServiceUnavailableException(msg);
    }

    const completed = (await completeRes.json()) as {
      documentId: string;
      jobId: string | null;
      processingStatus: number;
    };

    await this.organisationsRepository.setStudyMaterialAiDocumentId(material.id, completed.documentId);

    return {
      aiDocumentId: completed.documentId,
      processingStatus: completed.processingStatus,
      jobId: completed.jobId,
    };
  }

  private extractUpstreamErrorMessage(errBody: unknown, fallback: string): string {
    if (errBody && typeof errBody === 'object' && 'message' in errBody) {
      const rawMessage = (errBody as { message: unknown }).message;
      if (typeof rawMessage === 'string' && rawMessage.trim().length > 0) {
        return rawMessage;
      }
      if (Array.isArray(rawMessage)) {
        const messages = rawMessage.filter(
          (item): item is string => typeof item === 'string' && item.trim().length > 0,
        );
        if (messages.length > 0) {
          return messages.join('; ');
        }
      }
    }
    return fallback;
  }

  private logFailedAiIngestion(
    context: {
      stage: string;
      orgId: string;
      branchId: string;
      classId: string;
      materialId: string;
      upstreamStatus: number | null;
      validationError: string | null;
      fileSize: number;
      mimeType: string;
    },
    error?: unknown,
  ): void {
    this.logger.error('Failed AI document ingestion request', error, context);
  }

  private resolveAiMimeType(contentType: string, materialUrl: string): string | null {
    const supported = new Set([
      'application/pdf',
      'image/png',
      'image/jpeg',
      'image/webp',
      'image/gif',
      'image/tiff',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'text/csv',
      'application/csv',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'text/plain',
    ]);
    const normalized = contentType.split(';')[0].trim().toLowerCase();
    if (supported.has(normalized)) return normalized;

    const extMatch = materialUrl.split('?')[0].match(/\.([a-z0-9]+)$/i);
    const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : '';
    const extMap: Record<string, string> = {
      '.pdf': 'application/pdf',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
      '.tiff': 'image/tiff',
      '.tif': 'image/tiff',
      '.doc': 'application/msword',
      '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      '.csv': 'text/csv',
      '.xls': 'application/vnd.ms-excel',
      '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      '.ppt': 'application/vnd.ms-powerpoint',
      '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      '.txt': 'text/plain',
    };
    return extMap[ext] ?? null;
  }

  private extractFileName(materialUrl: string, topic: string, mimeType: string): string {
    const clean = materialUrl.split('?')[0];
    const lastSegment = clean.split('/').pop();
    if (lastSegment && lastSegment.includes('.')) {
      return lastSegment.slice(0, 255);
    }
    const ext = mimeType === 'application/pdf' ? '.pdf' : '';
    return `${topic.trim().slice(0, 80) || 'study-material'}${ext}`;
  }

  private async prepareStudyMaterialForInlineView(stored: StoredObject): Promise<StoredObject> {
    const normalizedType = stored.contentType.split(';')[0].trim().toLowerCase();
    if (normalizedType !== 'application/msword' && normalizedType !== 'application/vnd.ms-powerpoint') {
      return stored;
    }

    const buffer = await this.readStreamToBuffer(stored.body);

    if (normalizedType === 'application/msword') {
      return this.extractLegacyDocAsText(buffer);
    }

    return this.extractLegacyPptForInlineView(buffer);
  }

  private async readStreamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  private async extractLegacyDocAsText(buffer: Buffer): Promise<StoredObject> {
    let text: string;
    try {
      const extractor = new WordExtractor();
      const extracted = await extractor.extract(buffer);
      text = extracted.getBody().trim();
    } catch {
      const fallback = buffer.toString('utf8');
      if (!fallback.includes('\u0000') && !fallback.startsWith('{\\rtf')) {
        text = fallback.trim();
      } else {
        throw new BadRequestException('This legacy Word (.doc) file cannot be previewed in-app.');
      }
    }

    const bodyBuffer = Buffer.from(text, 'utf8');
    return {
      body: Readable.from(bodyBuffer),
      contentType: 'text/plain; charset=utf-8',
      contentLength: bodyBuffer.byteLength,
    };
  }

  private extractLegacyPptForInlineView(buffer: Buffer): StoredObject {
    // Some .ppt uploads may actually be OOXML (.pptx) archives.
    if (buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b) {
      return {
        body: Readable.from(buffer),
        contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        contentLength: buffer.byteLength,
      };
    }

    try {
      const cfb = CFB.read(buffer, { type: 'buffer' });
      const pptEntry =
        CFB.find(cfb, 'PowerPoint Document') ??
        CFB.find(cfb, '/PowerPoint Document');

      if (!pptEntry?.content) {
        throw new Error('Missing PowerPoint Document stream');
      }

      const stream = Buffer.from(pptEntry.content);
      const slideTexts: string[] = [];
      let currentSlideChunks: string[] = [];
      let offset = 0;

      while (offset + 8 <= stream.length) {
        const verAndInstance = stream.readUInt16LE(offset);
        const recVer = verAndInstance & 0x0f;
        const recType = stream.readUInt16LE(offset + 2);
        const recLen = stream.readUInt32LE(offset + 4);
        offset += 8;

        if (recVer === 0x0f) {
          // Slide container (0x03E8) marks a new slide boundary.
          if (recType === 0x03e8 && currentSlideChunks.length > 0) {
            slideTexts.push(currentSlideChunks.join('\n'));
            currentSlideChunks = [];
          }
          continue;
        }

        if (offset + recLen > stream.length) {
          break;
        }

        if (recType === 0x0fa0 && recLen > 0) {
          // TextCharsAtom (UTF-16LE)
          const raw = stream.subarray(offset, offset + recLen).toString('utf16le');
          const cleaned = raw.replace(/\r/g, '\n').trim();
          if (cleaned) currentSlideChunks.push(cleaned);
        } else if (recType === 0x0fa8 && recLen > 0) {
          // TextBytesAtom (Latin-1)
          const raw = stream.subarray(offset, offset + recLen).toString('latin1');
          const cleaned = raw.replace(/\r/g, '\n').trim();
          if (cleaned) currentSlideChunks.push(cleaned);
        }

        offset += recLen;
      }

      if (currentSlideChunks.length > 0) {
        slideTexts.push(currentSlideChunks.join('\n'));
      }

      const output =
        slideTexts.length > 0
          ? slideTexts.map((body, idx) => `--- Slide ${idx + 1} ---\n${body}`).join('\n\n')
          : '(No extractable text found in this presentation)';

      const bodyBuffer = Buffer.from(output, 'utf8');
      return {
        body: Readable.from(bodyBuffer),
        contentType: 'text/plain; charset=utf-8',
        contentLength: bodyBuffer.byteLength,
      };
    } catch {
      const fallback = buffer.toString('utf8');
      if (!fallback.includes('\u0000')) {
        const bodyBuffer = Buffer.from(fallback.trim(), 'utf8');
        return {
          body: Readable.from(bodyBuffer),
          contentType: 'text/plain; charset=utf-8',
          contentLength: bodyBuffer.byteLength,
        };
      }
      throw new BadRequestException('This legacy PowerPoint (.ppt) file cannot be previewed in-app.');
    }
  }

  private async sendVerificationEmailSafe(input: {
    userId: string;
    orgId: string;
    name?: string;
    emailId?: string;
    enrollmentId?: string | null;
    role?: string;
  }): Promise<void> {
    if (!this.notificationsService || !input.emailId) {
      return;
    }
    try {
      await this.notificationsService.sendUserVerificationEmail(input);
    } catch (error) {
      this.logger.warn(
        `Verification email failed for user ${input.userId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
