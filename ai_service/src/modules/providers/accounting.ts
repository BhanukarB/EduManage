import { meterIngestion, type MeterRequest } from './ingestion-meter';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import {
  HttpException,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { Database } from '../common/database';
import type { Actor } from '../common/context';
import { config } from '../common/config';
import { withUsageScope } from './usage';

export const inferenceActor = new AsyncLocalStorage<
  Pick<Actor, 'userId' | 'organisationId'> & {
    ingestion?: { jobId: string; lease: string; seq: number };
  }
>();
@Injectable()
export class UsageInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const actor = context.switchToHttp().getRequest<{ actor?: Actor }>().actor;
    if (!actor) return next.handle();
    return new Observable((subscriber) =>
      inferenceActor.run(actor, () =>
        withUsageScope(() => next.handle().subscribe(subscriber)),
      ),
    );
  }
}
export interface UsageAccountant {
  reserve(
    input: number,
    output: number,
    model?: string,
  ): Promise<(actualInput: number, actualOutput: number) => Promise<void>>;
}

@Injectable()
export class DailyAccounting implements UsageAccountant {
  constructor(private readonly db: Database) {}
  async reserve(
    input: number,
    output: number,
    model?: string,
  ): Promise<(actualInput: number, actualOutput: number) => Promise<void>> {
    const actor = inferenceActor.getStore();
    if (!actor) throw new Error('Missing inference accounting scope');
    if (actor.ingestion && model) {
      const request = {
        jobId: actor.ingestion.jobId,
        lease: actor.ingestion.lease,
        seq: ++actor.ingestion.seq,
        model,
        channel: 'topics' as const,
        inputTokens: input,
        outputTokens: output,
      };
      await this.meter(request, false);
      return (actualInput, actualOutput) =>
        this.meter(
          { ...request, inputTokens: actualInput, outputTokens: actualOutput },
          true,
        );
    }
    const key = 'usage/' + new Date().toISOString().slice(0, 10);
    const where = {
      organisation_id: actor.organisationId,
      idempotency_key: key,
      job_type: 'usage',
    };
    await this.db.write(async (trx) => {
      await trx('ai.generation_jobs')
        .insert({
          ...where,
          id: randomUUID(),
          requested_by: actor.userId,
          status: 2,
          input_tokens: 0,
          output_tokens: 0,
        })
        .onConflict(['organisation_id', 'idempotency_key'])
        .ignore();
      const updated = await trx('ai.generation_jobs')
        .where(where)
        .whereRaw('coalesce(input_tokens,0)+coalesce(output_tokens,0)+? <= ?', [
          input + output,
          config.AI_ORG_DAILY_TOKEN_LIMIT,
        ])
        .update({
          input_tokens: trx.raw('coalesce(input_tokens,0)+?', [input]),
          output_tokens: trx.raw('coalesce(output_tokens,0)+?', [output]),
        });
      if (!updated)
        throw new HttpException(
          'Organisation daily AI token budget exceeded',
          429,
        );
    });
    return async (actualInput, actualOutput) => {
      await this.settle(
        actor.organisationId,
        input,
        output,
        actualInput,
        actualOutput,
      );
    };
  }

  meter(request: MeterRequest, settle: boolean): Promise<void> {
    return this.db.write((trx) => meterIngestion(trx, request, settle));
  }
  async settle(
    organisationId: string,
    reservedInput: number,
    reservedOutput: number,
    actualInput: number,
    actualOutput: number,
  ): Promise<void> {
    const key = 'usage/' + new Date().toISOString().slice(0, 10);
    await this.db.write((trx) =>
      trx('ai.generation_jobs')
        .where({
          organisation_id: organisationId,
          idempotency_key: key,
          job_type: 'usage',
        })
        .increment({
          input_tokens: actualInput - reservedInput,
          output_tokens: actualOutput - reservedOutput,
        }),
    );
  }
}
