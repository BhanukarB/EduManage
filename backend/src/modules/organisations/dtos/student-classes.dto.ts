import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OrgAcademicSessionDto } from './org-academic-session.dto';

export class StudentEnrollmentInfoDto {
  @ApiProperty()
  orgStudentId: string;

  @ApiProperty()
  enrollmentNumber: string;

  @ApiProperty()
  enrollmentDate: string;

  @ApiProperty()
  classId: string;

  @ApiProperty()
  className: string;

  @ApiProperty()
  classCode: string;

  @ApiProperty({ enum: ['sections', 'batches'] })
  groupType: 'sections' | 'batches';

  @ApiProperty()
  groupId: string;

  @ApiProperty()
  groupName: string;

  @ApiPropertyOptional({ nullable: true })
  groupCode: string | null;
}

export class StudentSubjectDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  orgStudentId: string;

  @ApiProperty()
  classId: string;

  @ApiProperty()
  className: string;

  @ApiProperty()
  classCode: string;

  @ApiProperty({ enum: ['sections', 'batches'] })
  groupType: 'sections' | 'batches';

  @ApiProperty()
  groupId: string;

  @ApiProperty()
  groupName: string;

  @ApiPropertyOptional({ nullable: true })
  groupCode: string | null;

  @ApiProperty()
  subjectId: string;

  @ApiProperty()
  subjectName: string;

  @ApiProperty()
  subjectCode: string;

  @ApiPropertyOptional({ nullable: true })
  teacherUserId: string | null;

  @ApiPropertyOptional({ nullable: true })
  teacherFirstName: string | null;

  @ApiPropertyOptional({ nullable: true })
  teacherLastName: string | null;

  @ApiPropertyOptional({ nullable: true })
  teacherEmail: string | null;

  @ApiPropertyOptional({ nullable: true })
  startTime: string | null;

  @ApiPropertyOptional({ nullable: true })
  endTime: string | null;
}

export class StudentClassesResponseDto {
  @ApiPropertyOptional({ type: OrgAcademicSessionDto, nullable: true })
  activeAcademicSession: OrgAcademicSessionDto | null;

  @ApiProperty({ type: [StudentEnrollmentInfoDto] })
  enrollments: StudentEnrollmentInfoDto[];

  @ApiProperty({ type: [StudentSubjectDto] })
  subjects: StudentSubjectDto[];
}
