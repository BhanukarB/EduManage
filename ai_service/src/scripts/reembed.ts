import '../env';
import { z } from 'zod';
import { config } from '../modules/common/config';
import { Database } from '../modules/common/database';
import { embeddingColumns } from '../modules/common/embedding';
import { estimateTokens, ModelRouter } from '../modules/providers/model-router';
import { loadRegistry } from '../modules/providers/registry';
import { withJobUsage } from '../modules/providers/usage';

export type ReembedTable = 'document_chunks' | 'questions' | 'topics';

export interface ReembedOptions {
  table: ReembedTable;
  space: string;
  limit: number;
  org?: string;
  dryRun: boolean;
  allowExternal: boolean;
  maxTokens: number;
  maxCostUsd: number;
}

const argsSchema = z.strictObject({
  table: z.enum(['document_chunks', 'questions', 'topics']),
  space: z.string().min(1),
  limit: z.coerce.number().int().min(1).max(100),
  org: z.uuid().optional(),
  dryRun: z.boolean().default(false),
  allowExternal: z.boolean().default(false),
  maxTokens: z.coerce
    .number()
    .int()
    .positive()
    .default(config.AI_MAINTENANCE_MAX_TOKENS),
  maxCostUsd: z.coerce
    .number()
    .nonnegative()
    .default(config.AI_MAINTENANCE_MAX_COST_USD),
});

export function parseReembedArgs(argv: string[]): ReembedOptions {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      flags.dryRun = true;
    } else if (arg === '--allow-external') {
      flags.allowExternal = true;
    } else if (arg === '--org' && argv[i + 1]) {
      flags.org = argv[++i];
    } else if (arg === '--max-tokens' && argv[i + 1]) {
      flags.maxTokens = argv[++i];
    } else if (arg === '--max-cost-usd' && argv[i + 1]) {
      flags.maxCostUsd = argv[++i];
    } else if (arg.startsWith('--')) {
      throw new Error('Unknown or incomplete flag: ' + arg);
    } else {
      positional.push(arg);
    }
  }
  return argsSchema.parse({
    table: positional[0],
    space: positional[1],
    limit: positional[2] ?? 50,
    ...flags,
  });
}

export function assertReembedPrivacy(params: {
  table: ReembedTable;
  org?: string;
  isExternalProvider: boolean;
  allowExternal: boolean;
}): void {
  if (params.table === 'topics' && params.org) {
    throw new Error('Topics are shared taxonomy and cannot be scoped by --org');
  }
  if (!params.isExternalProvider) return;
  if (!params.allowExternal) {
    throw new Error(
      'External embedding provider requires explicit --allow-external authorisation',
    );
  }
  if (params.table === 'document_chunks' && !params.org) {
    throw new Error(
      'Re-embedding private document_chunks with an external provider requires --org scoping',
    );
  }
}

export function estimateReembedCost(
  texts: string[],
  inputPricePerMillion: number,
): { estimatedTokens: number; estimatedUsd: number } {
  const estimatedTokens = texts.reduce(
    (sum, text) => sum + estimateTokens(text),
    0,
  );
  const estimatedUsd = (estimatedTokens * inputPricePerMillion) / 1_000_000;
  return { estimatedTokens, estimatedUsd };
}

export async function main(argv = process.argv.slice(2)): Promise<void> {
  const options = parseReembedArgs(argv);
  const registry = loadRegistry();
  const embedKey = registry.routes.embedding?.[0];
  if (!embedKey) throw new Error('Missing embedding route');
  const embedModel = registry.models[embedKey];
  if (embedModel.spaceId !== options.space)
    throw new Error('Target space differs from configured embedding route');
  const embedProvider = registry.providers[embedModel.provider];
  const isExternalProvider = embedProvider.type === 'openai';

  assertReembedPrivacy({
    table: options.table,
    org: options.org,
    isExternalProvider,
    allowExternal: options.allowExternal,
  });

  const model = new ModelRouter(registry);
  const db = new Database();
  const relation = 'ai.' + options.table;
  const columns =
    options.table === 'document_chunks'
      ? ['content']
      : options.table === 'questions'
        ? ['question', 'answer']
        : ['name'];

  try {
    const rows = await db.write((trx) => {
      const q = trx<Record<string, string>>(relation)
        .select('id', ...columns)
        .whereRaw('embedding_space_id is distinct from ?', [options.space])
        .orderBy('id')
        .limit(options.limit);

      if (options.table === 'document_chunks' && options.org) {
        void q.whereExists(
          trx('ai.document_access')
            .select(1)
            .whereRaw(
              'ai.document_access.document_id = ai.document_chunks.document_id',
            )
            .andWhere('ai.document_access.organisation_id', options.org),
        );
      } else if (options.table === 'questions') {
        if (options.org) {
          void q.where('organisation_id', options.org);
        } else if (isExternalProvider) {
          void q.where('visibility', 'shared');
        }
      }
      return q;
    });

    const texts = rows.map((row) => columns.map((key) => row[key]).join(' '));
    const estimate = estimateReembedCost(texts, embedModel.pricing[0]);

    if (options.dryRun) {
      console.log({
        dryRun: true,
        table: options.table,
        space: options.space,
        organisationId: options.org ?? null,
        selected: rows.length,
        ...estimate,
        maxTokens: options.maxTokens,
        maxCostUsd: options.maxCostUsd,
      });
      return;
    }

    if (
      estimate.estimatedTokens > options.maxTokens ||
      (options.maxCostUsd > 0 && estimate.estimatedUsd > options.maxCostUsd)
    ) {
      throw new Error(
        `Estimated maintenance cost (${estimate.estimatedTokens} tokens, $${estimate.estimatedUsd.toFixed(4)}) exceeds budget`,
      );
    }

    const outcome = await withJobUsage(
      async () => {
        let updated = 0;
        for (let idx = 0; idx < rows.length; idx++) {
          const row = rows[idx];
          const text = texts[idx];
          const value = await model.embed('embedding', text);
          updated += await db.write((trx) =>
            trx(relation)
              .where({ id: row.id })
              .whereRaw('embedding_space_id is distinct from ?', [
                options.space,
              ])
              .update(embeddingColumns(value)),
          );
          if ((idx + 1) % 10 === 0 || idx + 1 === rows.length) {
            console.log({
              progress: `${idx + 1}/${rows.length}`,
              updated,
            });
          }
        }
        return { updated, selected: rows.length, ...estimate };
      },
      0,
      0,
      options.maxTokens,
      options.maxCostUsd,
    );
    if (outcome.error)
      throw new Error('Embedding request failed', { cause: outcome.error });
    console.log(outcome.result);
  } finally {
    await db.onModuleDestroy();
  }
}

if (require.main === module) {
  void main().catch((err) => {
    console.error(
      err instanceof Error ? err.message : 'Re-embedding batch failed',
    );
    process.exitCode = 1;
  });
}
