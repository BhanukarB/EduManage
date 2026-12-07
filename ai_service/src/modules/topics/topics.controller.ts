import {
  Controller,
  UseGuards,
  Get,
  Param,
  ParseUUIDPipe,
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
import { TopicsService } from './topics.service';
@UseGuards(AccessGuard)
@Controller('ai/topics')
export class TopicsController {
  constructor(private readonly service: TopicsService) {}
  @Get('')
  @RequirePermissions('ai_read')
  async list(
    @CurrentActor() a: Actor,
    @Query() query: unknown,
  ): Promise<unknown> {
    const page = validated(
      pagination.extend({ documentId: z.uuid().optional() }),
      query,
    );
    return this.service.list(
      a.organisationId,
      page.limit,
      page.offset,
      undefined,
      page.documentId,
    );
  }
  @Get('search')
  @RequirePermissions('ai_read')
  async search(
    @CurrentActor() a: Actor,
    @Query() query: unknown,
  ): Promise<unknown> {
    const search = validated(
      z.strictObject({
        q: z.string().trim().min(1).max(200),
        limit: z.coerce.number().int().min(1).max(50).default(10),
      }),
      query,
    );
    return this.service.search(a.organisationId, search.q, search.limit);
  }
  @Get(':id')
  @RequirePermissions('ai_read')
  async detail(
    @CurrentActor() a: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<unknown> {
    return this.service.get(a.organisationId, id);
  }
  @Get(':id/children')
  @RequirePermissions('ai_read')
  async children(
    @CurrentActor() a: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: unknown,
  ): Promise<unknown> {
    const page = validated(pagination, query);
    return this.service.list(a.organisationId, page.limit, page.offset, id);
  }
}
