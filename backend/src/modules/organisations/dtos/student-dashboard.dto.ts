import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BranchDto } from './branch.dto';
import { OrgAcademicSessionDto } from './org-academic-session.dto';
import { OrganisationDto } from './organisation.dto';

export class StudentDashboardDto {
  @ApiProperty({ type: OrganisationDto })
  organisation: OrganisationDto;

  @ApiProperty({ type: BranchDto })
  branch: BranchDto;

  @ApiPropertyOptional({ type: OrgAcademicSessionDto, nullable: true })
  activeAcademicSession: OrgAcademicSessionDto | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'cedar_grove_school' })
  orgPageStub: string | null;
}
