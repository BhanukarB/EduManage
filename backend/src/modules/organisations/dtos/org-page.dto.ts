import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export class OrgPageImageDto {
  @ApiProperty({ example: 'https://cdn.example.com/banner1.jpg' })
  @IsString()
  @IsNotEmpty()
  url: string;

  @ApiPropertyOptional({ example: 'Main school building exterior' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  alt?: string;

  @ApiPropertyOptional({ example: 'Cedar Grove North Campus' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  caption?: string;

  @ApiPropertyOptional({ example: 50, description: 'Horizontal focal point percentage (0-100)' })
  @IsOptional()
  focalX?: number;

  @ApiPropertyOptional({ example: 50, description: 'Vertical focal point percentage (0-100)' })
  @IsOptional()
  focalY?: number;
}

export type OrgPageImageItem = string | OrgPageImageDto;

export class OrgPageAnnouncementDto {
  @ApiProperty({ example: 'Admissions open for 2026-27 academic session!' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  text: string;

  @ApiPropertyOptional({ example: 'Admissions 2026-27' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional({ example: 'https://example.com/admissions' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  link?: string;

  @ApiPropertyOptional({ example: '2026-12-31T23:59:59.000Z' })
  @IsOptional()
  @IsString()
  expiresAt?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  pinned?: boolean;
}

export type OrgPageAnnouncementItem = string | OrgPageAnnouncementDto;

export class OrgPageContactDetailDto {
  @ApiPropertyOptional({ example: '+919876543210' })
  @IsOptional()
  @IsString()
  whatsappContact?: string;

  @ApiPropertyOptional({ example: '+919876543210' })
  @IsOptional()
  @IsString()
  phoneNumber?: string;

  @ApiPropertyOptional({ example: 'office@cedargrove.example' })
  @IsOptional()
  @IsEmail()
  email?: string;
}

export class OrgPageFacultyDto {
  @ApiProperty({ example: '11111111-1111-4111-8111-111111111111' })
  @IsUUID('4')
  teacherId: string;

  @ApiProperty({ example: 'Dr. Anita Sharma' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({ example: 'Head of Mathematics' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  role?: string;

  @ApiPropertyOptional({ example: 'Mathematics' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  subject?: string;

  @ApiPropertyOptional({ example: 'Ph.D. in Applied Mathematics' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  qualification?: string;

  @ApiPropertyOptional({ example: '12 years experience' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  experience?: string;

  @ApiPropertyOptional({ example: 'Head of Mathematics, 12 years experience' })
  @IsOptional()
  @IsString()
  detail?: string;

  @ApiPropertyOptional({ example: 'https://cdn.example.com/faculty/anita.jpg' })
  @IsOptional()
  @IsString()
  image?: string;
}

export class OrgPageBranchDto {
  @ApiProperty({ example: '22222222-2222-4222-8222-222222222222' })
  @IsUUID('4')
  branchId: string;

  @ApiPropertyOptional({ example: 'Cedar Grove North' })
  @IsOptional()
  @IsString()
  branchName?: string;

  @ApiPropertyOptional({ example: 'CG-NORTH' })
  @IsOptional()
  @IsString()
  branchCode?: string;

  @ApiPropertyOptional({ example: '+919876543210' })
  @IsOptional()
  @IsString()
  phoneNumber?: string;

  @ApiPropertyOptional({ example: '+919876543210' })
  @IsOptional()
  @IsString()
  whatsappContact?: string;

  @ApiPropertyOptional({ example: 'north@cedargrove.example' })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ example: 'https://maps.google.com/?q=12.9716,77.5946' })
  @IsOptional()
  @IsString()
  googleLocation?: string;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  address?: Record<string, unknown>;
}

export class OrgPageSeoMetadataDto {
  @ApiPropertyOptional({ example: 'Cedar Grove School | K-12 STEM & Holistic Learning' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional({ example: 'Explore admissions, faculty, and campuses at Cedar Grove School in Bengaluru.' })
  @IsOptional()
  @IsString()
  @MaxLength(320)
  description?: string;

  @ApiPropertyOptional({ type: [String], example: ['Cedar Grove School', 'Bengaluru school', 'CBSE'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  keywords?: string[];

  @ApiPropertyOptional({ example: 'https://cdn.example.com/og-image.jpg' })
  @IsOptional()
  @IsString()
  ogImage?: string;
}

export class OrgPageOrganisationSummaryDto {
  @ApiProperty({ example: 'Cedar Grove School' })
  name: string;

  @ApiProperty({ example: 1, description: '1 = School, 2 = Coaching' })
  @IsInt()
  type: number;

  @ApiPropertyOptional({ example: 'Excellence in learning' })
  tagline?: string | null;

  @ApiPropertyOptional({ example: 'https://cdn.example.com/org-pages/logo.jpg' })
  logo?: string | null;
}

export class CreateOrgPageDto {
  @ApiPropertyOptional({
    description: 'Unique URL stub for edbook.in/<stub>. Defaults to underscore-joined organisation name if omitted.',
    example: 'cedar_grove_school',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @Matches(/^[a-zA-Z0-9_-]+$/, {
    message: 'stub may only contain letters, numbers, underscores, and hyphens',
  })
  stub?: string;

  @ApiPropertyOptional({
    description: 'Array of image URLs or image metadata objects ({ url, alt, caption })',
    example: ['https://cdn.example.com/banner1.jpg'],
  })
  @IsOptional()
  @IsArray()
  bannerImages?: OrgPageImageItem[];

  @ApiPropertyOptional({
    description: 'Array of image URLs or image metadata objects ({ url, alt, caption })',
    example: ['https://cdn.example.com/album1.jpg'],
  })
  @IsOptional()
  @IsArray()
  albumImages?: OrgPageImageItem[];

  @ApiPropertyOptional({
    description: 'Array of announcement strings or objects ({ text, title, expiresAt, pinned })',
    example: ['Admissions open for 2026-27'],
  })
  @IsOptional()
  @IsArray()
  announcements?: OrgPageAnnouncementItem[];

  @ApiPropertyOptional({ type: [OrgPageContactDetailDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrgPageContactDetailDto)
  contactDetails?: OrgPageContactDetailDto[];

  @ApiPropertyOptional({ type: [String], example: ['https://instagram.com/cedargrove'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  socialMedia?: string[];

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  contentText?: Record<string, unknown> | null;

  @ApiPropertyOptional({ type: [OrgPageFacultyDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrgPageFacultyDto)
  featuringFaculty?: OrgPageFacultyDto[];

  @ApiPropertyOptional({ example: 'https://maps.google.com/?q=28.6139,77.2090' })
  @IsOptional()
  @IsString()
  googleLocation?: string | null;

  @ApiPropertyOptional({ type: [OrgPageBranchDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrgPageBranchDto)
  branches?: OrgPageBranchDto[];

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  address?: Record<string, unknown> | null;

  @ApiPropertyOptional({ example: '#1B4370' })
  @IsOptional()
  @IsString()
  @Matches(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, {
    message: 'primaryColor must be a valid hex color (e.g. #1B4370)',
  })
  primaryColor?: string | null;

  @ApiPropertyOptional({ type: OrgPageSeoMetadataDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => OrgPageSeoMetadataDto)
  seoMetadata?: OrgPageSeoMetadataDto | null;
}

export class OrgPageDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  orgId: string;

  @ApiProperty()
  stub: string;

  @ApiPropertyOptional({ type: OrgPageOrganisationSummaryDto })
  organisation?: OrgPageOrganisationSummaryDto;

  @ApiProperty({ type: [Object] })
  bannerImages: OrgPageImageItem[];

  @ApiProperty({ type: [Object] })
  albumImages: OrgPageImageItem[];

  @ApiProperty({ type: [Object] })
  announcements: OrgPageAnnouncementItem[];

  @ApiProperty({ type: [OrgPageContactDetailDto] })
  contactDetails: OrgPageContactDetailDto[];

  @ApiProperty({ type: [String] })
  socialMedia: string[];

  @ApiPropertyOptional({ type: Object })
  contentText?: Record<string, unknown> | null;

  @ApiProperty({ type: [OrgPageFacultyDto] })
  featuringFaculty: OrgPageFacultyDto[];

  @ApiPropertyOptional()
  googleLocation?: string | null;

  @ApiProperty({ type: [OrgPageBranchDto] })
  branches: OrgPageBranchDto[];

  @ApiPropertyOptional({ type: Object })
  address?: Record<string, unknown> | null;

  @ApiPropertyOptional({ example: '#1B4370' })
  primaryColor?: string | null;

  @ApiPropertyOptional({ type: OrgPageSeoMetadataDto })
  seoMetadata?: OrgPageSeoMetadataDto | null;

  @ApiProperty()
  status: number;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}

export class CheckOrgPageStubDto {
  @ApiProperty({ example: 'cedar_grove_school' })
  stub: string;

  @ApiProperty({ example: true })
  available: boolean;
}

export class UpdateOrgPageDto extends PartialType(CreateOrgPageDto) {}
