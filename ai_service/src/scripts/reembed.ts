import '../env';
import { z } from 'zod';
import { Database } from '../modules/common/database';
import { ModelRouter } from '../modules/providers/model-router';
import { loadRegistry } from '../modules/providers/registry';
import { embeddingColumns } from '../modules/common/embedding';
import { withJobUsage } from '../modules/providers/usage';

// Operator-only writer command. One bounded batch; compare-and-set avoids stale writes.
async function main(): Promise<void> {
  const [table, space, limit] = z
    .tuple([
      z.enum(['document_chunks', 'questions', 'topics']),
      z.string().min(1),
      z.coerce.number().int().min(1).max(100),
    ])
    .parse(process.argv.slice(2));
  const registry = loadRegistry();
  if (registry.models[registry.routes.embedding![0]].spaceId !== space)
    throw new Error('Target space differs from configured embedding route');
  const model = new ModelRouter(registry);
  const db = new Database();
  const relation = 'ai.' + table;
  const columns =
    table === 'document_chunks'
      ? ['content']
      : table === 'questions'
        ? ['question', 'answer']
        : ['name'];
  try {
    const rows = await db.write((trx) =>
      trx<Record<string, string>>(relation)
        .select('id', ...columns)
        .whereRaw('embedding_space_id is distinct from ?', [space])
        .orderBy('id')
        .limit(limit),
    );
    const outcome = await withJobUsage(async () => {
      let updated = 0;
      for (const row of rows) {
        const text = columns.map((key) => row[key]).join(' ');
        const value = await model.embed('embedding', text);
        updated += await db.write((trx) =>
          trx(relation)
            .where(row)
            .whereRaw('embedding_space_id is distinct from ?', [space])
            .update(embeddingColumns(value)),
        );
      }
      return { updated, selected: rows.length };
    });
    if (outcome.error)
      throw new Error('Embedding request failed', { cause: outcome.error });
    console.log(outcome.result);
  } finally {
    await db.onModuleDestroy();
  }
}
void main().catch(() => {
  console.error('Re-embedding batch failed');
  process.exitCode = 1;
});
