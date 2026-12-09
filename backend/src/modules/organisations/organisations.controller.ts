import { ParseEnumPipe, ValidationPipe, Body, Controller, ForbiddenException, Get, Param, ParseBoolPipe, ParseUUIDPipe, Post, Put, Query, Req, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthGuard } from '../../common/guards/auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Permissions } from '../../utils/decorators/permission.decorator';
import {
  CreateBranchAPI,
  CreateClassAPI,
  CreateBranchClassAPI,
  UpdateBranchClassAPI,
  CreateClassBatchAPI,
  CreateClassSectionAPI,
  CreateClassSubjectMappingAPI,
  CreateSectionSubjectMappingAPI,
  ListSectionSubjectsAPI,
  CreateBatchSubjectMappingAPI,
  ListBatchSubjectsAPI,
  CreateOrgAcademicSessionAPI,
  CreateOrganisationAPI,
  AddStudentToOrgAPI,
  AddExistingStudentToBatchAPI,
  UpdateBranchStudentAPI,
  GetBranchStudentListAPI,
  GetStudentListAPI,
  GetStudentAttendanceAPI,
  SetStudentAttendanceAPI,
  AddOrganisationStaffAPI,
  AssignBranchSubjectAPI,
  CreateSubjectAPI,
  GetBranchByIdAPI,
  MyTeachingClassesAPI,
  GetBranchListByOrgIdAPI,
  GetOrganisationStaffAPI,
  GetOrganisationStaffPageAPI,
  GetClassListByOrgIdAPI,
  GetClassListByBranchAPI,
  GetClassBatchListAPI,
  GetClassSectionListAPI,
  GetOrganisationByIdAPI,
  GetOrganisationAdminsAPI,
  GetOrgAcademicSessionByIdAPI,
  GetOrgAcademicSessionListAPI,
  GetSubjectByIdAPI,
  GetSubjectListByOrgIdAPI,
  UpdateBranchAPI,
  UpdateOrganisationStaffAPI,
  UpdateClassAPI,
  UpdateClassBatchAPI,
  UpdateClassSectionAPI,
  UpdateClassSubjectMappingAPI,
  UpdateSectionSubjectMappingAPI,
  UpdateBatchSubjectMappingAPI,
  UpdateOrgAcademicSessionAPI,
  UpdateSubjectAPI,
  UpdateOrganisationAPI,
  GetClassSyllabusAPI,
  SetClassSyllabusAPI,
  GetTeacherSyllabusAPI,
  StartSyllabusTopicAPI,
  StudentDashboardAPI,
  StudentClassesAPI,
  StudentSubjectSyllabusAPI,
  StudentSubjectAttendanceAPI,
  StudentSubjectStudyMaterialsAPI,
  CompleteSyllabusTopicAPI,
  CreateOrgPageAPI,
  GetOrgPageAPI,
  GetOrgPageByStubAPI,
  CheckOrgPageStubAPI,
  UpdateOrgPageAPI,
  GetStudyMaterialsAPI,
  CreateStudyMaterialAPI,
  UpdateStudyMaterialAPI,
  GetStudyMaterialAiDocumentsAPI,
  ProcessStudyMaterialAiAPI,
  ViewStudyMaterialAPI,
  StudentStudyMaterialContentAPI,
} from '../../utils/routes/organisation.routes';
import { CreateOrganisationDto, OrganisationAdminDto, OrganisationDto, UpdateOrganisationDto } from './dtos/organisation.dto';
import { CheckOrgPageStubDto, CreateOrgPageDto, OrgPageDto, UpdateOrgPageDto } from './dtos/org-page.dto';
import { BranchDto, CreateBranchRequestDto, UpdateBranchDto } from './dtos/branch.dto';
import { AddOrganisationStaffDto, OrganisationStaffDto, UpdateOrganisationStaffDto, OrganisationStaffPageDto, StaffPageQueryDto } from './dtos/organisation-staff.dto';
import { ClassDto, CreateClassRequestDto, TeachingClassDto, UpdateClassDto } from './dtos/class.dto';
import { ClassSectionDto, CreateClassSectionRequestDto, UpdateClassSectionDto } from './dtos/class-section.dto';
import { ClassBatchDto, CreateClassBatchRequestDto, UpdateClassBatchDto } from './dtos/class-batch.dto';
import {
  CreateOrgAcademicSessionRequestDto,
  OrgAcademicSessionDto,
  UpdateOrgAcademicSessionDto,
} from './dtos/org-academic-session.dto';
import { AssignBranchSubjectDto, CreateSubjectRequestDto, SubjectDto, UpdateSubjectDto } from './dtos/subject.dto';
import {
  ClassSubjectMappingDto,
  CreateClassSubjectMappingRequestDto,
  UpdateClassSubjectMappingDto,
} from './dtos/class-subject-mapping.dto';
import {
  CreateSectionSubjectMappingRequestDto, SectionSubjectDto, SectionSubjectMappingDto, UpdateSectionSubjectMappingDto,
} from './dtos/section-subject-mapping.dto';
import {
  BatchSubjectDto, BatchSubjectMappingDto, CreateBatchSubjectMappingRequestDto, UpdateBatchSubjectMappingDto,
} from './dtos/batch-subject-mapping.dto';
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
import {
  ClassSyllabusDto,
  GetClassSyllabusQueryDto,
  GetTeacherSyllabusQueryDto,
  SetClassSyllabusDto,
  TeacherSyllabusDto,
  TeacherSyllabusTopicActionDto,
  TeacherSyllabusTopicDto,
} from './dtos/syllabus.dto';
import { StudentDashboardDto } from './dtos/student-dashboard.dto';
import { StudentClassesResponseDto } from './dtos/student-classes.dto';
import {
  CreateStudyMaterialDto,
  GetStudyMaterialAiDocumentsQueryDto,
  GetStudyMaterialsQueryDto,
  ProcessStudyMaterialAiResponseDto,
  StudyMaterialAiDocumentDto,
  StudyMaterialItemDto,
  StudyMaterialPageDto,
  UpdateStudyMaterialDto,
} from './dtos/study-material.dto';
import { OrganisationsService } from './organisations.service';

@ApiTags('organisations')
@ApiBearerAuth()
@UseGuards(AuthGuard, PermissionsGuard)
@Controller('organisations')
export class OrganisationsController {
  constructor(private readonly organisationsService: OrganisationsService) {}

  private requireOrgId(req: any): string {
    if (!req.user?.orgId) {
      throw new ForbiddenException('Organisation context is required');
    }
    return req.user.orgId;
  }

  private requireBranchAccess(req: any, branchId: string): string {
    const orgId = this.requireOrgId(req);
    this.assertBranchAccess(req, orgId, branchId);
    return orgId;
  }

  private assertOrganisationAccess(req: any, orgId: string): void {
    if (!req.user?.orgId || req.user.orgId !== orgId) {
      throw new ForbiddenException('You do not have access to this organisation');
    }
  }

