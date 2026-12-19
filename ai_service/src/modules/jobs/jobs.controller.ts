import {
  Controller,
  UseGuards,
  Get,
  Post,
  Param,
  ParseUUIDPipe,
  Query,
  NotFoundException,
} from '@nestjs/common';
import {
  CurrentActor,
  AccessGuard,
  RequirePermissions,
  pagination,
  validated,
  type Actor,
} from '../common/context';
import { JobsService } from './jobs.service';
@UseGuards(AccessGuard)
@Controller('ai/jobs')
export class JobsController {
  constructor(private readonly service: JobsService) {}
  @Get('')
  @RequirePermissions('ai_manage')
  async list(
    @CurrentActor() a: Actor,
    @Query() query: unknown,
  ): Promise<unknown> {
    const page = validated(pagination, query);
    return this.service.list(a, page.limit, page.offset);
  }
  @Get(':id')
  @RequirePermissions('ai_manage')
  async detail(
    @CurrentActor() a: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<unknown> {
    const [job] = await this.service.list(a, 1, 0, id);
    if (!job) throw new NotFoundException();
    return job;
  }
  @Post('ingestion/:documentId/retry')
  @RequirePermissions('ai_manage')
  retryIngestion(
    @CurrentActor() a: Actor,
    @Param('documentId', ParseUUIDPipe) documentId: string,
  ): Promise<{ jobId: string }> {
    return this.service.retryIngestion(a, documentId);
  }

  @Post(':id/retry')
  @RequirePermissions('ai_manage')
  async retry(
    @CurrentActor() a: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<unknown> {
    return this.service.retry(a, id);
  }
}
