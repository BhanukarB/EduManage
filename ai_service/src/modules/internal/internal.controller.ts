import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { validated } from '../common/context';
import { InternalGuard } from './internal.guard';
import {
  InternalService,
  completeJobSchema,
  failJobSchema,
  identifyTopicsSchema,
  leaseSchema,
  persistChunksSchema,
  progressSchema,
  reserveUsageSchema,
  settleUsageSchema,
} from './internal.service';

@UseGuards(InternalGuard)
@Controller('internal/jobs')
export class InternalController {
  constructor(private readonly service: InternalService) {}

  @Post(':id/claim')
  claim(@Param('id', ParseUUIDPipe) id: string): Promise<unknown> {
    return this.service.claim(id);
  }

  @Post(':id/heartbeat')
  heartbeat(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ): Promise<unknown> {
    return this.service.heartbeat(id, validated(leaseSchema, body));
  }

  @Post(':id/usage/reserve')
  reserveUsage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ): Promise<unknown> {
    return this.service.reserveUsage(id, validated(reserveUsageSchema, body));
  }

  @Post(':id/usage/settle')
  settleUsage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ): Promise<unknown> {
    return this.service.settleUsage(id, validated(settleUsageSchema, body));
  }

  @Post(':id/chunks')
  persistChunks(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ): Promise<unknown> {
    return this.service.persistChunks(id, validated(persistChunksSchema, body));
  }

  @Post(':id/progress')
  reportProgress(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ): Promise<unknown> {
    return this.service.reportProgress(id, validated(progressSchema, body));
  }

  @Post(':id/topics')
  identifyTopics(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ): Promise<unknown> {
    return this.service.identifyTopics(
      id,
      validated(identifyTopicsSchema, body),
    );
  }

  @Post(':id/release')
  release(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ): Promise<unknown> {
    return this.service.release(id, validated(leaseSchema, body));
  }

  @Post(':id/complete')
  complete(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ): Promise<unknown> {
    return this.service.complete(id, validated(completeJobSchema, body));
  }

  @Post(':id/fail')
  fail(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ): Promise<unknown> {
    return this.service.fail(id, validated(failJobSchema, body));
  }
}
