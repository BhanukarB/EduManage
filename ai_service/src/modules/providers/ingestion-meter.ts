import { ConflictException, HttpException } from '@nestjs/common';
import type { Knex } from 'knex';
import { z } from 'zod';
import type { Job } from '../common/contracts';
import { config } from '../common/config';
import { loadRegistry } from './registry';

export interface MeterRequest {
  jobId: string;
  lease: string;
  channel: 'lambda' | 'topics';
  seq: number;
  inputTokens: number;
  outputTokens: number;
  model: string;
}
const receipt = z.object({
  seq: z.number(),
  model: z.string(),
  input: z.number(),
  output: z.number(),
  day: z.string(),
  actualInput: z.number().optional(),
  actualOutput: z.number().optional(),
});
export async function meterIngestion(
  trx: Knex.Transaction,
  request: MeterRequest,
  settle: boolean,
): Promise<void> {
  const job = await trx<Job>('ai.generation_jobs')
    .where({ id: request.jobId, status: 1, job_type: 'document-ingestion' })
    .whereRaw("configuration->>'lease' = ?", [request.lease])
    .whereRaw("updated_at >= now() - (? * interval '1 second')", [
      config.AI_LEASE_SECONDS,
    ])
    .forUpdate()
    .first();
  if (!job) throw new ConflictException('Inactive ingestion lease');
  const key = request.channel + 'Meter';
  const prev = receipt.optional().parse(job.configuration[key]);
  const catalog = loadRegistry();
  const model = Object.values(catalog.models).find(
    (m) =>
      m.provider + '/' + m.id === request.model &&
      catalog.providers[m.provider].enabled,
  );
  if (!model) throw new ConflictException('Unknown ingestion model');
  let input = request.inputTokens,
    output = request.outputTokens;
  let current: z.infer<typeof receipt>;
  if (settle) {
    if (!prev || prev.seq !== request.seq || prev.model !== request.model)
      throw new ConflictException('Unknown reservation');
    if (prev.actualInput !== undefined) {
      if (prev.actualInput === input && prev.actualOutput === output) return;
      throw new ConflictException('Conflicting settlement');
    }
    current = { ...prev, actualInput: input, actualOutput: output };
    input -= prev.input;
    output -= prev.output;
  } else {
    if (
      prev?.seq === request.seq &&
      prev.input === input &&
      prev.output === output &&
      prev.model === request.model
    )
      return;
    if (
      request.seq !== (prev?.seq ?? 0) + 1 ||
      (prev && prev.actualInput === undefined)
    )
      throw new ConflictException('Invalid reservation sequence');
    current = {
      seq: request.seq,
      input,
      output,
      model: request.model,
      day: new Date().toISOString().slice(0, 10),
    };
  }
  const cost = (input * model.pricing[0] + output * model.pricing[1]) / 1e6;
  const totalInput = Number(job.input_tokens ?? 0) + input,
    totalOutput = Number(job.output_tokens ?? 0) + output,
    totalCost = Math.max(0, Number(job.estimated_usd ?? 0) + cost);
  if (
    !settle &&
    (totalInput + totalOutput > config.AI_JOB_MAX_TOKENS ||
      (config.AI_JOB_MAX_COST_USD > 0 &&
        totalCost > config.AI_JOB_MAX_COST_USD))
  )
    throw new HttpException('Job inference budget exhausted', 429);
  const where = {
    organisation_id: job.organisation_id,
    idempotency_key: 'usage/' + current.day,
    job_type: 'usage',
  };
  await trx('ai.generation_jobs')
    .insert({
      ...where,
      id: trx.raw('gen_random_uuid()'),
      requested_by: job.requested_by,
      status: 2,
      input_tokens: 0,
      output_tokens: 0,
    })
    .onConflict(['organisation_id', 'idempotency_key'])
    .ignore();
  const ledger = trx('ai.generation_jobs').where(where);
  if (!settle)
    ledger.whereRaw(
      'coalesce(input_tokens,0)+coalesce(output_tokens,0)+? <= ?',
      [input + output, config.AI_ORG_DAILY_TOKEN_LIMIT],
    );
  const count = await ledger.update({
    input_tokens: trx.raw('coalesce(input_tokens,0)+?', [input]),
    output_tokens: trx.raw('coalesce(output_tokens,0)+?', [output]),
  });
  if (!count)
    throw new HttpException('Organisation inference budget exhausted', 429);
  await trx('ai.generation_jobs')
    .where({ id: job.id })
    .update({
      input_tokens: totalInput,
      output_tokens: totalOutput,
      estimated_usd: totalCost,
      model_id: request.model,
      configuration: { ...job.configuration, [key]: current },
    });
}
