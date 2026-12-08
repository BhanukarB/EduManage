import {
  Body,
  Controller,
  ForbiddenException,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { z } from 'zod';
import { config } from '../common/config';
import {
  AccessGuard,
  canReviewQuestions,
  CurrentActor,
  RequirePermissions,
  validated,
  type Actor,
} from '../common/context';
import { QuestionsRepository } from './questions.repository';

const bulkQuestionsSchema = z.strictObject({
  questionIds: z
    .array(z.uuid())
    .min(1)
    .max(200)
    .refine((ids) => new Set(ids).size === ids.length, 'Duplicate questionIds'),
  allowedDocumentIds: z.array(z.uuid()).max(500).optional(),
});

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

@UseGuards(AccessGuard)
@Controller('internal/questions')
export class QuestionsInternalController {
  constructor(private readonly repo: QuestionsRepository) {}

  @Post('bulk')
  @RequirePermissions('ai_read')
  async bulkResolve(
    @CurrentActor() actor: Actor,
    @Req() req: Request,
    @Body() body: unknown,
  ): Promise<unknown> {
    const expectedToken = config.AI_INTERNAL_TOKEN;
    if (expectedToken) {
      const provided =
        typeof req.headers['x-internal-token'] === 'string'
          ? req.headers['x-internal-token']
          : '';
      const expectedBuf = Buffer.from(expectedToken, 'utf8');
      const providedBuf = Buffer.from(provided, 'utf8');
      if (
        expectedBuf.length !== providedBuf.length ||
        !timingSafeEqual(expectedBuf, providedBuf)
      ) {
        throw new UnauthorizedException('Invalid internal token');
      }
    } else if (!LOOPBACK_ADDRESSES.has(req.socket.remoteAddress ?? '')) {
      throw new UnauthorizedException('Internal loopback access required');
    }

    const canBuildAssessment =
      actor.permissions.includes('create_assessment') ||
      actor.permissions.includes('update_assessment') ||
      canReviewQuestions(actor);
    if (!canBuildAssessment) {
      throw new ForbiddenException(
        'Actor lacks assessment creation or review permissions',
      );
    }

    const parsed = validated(bulkQuestionsSchema, body);
    const questions = await this.repo.bulkResolveForAssessment(
      actor.organisationId,
      parsed.questionIds,
      parsed.allowedDocumentIds,
    );
    return { questions };
  }
}
