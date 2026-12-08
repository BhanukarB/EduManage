import {
  Controller,
  UseGuards,
  Get,
  Post,
  Delete,
  Param,
  ParseUUIDPipe,
  Body,
  Query,
} from '@nestjs/common';
import {
  CurrentActor,
  AccessGuard,
  RequirePermissions,
  pagination,
  validated,
  type Actor,
} from '../common/context';
import { z } from 'zod';
import { DocumentsService, upload, complete } from './documents.service';
const bulkStatus = z.strictObject({
  documentIds: z.array(z.uuid()).min(1).max(50),
});
@UseGuards(AccessGuard)
@Controller('ai/documents')
export class DocumentsController {
  constructor(private readonly service: DocumentsService) {}
  @Post('upload-url')
  @RequirePermissions('ai_manage')
  async beginUpload(
    @CurrentActor() a: Actor,
    @Body() data: unknown,
  ): Promise<unknown> {
    const body = validated(upload, data);
    return this.service.begin(a, body.size, body.mimeType);
  }
  @Post('complete-upload')
  @RequirePermissions('ai_manage')
  async completeUpload(
    @CurrentActor() a: Actor,
    @Body() data: unknown,
  ): Promise<unknown> {
    return this.service.finish(a, validated(complete, data));
  }
  @Post('ingest-url')
  @RequirePermissions('ai_manage')
  async beginIngest(
    @CurrentActor() a: Actor,
    @Body() data: unknown,
  ): Promise<unknown> {
    const body = validated(upload, data);
    return this.service.begin(a, body.size, body.mimeType, true);
  }
  @Post('complete-ingest')
  @RequirePermissions('ai_manage')
  async completeIngest(
    @CurrentActor() a: Actor,
    @Body() data: unknown,
  ): Promise<unknown> {
    return this.service.finish(a, validated(complete, data), true);
  }
  @Get('')
  @RequirePermissions('ai_read')
  async list(
    @CurrentActor() a: Actor,
    @Query() query: unknown,
  ): Promise<unknown> {
    const page = validated(pagination, query);
    return this.service.list(a, page.limit, page.offset);
  }
  @Get(':id')
  @RequirePermissions('ai_read')
  async detail(
    @CurrentActor() a: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<unknown> {
    return this.service.detail(a, id, true);
  }
  @Post('status')
  @RequirePermissions('ai_read')
  async statuses(
    @CurrentActor() a: Actor,
    @Body() data: unknown,
  ): Promise<unknown> {
    const body = validated(bulkStatus, data);
    return this.service.statuses(a, body.documentIds);
  }
  @Get(':id/status')
  @RequirePermissions('ai_read')
  async status(
    @CurrentActor() a: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<unknown> {
    return this.service.detail(a, id, false);
  }
  @Delete(':id')
  @RequirePermissions('ai_manage')
  async revoke(
    @CurrentActor() a: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<unknown> {
    return this.service.revoke(a, id);
  }
}
