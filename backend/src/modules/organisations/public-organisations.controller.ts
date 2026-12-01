import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { OrgPageDto } from './dtos/org-page.dto';
import { OrganisationsService } from './organisations.service';

@ApiTags('public-organisations')
@Controller('public/organisations')
export class PublicOrganisationsController {
  constructor(private readonly organisationsService: OrganisationsService) {}

  @Get('org-page/:stub')
  @ApiOperation({ summary: 'Publicly fetch an active organisation page by URL stub with permanent public image URLs' })
  @ApiResponse({ status: 200, type: OrgPageDto })
  getPublicOrgPageByStub(@Param('stub') stub: string): Promise<OrgPageDto> {
    return this.organisationsService.getOrgPageByStub(stub);
  }

  @Get('org-pages/stubs')
  @ApiOperation({ summary: 'List active public organisation page stubs for sitemap generation' })
  @ApiResponse({ status: 200 })
  getPublicOrgPageStubs(): Promise<Array<{ stub: string; updatedAt: Date }>> {
    return this.organisationsService.getActivePublicOrgPageStubs();
  }
}