  private assertBranchAccess(req: any, orgId: string, branchId: string): void {
    this.assertOrganisationAccess(req, orgId);
    if (req.user?.roles?.includes('branch_manager') && (!req.user.branchId || req.user.branchId !== branchId)) {
      throw new ForbiddenException('You do not have access to this branch');
    }
  }

  private assertNotBranchManager(req: any): void {
    if (req.user?.roles?.includes('branch_manager')) {
      throw new ForbiddenException('This action is only available to organisation administrators');
    }
  }

  // Organisations
  @Post(CreateOrganisationAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...CreateOrganisationAPI.permissions)
  @ApiOperation({ summary: 'Create an organisation (super_admin only)' })
  @ApiResponse({ status: 201, type: OrganisationDto })
  create(@Req() req: any, @Body() data: CreateOrganisationDto): Promise<OrganisationDto> {
    return this.organisationsService.createOrg(data, req.user.uid);
  }

  @Get('current')
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...GetOrganisationByIdAPI.permissions)
  @ApiOperation({ summary: 'Get the current user’s organisation' })
  @ApiResponse({ status: 200, type: OrganisationDto })
  findCurrentOrg(
    @Req() req: any,
    @Query('includeCounts', new ParseBoolPipe({ optional: true })) includeCounts?: boolean,
  ): Promise<OrganisationDto> {
    const orgId = this.requireOrgId(req);
    if (includeCounts) {
      this.assertNotBranchManager(req);
      return this.organisationsService.getOrganisationOverview(orgId);
    }
    return this.organisationsService.findOrgById(orgId);
  }

  @Get(GetOrganisationByIdAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...GetOrganisationByIdAPI.permissions)
  @ApiOperation({ summary: 'Get an organisation by UUID' })
  @ApiResponse({ status: 200, type: OrganisationDto })
  findOrgById(
    @Req() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('includeCounts', new ParseBoolPipe({ optional: true })) includeCounts?: boolean,
  ): Promise<OrganisationDto> {
    this.assertOrganisationAccess(req, id);
    if (includeCounts) {
      this.assertNotBranchManager(req);
      return this.organisationsService.getOrganisationOverview(id);
    }
    return this.organisationsService.findOrgById(id);
  }

  @Get()
  @Permissions(...GetOrganisationByIdAPI.permissions)
  @ApiOperation({ summary: 'List all organisations (super_admin only)' })
  @ApiResponse({ status: 200, type: [OrganisationDto] })
  findOrganisationList(@Req() req: any): Promise<OrganisationDto[]> {
    if (!req.user?.roles?.includes('super_admin')) {
      throw new ForbiddenException('Only super administrators can list all organisations');
    }
    return this.organisationsService.findOrganisationList();
  }

  @Get(GetOrganisationAdminsAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...GetOrganisationAdminsAPI.permissions)
  @ApiOperation({ summary: 'List org_admin users for an organisation (super_admin only)' })
  @ApiResponse({ status: 200, type: [OrganisationAdminDto] })
  findOrganisationAdmins(@Req() req: any, @Param('orgId', ParseUUIDPipe) orgId: string): Promise<OrganisationAdminDto[]> {
    return this.organisationsService.findOrganisationAdmins(req.user.uid, orgId);
  }

  @Put(UpdateOrganisationAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...UpdateOrganisationAPI.permissions)
  @ApiOperation({ summary: 'Update an organisation' })
  @ApiResponse({ status: 200, type: OrganisationDto })
  update(
    @Req() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: UpdateOrganisationDto,
  ): Promise<OrganisationDto> {
    this.assertOrganisationAccess(req, id);
    this.assertNotBranchManager(req);
    return this.organisationsService.updateOrg(id, data, req.user.uid);
  }


  // Branches
  @Post(CreateBranchAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...CreateBranchAPI.permissions)
  @ApiOperation({ summary: 'Create a branch for an organisation' })
  @ApiResponse({ status: 201, type: BranchDto })
  createBranch(
    @Req() req: any,
    @Body() data: CreateBranchRequestDto,
  ): Promise<BranchDto> {
    const orgId = this.requireOrgId(req);
    return this.organisationsService.createBranch({ ...data, orgId }, req.user.uid);
  }

  @Put(UpdateBranchAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...UpdateBranchAPI.permissions)
  @ApiOperation({ summary: 'Update a branch' })
  @ApiResponse({ status: 200, type: BranchDto })
  updateBranch(
    @Req() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: UpdateBranchDto,
  ): Promise<BranchDto> {
    this.assertNotBranchManager(req);
    return this.organisationsService.updateBranch(id, data, req.user.uid);
  }

  @Get(GetBranchByIdAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...GetBranchByIdAPI.permissions)
  @ApiOperation({ summary: 'Get a branch by UUID' })
  @ApiResponse({ status: 200, type: BranchDto })
  getBranchById(@Req() req: any, @Param('id', ParseUUIDPipe) id: string): Promise<BranchDto> {
    if (req.user?.roles?.includes('branch_manager') && req.user.branchId !== id) {
      throw new ForbiddenException('You do not have access to this branch');
    }
    return this.organisationsService.getBranchById(id);
  }

  @Get(GetBranchListByOrgIdAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...GetBranchListByOrgIdAPI.permissions)
  @ApiOperation({ summary: 'List branches for an organisation' })
  @ApiResponse({ status: 200, type: [BranchDto] })
  getBranchListByOrgId(@Req() req: any): Promise<BranchDto[]> {
    const orgId = this.requireOrgId(req);
    if (req.user?.roles?.includes('branch_manager')) return this.organisationsService.getBranchById(req.user.branchId).then((branch) => [branch]);
    return this.organisationsService.getBranchListByOrgId(orgId);
  }

  @Get('/branches/:branchId/summary')
  @Permissions(...GetBranchByIdAPI.permissions, ...GetClassListByBranchAPI.permissions)
  getBranchSummary(
    @Req() req: any,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Query('countsOnly', new ParseBoolPipe({ optional: true })) countsOnly?: boolean,
  ) {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.getBranchSummary(orgId, branchId, countsOnly);
  }

  @Get(GetOrganisationStaffAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...GetOrganisationStaffAPI.permissions)
  @ApiOperation({ summary: 'List staff for an organisation' })
  @ApiResponse({ status: 200, type: [OrganisationStaffDto] })
  getOrganisationStaff(@Req() req: any,
    @Query('branchId', new ParseUUIDPipe({ optional: true })) branchId?: string,
  ): Promise<OrganisationStaffDto[]> {
    const orgId = this.requireOrgId(req);
    if (branchId) this.assertBranchAccess(req, orgId, branchId);
    const scopedBranch = req.user?.roles?.includes('branch_manager') ? req.user.branchId : branchId;
    if (req.user?.roles?.includes('branch_manager') && !scopedBranch) return Promise.resolve([]);
    return this.organisationsService.getOrganisationStaff(orgId, scopedBranch);
  }

  @Get(GetOrganisationStaffPageAPI.path)
  @Permissions(...GetOrganisationStaffPageAPI.permissions)
  @ApiOperation({ summary: 'List a page of staff, optionally filtered by branch-level role' })
  @ApiResponse({ status: 200, type: OrganisationStaffPageDto })
  getOrganisationStaffPage(
    @Req() req: { user: { orgId: string; roles: string[]; branchId: string | null } },
    @Query(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true })) query: StaffPageQueryDto,
  ): Promise<OrganisationStaffPageDto> {
    const orgId = this.requireOrgId(req);
    if (req.user.roles.includes('branch_manager')) {
      const branchId = req.user.branchId;
      if (!branchId) throw new ForbiddenException('No branch is assigned to this account');
      this.assertBranchAccess(req, orgId, query.branchId ?? branchId);
      return this.organisationsService.getOrganisationStaffPage(orgId, { ...query, branchId });
    }
    return this.organisationsService.getOrganisationStaffPage(orgId, query);
  }

  @Put(UpdateOrganisationStaffAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...UpdateOrganisationStaffAPI.permissions)
  @ApiOperation({ summary: 'Update a staff member in an organisation' })
  @ApiResponse({ status: 200, type: OrganisationStaffDto })
  async updateOrganisationStaff(
    @Req() req: any,
    @Body() data: UpdateOrganisationStaffDto,
  ): Promise<OrganisationStaffDto> {
    const orgId = data.orgId ?? req.user.orgId;
    this.assertOrganisationAccess(req, orgId);
    const payload = { ...data, orgId };
    if (req.user.roles?.includes('branch_manager')) {
      const branchId = req.user.branchId;
      if (!branchId || (data.branchId !== undefined && data.branchId !== branchId)) {
        throw new ForbiddenException('You do not have access to this branch');
      }
      return this.organisationsService.updateOrganisationStaff(payload, branchId);
    }
    return this.organisationsService.updateOrganisationStaff(payload);
  }

  @Post(AddOrganisationStaffAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...AddOrganisationStaffAPI.permissions)
  @ApiOperation({ summary: 'Add a staff member to an organisation branch' })
  @ApiResponse({ status: 201, type: OrganisationStaffDto })
  addOrganisationStaff(@Req() req: any, @Body() data: AddOrganisationStaffDto): Promise<OrganisationStaffDto> {
    const orgId = data.orgId ?? req.user.orgId;
    this.assertBranchAccess(req, orgId, data.branchId);
    return this.organisationsService.addOrganisationStaff({ ...data, orgId });
  }

  @Get(MyTeachingClassesAPI.path)
  @Permissions(...MyTeachingClassesAPI.permissions)
  @ApiOperation({ summary: 'List classes and subjects assigned to the signed-in teacher in a branch' })
  @ApiResponse({ status: 200, type: TeachingClassDto, isArray: true })
  teachingClasses(
    @Req() req: { user: { uid: string; orgId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
  ): Promise<TeachingClassDto[]> {
    const orgId = this.requireOrgId(req);
    if (!req.user.roles.includes('teacher')) throw new ForbiddenException('Select a teaching assignment');
    return this.organisationsService.teachingClasses(orgId, branchId, req.user.uid);
  }

  // classes
  @Post(CreateBranchClassAPI.path)
  @Permissions(...CreateBranchClassAPI.permissions)
  createBranchClass(
    @Req() req: any,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() data: CreateClassRequestDto,
  ): Promise<ClassDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.createBranchClass(orgId, branchId, data);
  }

  @Put(UpdateBranchClassAPI.path)
  @Permissions(...UpdateBranchClassAPI.permissions)
  updateBranchClass(
    @Req() req: any,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: UpdateClassDto,
  ): Promise<ClassDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    const isBranchManager = Boolean(req.user?.roles?.includes('branch_manager'));
    return this.organisationsService.updateBranchClass(orgId, branchId, id, data, isBranchManager);
  }

  @Post(CreateClassAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...CreateClassAPI.permissions)
  @ApiOperation({ summary: 'Create a class for an organisation' })
  @ApiResponse({ status: 201, type: ClassDto })
  createClass(
    @Req() req: any,
    @Body() data: CreateClassRequestDto,
  ): Promise<ClassDto> {
    this.assertNotBranchManager(req);
    const orgId = this.requireOrgId(req);
    return this.organisationsService.createClass({ ...data, orgId });
  }

  @Put(UpdateClassAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...UpdateClassAPI.permissions)
  @ApiOperation({ summary: 'Update a class' })
  @ApiResponse({ status: 200, type: ClassDto })
  updateClass(
    @Req() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: UpdateClassDto,
  ): Promise<ClassDto> {
    this.assertNotBranchManager(req);
    const orgId = this.requireOrgId(req);
    return this.organisationsService.updateClass(orgId, id, data);
  }

  @Get(GetClassListByOrgIdAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...GetClassListByOrgIdAPI.permissions)
  @ApiOperation({ summary: 'List classes for an organisation' })
  @ApiResponse({ status: 200, type: [ClassDto] })
  getClassListByOrgId(@Req() req: any): Promise<ClassDto[]> {
    const orgId = this.requireOrgId(req);
    this.assertNotBranchManager(req);
    return this.organisationsService.getClassListByOrgId(orgId);
  }

  @Get(GetClassListByBranchAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...GetClassListByBranchAPI.permissions)
  @ApiOperation({ summary: 'List classes mapped to a branch in an organisation' })
  @ApiResponse({ status: 200, type: [ClassDto] })
  getClassListByBranch(
    @Req() req: any,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Query('classId', new ParseUUIDPipe({ optional: true })) classId?: string,
  ): Promise<ClassDto[]> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.getClassListByBranch(orgId, branchId, classId);
  }

  //sections
  @Post(CreateClassSectionAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...CreateClassSectionAPI.permissions)
  @ApiOperation({ summary: 'Create a section for a class in a branch' })
  @ApiResponse({ status: 201, type: ClassSectionDto })
  createClassSection(
    @Req() req: any,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() data: CreateClassSectionRequestDto,
  ): Promise<ClassSectionDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.createClassSection({ ...data, orgId, branchId });
  }

  @Put(UpdateClassSectionAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...UpdateClassSectionAPI.permissions)
  @ApiOperation({ summary: 'Update a class section' })
  @ApiResponse({ status: 200, type: ClassSectionDto })
  updateClassSection(
    @Req() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() data: UpdateClassSectionDto,
  ): Promise<ClassSectionDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.updateClassSection(id, orgId, branchId, data);
  }

  @Get(GetClassSectionListAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...GetClassSectionListAPI.permissions)
  @ApiOperation({ summary: 'List class sections by organisation and branch' })
  @ApiResponse({ status: 200, type: [ClassSectionDto] })
  getClassSectionList(
    @Req() req: any,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Query('classId', new ParseUUIDPipe({ optional: true })) classId?: string,
  ): Promise<ClassSectionDto[]> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.getClassSectionList(orgId, branchId, classId);
  }

  // batches
  @Post(CreateClassBatchAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...CreateClassBatchAPI.permissions)
  @ApiOperation({ summary: 'Create a class batch in a branch and academic session' })
  @ApiResponse({ status: 201, type: ClassBatchDto })
  createClassBatch(
    @Req() req: any,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('academicSessionId', ParseUUIDPipe) academicSessionId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })) data: CreateClassBatchRequestDto,
  ): Promise<ClassBatchDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.createClassBatch({ ...data, orgId, branchId, academicSessionId });
  }

  @Put(UpdateClassBatchAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...UpdateClassBatchAPI.permissions)
  @ApiOperation({ summary: 'Update a class batch' })
  @ApiResponse({ status: 200, type: ClassBatchDto })
  updateClassBatch(
    @Req() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('academicSessionId', ParseUUIDPipe) academicSessionId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })) data: UpdateClassBatchDto,
  ): Promise<ClassBatchDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.updateClassBatch(id, orgId, branchId, academicSessionId, data);
  }

  @Get(GetClassBatchListAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...GetClassBatchListAPI.permissions)
  @ApiOperation({ summary: 'List class batches by organisation, branch, and academic session' })
  @ApiResponse({ status: 200, type: [ClassBatchDto] })
  getClassBatchList(
    @Req() req: any,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('academicSessionId', ParseUUIDPipe) academicSessionId: string,
    @Query('classId', new ParseUUIDPipe({ optional: true })) classId?: string,
  ): Promise<ClassBatchDto[]> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.getClassBatchList(orgId, branchId, academicSessionId, classId);
  }

  // academic sessions
  @Post(CreateOrgAcademicSessionAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...CreateOrgAcademicSessionAPI.permissions)
  @ApiOperation({ summary: 'Create an academic session for an organisation' })
  @ApiResponse({ status: 201, type: OrgAcademicSessionDto })
  createOrgAcademicSession(
    @Req() req: any,
    @Body() data: CreateOrgAcademicSessionRequestDto,
  ): Promise<OrgAcademicSessionDto> {
    const orgId = this.requireOrgId(req);
    this.assertNotBranchManager(req);
    return this.organisationsService.createOrgAcademicSession({ ...data, orgId });
  }

  @Put(UpdateOrgAcademicSessionAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...UpdateOrgAcademicSessionAPI.permissions)
  @ApiOperation({ summary: 'Update an organisation academic session' })
  @ApiResponse({ status: 200, type: OrgAcademicSessionDto })
  updateOrgAcademicSession(
    @Req() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: UpdateOrgAcademicSessionDto,
  ): Promise<OrgAcademicSessionDto> {
    const orgId = this.requireOrgId(req);
    this.assertNotBranchManager(req);
    return this.organisationsService.updateOrgAcademicSession(orgId, id, data);
  }

  @Get(GetOrgAcademicSessionListAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...GetOrgAcademicSessionListAPI.permissions)
  @ApiOperation({ summary: 'List academic sessions for an organisation' })
  @ApiResponse({ status: 200, type: [OrgAcademicSessionDto] })
  getOrgAcademicSessionList(@Req() req: any): Promise<OrgAcademicSessionDto[]> {
    const orgId = this.requireOrgId(req);
    return this.organisationsService.getOrgAcademicSessionList(orgId);
  }

  @Get(GetOrgAcademicSessionByIdAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...GetOrgAcademicSessionByIdAPI.permissions)
  @ApiOperation({ summary: 'Get an organisation academic session by UUID' })
  @ApiResponse({ status: 200, type: OrgAcademicSessionDto })
  getOrgAcademicSessionById(
    @Req() req: any,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<OrgAcademicSessionDto> {
    const orgId = this.requireOrgId(req);
    return this.organisationsService.getOrgAcademicSessionById(orgId, id);
  }

  // subjects
  @Post(AssignBranchSubjectAPI.path)
  @Permissions(...AssignBranchSubjectAPI.permissions)
  @ApiOperation({ summary: 'Assign an organisation subject to a branch' })
  assignBranchSubject(
    @Req() req: Request,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })) data: AssignBranchSubjectDto,
  ): Promise<void> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.assignBranchSubject(orgId, branchId, data.subjectId);
  }

  @Post(CreateSubjectAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...CreateSubjectAPI.permissions)
  @ApiOperation({ summary: 'Create a subject for an organisation' })
  @ApiResponse({ status: 201, type: SubjectDto })
  createSubject(
    @Req() req: any,
    @Body() data: CreateSubjectRequestDto,
  ): Promise<SubjectDto> {
    const orgId = this.requireOrgId(req);
    this.assertNotBranchManager(req);
    return this.organisationsService.createSubject({ ...data, orgId });
  }

  @Put(UpdateSubjectAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...UpdateSubjectAPI.permissions)
  @ApiOperation({ summary: 'Update a subject' })
  @ApiResponse({ status: 200, type: SubjectDto })
  updateSubject(
    @Req() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: UpdateSubjectDto,
  ): Promise<SubjectDto> {
    const orgId = this.requireOrgId(req);
    return this.organisationsService.updateSubject(orgId, id, data);
  }

  @Get(GetSubjectListByOrgIdAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...GetSubjectListByOrgIdAPI.permissions)
  @ApiOperation({ summary: 'List subjects for an organisation' })
  @ApiResponse({ status: 200, type: [SubjectDto] })
  getSubjectListByOrgId(
    @Req() req: Request,
    @Query('branchId', new ParseUUIDPipe({ optional: true })) branchId?: string,
  ): Promise<SubjectDto[]> {
    const orgId = branchId ? this.requireBranchAccess(req, branchId) : this.requireOrgId(req);
    return this.organisationsService.getSubjectListByOrgId(orgId, branchId);
  }

  @Get(GetSubjectByIdAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...GetSubjectByIdAPI.permissions)
  @ApiOperation({ summary: 'Get a subject by UUID' })
  @ApiResponse({ status: 200, type: SubjectDto })
  getSubjectById(
    @Req() req: any,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<SubjectDto> {
    const orgId = this.requireOrgId(req);
    return this.organisationsService.getSubjectById(orgId, id);
  }

  // class subject mappings
  @Post(CreateClassSubjectMappingAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...CreateClassSubjectMappingAPI.permissions)
  @ApiOperation({ summary: 'Map a subject to a class' })
  @ApiResponse({ status: 201, type: ClassSubjectMappingDto })
  createClassSubjectMapping(
    @Req() req: any,
    @Body() data: CreateClassSubjectMappingRequestDto,
  ): Promise<ClassSubjectMappingDto> {
    const orgId = this.requireOrgId(req);
    return this.organisationsService.createClassSubjectMapping({ ...data, orgId });
  }

  @Put(UpdateClassSubjectMappingAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...UpdateClassSubjectMappingAPI.permissions)
  @ApiOperation({ summary: 'Update a class subject mapping' })
  @ApiResponse({ status: 200, type: ClassSubjectMappingDto })
  updateClassSubjectMapping(
    @Req() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: UpdateClassSubjectMappingDto,
  ): Promise<ClassSubjectMappingDto> {
    const orgId = this.requireOrgId(req);
    const actorBranchId = req.user?.branchId as string | undefined;
    if (data.branchId) {
      this.assertBranchAccess(req, orgId, data.branchId);
    }
    if (req.user?.roles?.includes('branch_manager') && !actorBranchId) {
      throw new ForbiddenException('You do not have access to this branch');
    }
    return this.organisationsService.updateClassSubjectMapping(orgId, id, data, actorBranchId);
  }

  // section subject mappings
  @Get(ListSectionSubjectsAPI.path)
  @Permissions(...ListSectionSubjectsAPI.permissions)
  @ApiResponse({ status: 200, type: [SectionSubjectDto] })
  listSectionSubjects(
    @Req() req: Request,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('academicSessionId', ParseUUIDPipe) academicSessionId: string,
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
  ): Promise<SectionSubjectDto[]> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.listSectionSubjects(orgId, branchId, academicSessionId, sectionId);
  }

  @Post(CreateSectionSubjectMappingAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...CreateSectionSubjectMappingAPI.permissions)
  @ApiOperation({ summary: 'Assign a branch subject to a section for the active academic session' })
  @ApiResponse({ status: 201, type: SectionSubjectMappingDto })
  createSectionSubjectMapping(
    @Req() req: any,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('academicSessionId', ParseUUIDPipe) academicSessionId: string,
    @Body() data: CreateSectionSubjectMappingRequestDto,
  ): Promise<SectionSubjectMappingDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.createSectionSubjectMapping({ ...data, orgId, branchId, academicSessionId });
  }

  @Put(UpdateSectionSubjectMappingAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...UpdateSectionSubjectMappingAPI.permissions)
  @ApiOperation({ summary: 'Update a section subject assignment' })
  @ApiResponse({ status: 200, type: SectionSubjectMappingDto })
  updateSectionSubjectMapping(
    @Req() req: any,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('academicSessionId', ParseUUIDPipe) academicSessionId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: UpdateSectionSubjectMappingDto,
  ): Promise<SectionSubjectMappingDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.updateSectionSubjectMapping(orgId, branchId, academicSessionId, id, data);
  }

  // batch subject mappings
  @Get(ListBatchSubjectsAPI.path)
  @Permissions(...ListBatchSubjectsAPI.permissions)
  @ApiResponse({ status: 200, type: [BatchSubjectDto] })
  listBatchSubjects(
    @Req() req: Request,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('academicSessionId', ParseUUIDPipe) academicSessionId: string,
    @Param('batchId', ParseUUIDPipe) batchId: string,
  ): Promise<BatchSubjectDto[]> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.listBatchSubjects(orgId, branchId, academicSessionId, batchId);
  }

  @Post(CreateBatchSubjectMappingAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...CreateBatchSubjectMappingAPI.permissions)
  @ApiOperation({ summary: 'Assign a subject and teacher to a batch' })
  @ApiResponse({ status: 201, type: BatchSubjectMappingDto })
  createBatchSubjectMapping(
    @Req() req: any,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('academicSessionId', ParseUUIDPipe) academicSessionId: string,
    @Body() data: CreateBatchSubjectMappingRequestDto,
  ): Promise<BatchSubjectMappingDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.createBatchSubjectMapping({ ...data, orgId, branchId, academicSessionId });
  }

  @Put(UpdateBatchSubjectMappingAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...UpdateBatchSubjectMappingAPI.permissions)
  @ApiOperation({ summary: 'Update a batch subject assignment' })
  @ApiResponse({ status: 200, type: BatchSubjectMappingDto })
  updateBatchSubjectMapping(
    @Req() req: any,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('academicSessionId', ParseUUIDPipe) academicSessionId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: UpdateBatchSubjectMappingDto,
  ): Promise<BatchSubjectMappingDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.updateBatchSubjectMapping(orgId, branchId, academicSessionId, id, data);
  }

  @Get(GetBranchStudentListAPI.path)
  @Permissions(...GetBranchStudentListAPI.permissions)
  @ApiOperation({ summary: 'List active students belonging to a branch' })
  getBranchStudentList(
    @Req() req: { user: { orgId: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Query(new ValidationPipe({ transform: true, whitelist: true })) query: BranchStudentListQueryDto,
  ): Promise<BranchStudentListPage> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.getBranchStudentList(orgId, branchId, query);
  }

  @Post(AddExistingStudentToBatchAPI.path)
  @Permissions(...AddExistingStudentToBatchAPI.permissions)
  @ApiOperation({ summary: 'Add an existing student of the same branch to a batch' })
  @ApiResponse({ status: 201, type: AddExistingStudentToBatchResultDto })
  addExistingStudentToBatch(
    @Req() req: { user: { orgId: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Body(new ValidationPipe({ whitelist: true })) data: AddExistingStudentToBatchDto,
  ): Promise<AddExistingStudentToBatchResultDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.addExistingStudentToBatch(orgId, branchId, batchId, data);
  }

  @Put(UpdateBranchStudentAPI.path)
  @Permissions(...UpdateBranchStudentAPI.permissions)
  @ApiOperation({ summary: 'Update a student user and move them to another class or batch/section' })
  @ApiResponse({ status: 200, type: UpdateBranchStudentResultDto })
  updateBranchStudent(
    @Req() req: { user: { orgId: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })) data: UpdateBranchStudentDto,
  ): Promise<UpdateBranchStudentResultDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.updateBranchStudent(
      orgId,
      branchId,
      studentId,
      data,
      req.user.roles.includes('branch_manager'),
    );
  }

  @Get(GetStudentAttendanceAPI.path)
  @Permissions(...GetStudentAttendanceAPI.permissions)
  @ApiOperation({ summary: 'Read present dates in an inclusive date range for an enrolled student' })
  getStudentAttendance(
    @Req() req: { user: { uid: string; orgId: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('groupType', new ParseEnumPipe(StudentGroupType)) groupType: StudentGroupType,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @Query(new ValidationPipe({ whitelist: true, transform: true })) data: AttendanceRangeDto,
  ): Promise<StudentAttendanceHistory> {
    const orgId = this.requireBranchAccess(req, branchId);
    if (!req.user.roles.includes('teacher') || (req.user.branchId && req.user.branchId !== branchId)) {
      throw new ForbiddenException('Select a teaching assignment in this branch');
    }
    return this.organisationsService.getStudentAttendance(orgId, branchId, groupType, groupId, studentId, req.user.uid, data);
  }

  @Put(SetStudentAttendanceAPI.path)
  @Permissions(...SetStudentAttendanceAPI.permissions)
  @ApiOperation({ summary: 'Set subject attendance for an enrolled student' })
  setStudentAttendance(
    @Req() req: { user: { uid: string; orgId: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('groupType', new ParseEnumPipe(StudentGroupType)) groupType: StudentGroupType,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @Body(new ValidationPipe({ whitelist: true })) data: SetStudentAttendanceDto,
  ): Promise<void> {
    const orgId = this.requireBranchAccess(req, branchId);
    if (!req.user.roles.includes('teacher') || (req.user.branchId && req.user.branchId !== branchId)) {
      throw new ForbiddenException('Select a teaching assignment in this branch');
    }
    return this.organisationsService.setStudentAttendance(orgId, branchId, groupType, groupId, studentId, req.user.uid, data);
  }

  @Get(GetStudentListAPI.path)
  @Permissions(...GetStudentListAPI.permissions)
  getStudentList(
    @Req() req: { user: { uid: string; orgId: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('groupType', new ParseEnumPipe(StudentGroupType)) groupType: StudentGroupType,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Query(new ValidationPipe({ transform: true, whitelist: true })) query: StudentListQueryDto,
  ): Promise<StudentListPage> {
    const orgId = this.requireBranchAccess(req, branchId);
    const isAdminOrManager = req.user.roles.some((role) => ['super_admin', 'org_admin', 'branch_manager'].includes(role));
    const teacherUserId = !isAdminOrManager && req.user.roles.includes('teacher') ? req.user.uid : undefined;
    return this.organisationsService.getStudentList(orgId, branchId, groupType, groupId, query, teacherUserId);
  }

  @Post(AddStudentToOrgAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...AddStudentToOrgAPI.permissions)
  @ApiOperation({ summary: 'Create a user and enrol them as a student in an organisation' })
  @ApiResponse({ status: 201, type: AddStudentToOrgResultDto })
  addStudentToOrg(
    @Req() req: { user: { orgId: string; branchId?: string; roles: string[] } },
    @Body(new ValidationPipe({ whitelist: true })) data: AddStudentToOrgDto,
  ): Promise<AddStudentToOrgResultDto> {
    const orgId = this.requireBranchAccess(req, data.branchId);
    return this.organisationsService.addStudentToOrg(orgId, data, req.user.roles.includes('branch_manager'));
  }

  @Get(GetClassSyllabusAPI.path)
  @Permissions(...GetClassSyllabusAPI.permissions)
  @ApiOperation({ summary: 'Get syllabus and topics for a class, subject, and academic session' })
  @ApiResponse({ status: 200, type: ClassSyllabusDto })
  getClassSyllabus(
    @Req() req: { user: { orgId: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('classId', ParseUUIDPipe) classId: string,
    @Query(new ValidationPipe({ transform: true, whitelist: true })) query: GetClassSyllabusQueryDto,
  ): Promise<ClassSyllabusDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.getClassSyllabus(orgId, branchId, classId, query.subjectId, query.academicSessionId);
  }

  @Put(SetClassSyllabusAPI.path)
  @Permissions(...SetClassSyllabusAPI.permissions)
  @ApiOperation({ summary: 'Create or update syllabus and topics for a class, subject, and academic session' })
  @ApiResponse({ status: 200, type: ClassSyllabusDto })
  setClassSyllabus(
    @Req() req: { user: { orgId: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('classId', ParseUUIDPipe) classId: string,
    @Body(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true })) data: SetClassSyllabusDto,
  ): Promise<ClassSyllabusDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    return this.organisationsService.setClassSyllabus(orgId, branchId, classId, data);
  }

  @Get(GetTeacherSyllabusAPI.path)
  @Permissions(...GetTeacherSyllabusAPI.permissions)
  @ApiOperation({ summary: 'Get syllabus topics and progress for a teacher in a section or batch' })
  @ApiResponse({ status: 200, type: TeacherSyllabusDto })
  getTeacherSyllabus(
    @Req() req: { user: { uid: string; orgId: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('classId', ParseUUIDPipe) classId: string,
    @Param('groupType', new ParseEnumPipe(StudentGroupType)) groupType: StudentGroupType,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Query(new ValidationPipe({ transform: true, whitelist: true })) query: GetTeacherSyllabusQueryDto,
  ): Promise<TeacherSyllabusDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    if (!req.user.roles.includes('teacher') || (req.user.branchId && req.user.branchId !== branchId)) {
      throw new ForbiddenException('Select a teaching assignment in this branch');
    }
    return this.organisationsService.getTeacherSyllabus(
      orgId,
      branchId,
      classId,
      groupType,
      groupId,
      req.user.uid,
      query.subjectId,
      query.academicSessionId,
    );
  }

  @Post(StartSyllabusTopicAPI.path)
  @Permissions(...StartSyllabusTopicAPI.permissions)
  @ApiOperation({ summary: 'Mark a syllabus topic as started for a section or batch' })
  @ApiResponse({ status: 201, type: TeacherSyllabusTopicDto })
  startTeacherSyllabusTopic(
    @Req() req: { user: { uid: string; orgId: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('classId', ParseUUIDPipe) classId: string,
    @Param('groupType', new ParseEnumPipe(StudentGroupType)) groupType: StudentGroupType,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('topicId', ParseUUIDPipe) topicId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })) data: TeacherSyllabusTopicActionDto,
  ): Promise<TeacherSyllabusTopicDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    if (!req.user.roles.includes('teacher') || (req.user.branchId && req.user.branchId !== branchId)) {
      throw new ForbiddenException('Select a teaching assignment in this branch');
    }
    return this.organisationsService.startTeacherSyllabusTopic(
      orgId,
      branchId,
      classId,
      groupType,
      groupId,
      topicId,
      req.user.uid,
      data,
    );
  }

  @Post(CompleteSyllabusTopicAPI.path)
  @Permissions(...CompleteSyllabusTopicAPI.permissions)
  @ApiOperation({ summary: 'Mark a started syllabus topic as complete for a section or batch' })
  @ApiResponse({ status: 201, type: TeacherSyllabusTopicDto })
  completeTeacherSyllabusTopic(
    @Req() req: { user: { uid: string; orgId: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('classId', ParseUUIDPipe) classId: string,
    @Param('groupType', new ParseEnumPipe(StudentGroupType)) groupType: StudentGroupType,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('topicId', ParseUUIDPipe) topicId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })) data: TeacherSyllabusTopicActionDto,
  ): Promise<TeacherSyllabusTopicDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    if (!req.user.roles.includes('teacher') || (req.user.branchId && req.user.branchId !== branchId)) {
      throw new ForbiddenException('Select a teaching assignment in this branch');
    }
    return this.organisationsService.completeTeacherSyllabusTopic(
      orgId,
      branchId,
      classId,
      groupType,
      groupId,
      topicId,
      req.user.uid,
      data,
    );
  }

  @Get(StudentDashboardAPI.path)
  @Permissions(...StudentDashboardAPI.permissions)
  @ApiOperation({ summary: 'Get organisation, branch, and active academic session details for the signed-in student' })
  @ApiResponse({ status: 200, type: StudentDashboardDto })
  getStudentDashboard(
    @Req() req: { user: { uid: string; orgId?: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
  ): Promise<StudentDashboardDto> {
    const orgId = this.requireOrgId(req);
    if (!req.user.roles.includes('student') || (req.user.branchId && req.user.branchId !== branchId)) {
      throw new ForbiddenException('You do not have access to this branch');
    }
    return this.organisationsService.getStudentDashboard(orgId, branchId, req.user.uid);
  }

  @Get(StudentClassesAPI.path)
  @Permissions(...StudentClassesAPI.permissions)
  @ApiOperation({ summary: 'Get enrolled class, section/batch, and current session subjects for the signed-in student' })
  @ApiResponse({ status: 200, type: StudentClassesResponseDto })
  getStudentClasses(
    @Req() req: { user: { uid: string; orgId?: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
  ): Promise<StudentClassesResponseDto> {
    const orgId = this.requireOrgId(req);
    if (!req.user.roles.includes('student') || (req.user.branchId && req.user.branchId !== branchId)) {
      throw new ForbiddenException('You do not have access to this branch');
    }
    return this.organisationsService.getStudentClasses(orgId, branchId, req.user.uid);
  }

  @Get(StudentSubjectSyllabusAPI.path)
  @Permissions(...StudentSubjectSyllabusAPI.permissions)
  @ApiOperation({ summary: 'Get syllabus and progress for a subject in the signed-in student section or batch' })
  @ApiResponse({ status: 200, type: TeacherSyllabusDto })
  getStudentSubjectSyllabus(
    @Req() req: { user: { uid: string; orgId?: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('groupType', new ParseEnumPipe(StudentGroupType)) groupType: StudentGroupType,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Query(new ValidationPipe({ transform: true, whitelist: true })) query: GetTeacherSyllabusQueryDto,
  ): Promise<TeacherSyllabusDto> {
    const orgId = this.requireOrgId(req);
    if (!req.user.roles.includes('student') || (req.user.branchId && req.user.branchId !== branchId)) {
      throw new ForbiddenException('You do not have access to this branch');
    }
    return this.organisationsService.getStudentSubjectSyllabus(
      orgId,
      branchId,
      req.user.uid,
      groupType,
      groupId,
      query.subjectId,
    );
  }

  @Get(StudentSubjectAttendanceAPI.path)
  @Permissions(...StudentSubjectAttendanceAPI.permissions)
  @ApiOperation({ summary: 'Get attendance calendar dates for the signed-in student in a subject' })
  getStudentOwnAttendance(
    @Req() req: { user: { uid: string; orgId?: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('groupType', new ParseEnumPipe(StudentGroupType)) groupType: StudentGroupType,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Query(new ValidationPipe({ transform: true, whitelist: true })) query: AttendanceRangeDto,
  ): Promise<StudentAttendanceHistory> {
    const orgId = this.requireOrgId(req);
    if (!req.user.roles.includes('student') || (req.user.branchId && req.user.branchId !== branchId)) {
      throw new ForbiddenException('You do not have access to this branch');
    }
    return this.organisationsService.getStudentOwnAttendance(orgId, branchId, req.user.uid, groupType, groupId, query);
  }

  @Get(StudentSubjectStudyMaterialsAPI.path)
  @Permissions(...StudentSubjectStudyMaterialsAPI.permissions)
  @ApiOperation({ summary: 'Get active study materials and question papers for a subject in the signed-in student class' })
  @ApiResponse({ status: 200, type: StudyMaterialPageDto })
  getStudentSubjectStudyMaterials(
    @Req() req: { user: { uid: string; orgId?: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('groupType', new ParseEnumPipe(StudentGroupType)) groupType: StudentGroupType,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Query(new ValidationPipe({ transform: true, whitelist: true })) query: GetStudyMaterialsQueryDto,
  ): Promise<StudyMaterialPageDto> {
    const orgId = this.requireOrgId(req);
    if (!req.user.roles.includes('student') || (req.user.branchId && req.user.branchId !== branchId)) {
      throw new ForbiddenException('You do not have access to this branch');
    }
    return this.organisationsService.getStudentSubjectStudyMaterials(
      orgId,
      branchId,
      req.user.uid,
      groupType,
      groupId,
      query,
    );
  }

  @Get(StudentStudyMaterialContentAPI.path)
  @Permissions(...StudentStudyMaterialContentAPI.permissions)
  @ApiOperation({ summary: 'View an authorised study material inside the application' })
  async getStudentStudyMaterialContent(
    @Req() req: { user: { uid: string; orgId?: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('groupType', new ParseEnumPipe(StudentGroupType)) groupType: StudentGroupType,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('materialId', ParseUUIDPipe) materialId: string,
  ): Promise<StreamableFile> {
    const orgId = this.requireOrgId(req);
    if (!req.user.roles.includes('student') || (req.user.branchId && req.user.branchId !== branchId)) {
      throw new ForbiddenException('You do not have access to this branch');
    }
    const file = await this.organisationsService.getStudentStudyMaterialContent(
      orgId,
      branchId,
      req.user.uid,
      groupType,
      groupId,
      materialId,
    );
    return new StreamableFile(file.body, {
      type: file.contentType,
      ...(file.contentLength !== undefined ? { length: file.contentLength } : {}),
      disposition: 'inline',
    });
  }

  @Post(CreateOrgPageAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...CreateOrgPageAPI.permissions)
  @ApiOperation({ summary: 'Create an active organisation page (org_admin only, one active page per org)' })
  @ApiResponse({ status: 201, type: OrgPageDto })
  createOrgPage(
    @Req() req: { user: { uid: string; orgId?: string; roles?: string[] } },
    @Body() data: CreateOrgPageDto,
  ): Promise<OrgPageDto> {
    const orgId = this.requireOrgId(req);
    this.assertNotBranchManager(req);
    if (!req.user?.roles?.includes('org_admin')) {
      throw new ForbiddenException('Only organisation administrators can create an organisation page');
    }
    return this.organisationsService.createOrgPage(orgId, data);
  }

  @Get(GetOrgPageAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...GetOrgPageAPI.permissions)
  @ApiOperation({ summary: 'Get the active organisation page for the signed-in user organisation with permanent public image URLs' })
  @ApiResponse({ status: 200, type: OrgPageDto })
  getOrgPage(
    @Req() req: { user: { uid: string; orgId?: string; roles?: string[] } },
  ): Promise<OrgPageDto> {
    const orgId = this.requireOrgId(req);
    return this.organisationsService.getOrgPageByOrgId(orgId);
  }

  @Get(GetOrgPageByStubAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...GetOrgPageByStubAPI.permissions)
  @ApiOperation({ summary: 'Get an active organisation page by its URL stub with permanent public image URLs' })
  @ApiResponse({ status: 200, type: OrgPageDto })
  getOrgPageByStub(
    @Param('stub') stub: string,
  ): Promise<OrgPageDto> {
    return this.organisationsService.getOrgPageByStub(stub);
  }

  @Get(CheckOrgPageStubAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...CheckOrgPageStubAPI.permissions)
  @ApiOperation({ summary: 'Check whether an organisation page URL stub is available' })
  @ApiResponse({ status: 200, type: CheckOrgPageStubDto })
  checkOrgPageStub(
    @Req() req: { user: { orgId?: string } },
    @Query('stub') stub = '',
  ): Promise<CheckOrgPageStubDto> {
    return this.organisationsService.checkOrgPageStubAvailability(stub, req.user?.orgId);
  }

  @Put(UpdateOrgPageAPI.path)
  @UseGuards(AuthGuard, PermissionsGuard)
  @Permissions(...UpdateOrgPageAPI.permissions)
  @ApiOperation({ summary: 'Update the active organisation page (org_admin only)' })
  @ApiResponse({ status: 200, type: OrgPageDto })
  updateOrgPage(
    @Req() req: { user: { uid: string; orgId?: string; roles?: string[] } },
    @Body() data: UpdateOrgPageDto,
  ): Promise<OrgPageDto> {
    const orgId = this.requireOrgId(req);
    this.assertNotBranchManager(req);
    if (!req.user?.roles?.includes('org_admin')) {
      throw new ForbiddenException('Only organisation administrators can update the organisation page');
    }
    return this.organisationsService.updateOrgPage(orgId, data);
  }

  @Get(GetStudyMaterialsAPI.path)
  @Permissions(...GetStudyMaterialsAPI.permissions)
  @ApiOperation({ summary: 'Get paginated study materials and question papers with filter and topic search' })
  @ApiResponse({ status: 200, type: StudyMaterialPageDto })
  getStudyMaterials(
    @Req() req: { user: { uid: string; orgId: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('classId', ParseUUIDPipe) classId: string,
    @Query(new ValidationPipe({ transform: true, whitelist: true })) query: GetStudyMaterialsQueryDto,
  ): Promise<StudyMaterialPageDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    if (!req.user.roles.includes('teacher') || (req.user.branchId && req.user.branchId !== branchId)) {
      throw new ForbiddenException('Select a teaching assignment in this branch');
    }
    return this.organisationsService.getStudyMaterials(orgId, branchId, classId, req.user.uid, query);
  }

  @Get(GetStudyMaterialAiDocumentsAPI.path)
  @Permissions(...GetStudyMaterialAiDocumentsAPI.permissions)
  @ApiOperation({ summary: 'Get all accessible study material AI document mappings for a class and optional subject' })
  @ApiResponse({ status: 200, type: [StudyMaterialAiDocumentDto] })
  getStudyMaterialAiDocuments(
    @Req() req: { user: { uid: string; orgId: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('classId', ParseUUIDPipe) classId: string,
    @Query(new ValidationPipe({ transform: true, whitelist: true })) query: GetStudyMaterialAiDocumentsQueryDto,
  ): Promise<StudyMaterialAiDocumentDto[]> {
    const orgId = this.requireBranchAccess(req, branchId);
    if (!req.user.roles.includes('teacher') || (req.user.branchId && req.user.branchId !== branchId)) {
      throw new ForbiddenException('Select a teaching assignment in this branch');
    }
    return this.organisationsService.getClassStudyMaterialAiDocuments(
      orgId,
      branchId,
      classId,
      req.user.uid,
      query.subjectId,
    );
  }

  @Post(ProcessStudyMaterialAiAPI.path)
  @Permissions(...ProcessStudyMaterialAiAPI.permissions)
  @ApiOperation({ summary: 'Process an existing study material through AI using server-side S3 reuse' })
  @ApiResponse({ status: 200, type: ProcessStudyMaterialAiResponseDto })
  processStudyMaterialAi(
    @Req()
    req: {
      user: { uid: string; orgId: string; branchId?: string; roles: string[] };
      headers: Record<string, string | string[] | undefined>;
    },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('classId', ParseUUIDPipe) classId: string,
    @Param('materialId', ParseUUIDPipe) materialId: string,
  ): Promise<ProcessStudyMaterialAiResponseDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    if (!req.user.roles.includes('teacher') || (req.user.branchId && req.user.branchId !== branchId)) {
      throw new ForbiddenException('Select a teaching assignment in this branch');
    }
    const forwardHeaders: Record<string, string> = {};
    for (const key of ['authorization', 'x-active-role-id', 'x-active-org-id', 'x-active-branch-id']) {
      const value = req.headers[key];
      if (typeof value === 'string') {
        forwardHeaders[key] = value;
      }
    }
    return this.organisationsService.processStudyMaterialAi(
      orgId,
      branchId,
      classId,
      materialId,
      req.user.uid,
      forwardHeaders,
    );
  }

  @Get(ViewStudyMaterialAPI.path)
  @Permissions(...ViewStudyMaterialAPI.permissions)
  @ApiOperation({ summary: 'View an authorised study material inside the application' })
  async getTeacherStudyMaterialContent(
    @Req() req: { user: { uid: string; orgId: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('classId', ParseUUIDPipe) classId: string,
    @Param('materialId', ParseUUIDPipe) materialId: string,
  ): Promise<StreamableFile> {
    const orgId = this.requireBranchAccess(req, branchId);
    if (!req.user.roles.includes('teacher') || (req.user.branchId && req.user.branchId !== branchId)) {
      throw new ForbiddenException('Select a teaching assignment in this branch');
    }
    const file = await this.organisationsService.getTeacherStudyMaterialContent(
      orgId,
      branchId,
      classId,
      materialId,
      req.user.uid,
    );
    return new StreamableFile(file.body, {
      type: file.contentType,
      ...(file.contentLength !== undefined ? { length: file.contentLength } : {}),
      disposition: 'inline',
    });
  }

  @Post(CreateStudyMaterialAPI.path)
  @Permissions(...CreateStudyMaterialAPI.permissions)
  @ApiOperation({ summary: 'Create a study material or question paper' })
  @ApiResponse({ status: 201, type: StudyMaterialItemDto })
  createStudyMaterial(
    @Req() req: { user: { uid: string; orgId: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('classId', ParseUUIDPipe) classId: string,
    @Body(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true })) data: CreateStudyMaterialDto,
  ): Promise<StudyMaterialItemDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    if (!req.user.roles.includes('teacher') || (req.user.branchId && req.user.branchId !== branchId)) {
      throw new ForbiddenException('Select a teaching assignment in this branch');
    }
    return this.organisationsService.createStudyMaterial(orgId, branchId, classId, req.user.uid, data);
  }

  @Put(UpdateStudyMaterialAPI.path)
  @Permissions(...UpdateStudyMaterialAPI.permissions)
  @ApiOperation({ summary: 'Update or deactivate a study material or question paper uploaded by the teacher' })
  @ApiResponse({ status: 200, type: StudyMaterialItemDto })
  updateStudyMaterial(
    @Req() req: { user: { uid: string; orgId: string; branchId?: string; roles: string[] } },
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('classId', ParseUUIDPipe) classId: string,
    @Param('materialId', ParseUUIDPipe) materialId: string,
    @Body(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true })) data: UpdateStudyMaterialDto,
  ): Promise<StudyMaterialItemDto> {
    const orgId = this.requireBranchAccess(req, branchId);
    if (!req.user.roles.includes('teacher') || (req.user.branchId && req.user.branchId !== branchId)) {
      throw new ForbiddenException('Select a teaching assignment in this branch');
    }
    return this.organisationsService.updateStudyMaterial(orgId, branchId, classId, materialId, req.user.uid, data);
  }
}
