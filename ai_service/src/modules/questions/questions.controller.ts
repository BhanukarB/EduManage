import {
  Controller,
  UseGuards,
  Get,
  Post,
  Patch,
  Param,
  ParseUUIDPipe,
  Body,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import {
  CurrentActor,
  canReviewQuestions,
  AccessGuard,
  RequirePermissions,
  pagination,
  validated,
  type Actor,
} from '../common/context';
import {
  difficultySchema,
  generation,
  gradeLevelSchema,
  languageSchema,
  questionType,
} from '../common/contracts';
import { QuestionsService } from './questions.service';
import { QuestionsRepository } from './questions.repository';

@UseGuards(AccessGuard)
@Controller('ai/questions')
export class QuestionsController {
  constructor(
    private readonly service: QuestionsService,
    private readonly repo: QuestionsRepository,
  ) {}

  @Post('generate')
  @RequirePermissions('ai_manage')
  async generate(
    @CurrentActor() a: Actor,
    @Body() data: unknown,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const result = await this.service.request(a, validated(generation, data));
    response.status('jobId' in result ? 202 : 200);
    return result;
  }

  @Get('')
  @RequirePermissions('ai_read')
  async list(
    @CurrentActor() a: Actor,
    @Query() query: unknown,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const parsed = validated(
      pagination.extend({
        questionType: questionType.optional(),
        difficulty: difficultySchema.optional(),
        gradeLevel: gradeLevelSchema.optional(),
        language: languageSchema.optional(),
        keyword: z.string().trim().max(200).optional(),
        topicId: z.uuid().optional(),
        documentId: z.uuid().optional(),
        documentIds: z
          .preprocess(
            (val) =>
              typeof val === 'string'
                ? val
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean)
                : Array.isArray(val)
                  ? val
                  : undefined,
            z.array(z.uuid()).max(500).optional(),
          )
          .optional(),
        verificationStatus: z.coerce.number().int().min(0).max(2).optional(),
      }),
      query,
    );
    const page = await this.repo.list(
      a.organisationId,
      parsed.limit,
      parsed.offset,
      !canReviewQuestions(a),
      parsed,
    );
    response.set({
      'X-Total-Count': String(page.total),
      'X-Limit': String(parsed.limit),
      'X-Offset': String(parsed.offset),
    });
    return page.questions;
  }

  @Get(':id')
  @RequirePermissions('ai_read')
  async detail(
    @CurrentActor() a: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<unknown> {
    return this.repo.get(a.organisationId, id, !canReviewQuestions(a));
  }

  @Patch(':id')
  @RequirePermissions('ai_manage')
  async edit(
    @CurrentActor() a: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: unknown,
  ): Promise<unknown> {
    return this.repo.edit(
      a,
      id,
      validated(
        z
          .strictObject({
            question: z.string().trim().min(1).max(2000).optional(),
            difficulty: difficultySchema.optional(),
            options: z
              .array(z.string().trim().min(1).max(500))
              .max(12)
              .optional(),
            correctOptions: z
              .array(z.string().trim().min(1).max(500))
              .max(12)
              .optional(),
            answer: z.string().trim().min(1).max(4000).optional(),
            explanation: z.string().trim().max(4000).optional(),
          })
          .refine((v) => Object.keys(v).length > 0),
        data,
      ),
      false,
    );
  }

  @Post(':id/verify')
  @RequirePermissions('ai_verify')
  async verify(
    @CurrentActor() a: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: unknown,
  ): Promise<unknown> {
    const body =
      data && typeof data === 'object' && Object.keys(data).length > 0
        ? validated(
            z.strictObject({ status: z.union([z.literal(1), z.literal(2)]) }),
            data,
          )
        : { status: 1 as const };
    return this.repo.edit(a, id, {}, true, body.status);
  }

  @Post(':id/publish')
  @RequirePermissions('ai_verify')
  async publish(
    @CurrentActor() a: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<unknown> {
    return this.repo.publishShared(a, id);
  }
}
