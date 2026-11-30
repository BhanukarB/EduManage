export interface Organisation {
  id: string;
  name: string;
  tagline?: string | null;
  type: number;
  emailId: string;
  phoneNumber?: string | null;
  logo?: string | null;
  logoUrl?: string | null;
  address?: Record<string, unknown> | null;
  status: number;
}

export interface Branch {
  id: string;
  orgId: string;
  branchName: string;
  branchCode: string;
  type: number;
  emailId: string;
  phoneNumber?: string | null;
  logo?: string | null;
  logoUrl?: string | null;
  address?: Record<string, unknown> | null;
  status: number;
}

export interface Staff {
  id: string;
  userId: string;
  firstName: string;
  lastName: string;
  emailId: string;
  phoneNumber?: string | null;
  branchId: string | null;
  designation: string;
  status: number;
}

export interface Role {
  id: string;
  name: string;
  roleType?: number | null;
  permission_count?: number;
  branchId?: string | null;
}

export interface Permission {
  id: string;
  permission: string;
}

export interface Assignment {
  roleId: string;
  name: string;
  roleType: number;
  orgId: string | null;
  branchId: string | null;
  branchName: string | null;
}

export interface AcademicSession {
  id: string;
  orgId?: string;
  sessionName?: string | null;
  name?: string;
  startDate: string;
  endDate: string;
  status: number;
}

export interface Subject {
  id: string;
  subjectName: string;
  subjectCode: string;
  description?: string | null;
}

export interface BranchClass {
  id: string;
  className: string;
  classCode: string;
  description?: string | null;
}

export interface ClassSection {
  id: string;
  classId: string;
  sectionCode: string;
  capacity: number;
  status: number;
}

export interface ClassBatch {
  id: string;
  academicSessionId: string;
  classId: string;
  batchCode: string;
  batchName?: string | null;
  startDate?: string;
  endDate?: string;
  dailyStartTime?: string | null;
  dailyEndTime?: string | null;
  capacity: number;
  status?: number;
}

export interface StudentDashboard {
  organisation: Organisation;
  branch: Branch;
  activeAcademicSession: AcademicSession | null;
}

export interface StudentEnrollmentInfo {
  orgStudentId: string;
  enrollmentNumber: string;
  enrollmentDate: string;
  classId: string;
  className: string;
  classCode: string;
  groupType: "sections" | "batches";
  groupId: string;
  groupName: string;
  groupCode: string | null;
}

export interface StudentSubject {
  id: string;
  orgStudentId: string;
  classId: string;
  className: string;
  classCode: string;
  groupType: "sections" | "batches";
  groupId: string;
  groupName: string;
  groupCode: string | null;
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  teacherUserId: string | null;
  teacherFirstName: string | null;
  teacherLastName: string | null;
  teacherEmail: string | null;
  startTime: string | null;
  endTime: string | null;
}

export interface StudentClassesResponse {
  activeAcademicSession: AcademicSession | null;
  enrollments: StudentEnrollmentInfo[];
  subjects: StudentSubject[];
}

export interface StudentSyllabusTopic {
  id: string;
  syllabusId: string;
  topic: string;
  details: string | null;
  progressId: string | null;
  studyMaterial: string | null;
  startedOn: string | null;
  coveredOn: string | null;
  teacherUserId: string | null;
}

export interface StudentSyllabusResponse {
  syllabusId: string | null;
  classId: string;
  subjectId: string;
  academicSessionId: string;
  topics: StudentSyllabusTopic[];
}
