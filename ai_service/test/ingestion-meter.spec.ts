import type { Knex } from 'knex';
import {
  meterIngestion,
  type MeterRequest,
} from '../src/modules/providers/ingestion-meter';
import { config } from '../src/modules/common/config';
import type { Job } from '../src/modules/common/contracts';

describe('durable ingestion usage', () => {
  it('charges replayed callbacks once and shares remaining budget with resumed topics', async () => {
    const job: Partial<Job> = {
      input_tokens: config.AI_JOB_MAX_TOKENS - 12,
      output_tokens: 0,
      estimated_usd: 0,
      configuration: {},
    };
    const update = jest.fn((changes: Partial<Job>) => {
      if (changes.configuration) Object.assign(job, changes);
      return Promise.resolve(1);
    });
    const query = {
      where: jest.fn().mockReturnThis(),
      whereRaw: jest.fn().mockReturnThis(),
      forUpdate: jest.fn().mockReturnThis(),
      first: () => Promise.resolve(job),
      insert: jest.fn().mockReturnThis(),
      onConflict: jest.fn().mockReturnThis(),
      ignore: () => Promise.resolve(),
      update,
    };
    const trx = Object.assign(() => query, {
      raw: jest.fn(),
    }) as unknown as Knex.Transaction;
    const first: MeterRequest = {
      jobId: 'job',
      lease: 'first',
      channel: 'lambda',
      seq: 1,
      model: 'bedrock/amazon.titan-embed-text-v2:0',
      inputTokens: 10,
      outputTokens: 0,
    };
    await meterIngestion(trx, first, false);
    await meterIngestion(trx, first, false);
    await meterIngestion(trx, { ...first, inputTokens: 8 }, true);
    await meterIngestion(trx, { ...first, inputTokens: 8 }, true);
    expect(job.input_tokens).toBe(config.AI_JOB_MAX_TOKENS - 4);
    const resumed = {
      ...first,
      lease: 'second',
      channel: 'topics' as const,
      inputTokens: 5,
    };
    await expect(meterIngestion(trx, resumed, false)).rejects.toMatchObject({
      status: 429,
    });
    await meterIngestion(trx, { ...resumed, inputTokens: 4 }, false);
    expect(job.input_tokens).toBe(config.AI_JOB_MAX_TOKENS);
  });
});
