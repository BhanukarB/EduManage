import type { Knex } from 'knex';
import type { Embedding } from '../providers/models';

// CASE also guards the distance operation if PostgreSQL reorders WHERE predicates.
export function cosineDistance(
  trx: Knex.Transaction,
  value: Embedding,
  alias?: 'q' | 'c',
): Knex.Raw {
  const prefix = alias ? alias + '.' : '';
  return trx.raw('case when ?? = ? then ?? <=> ?::vector end', [
    prefix + 'embedding_space_id',
    value.spaceId,
    prefix + 'embedding',
    JSON.stringify(value.vector),
  ]);
}

export function embeddingColumns(
  value?: Embedding,
): Record<string, string | number | null> {
  return {
    embedding: value ? JSON.stringify(value.vector) : null,
    embedding_provider: value?.provider ?? null,
    embedding_model: value?.model ?? null,
    embedding_space_id: value?.spaceId ?? null,
    embedding_dimensions: value?.dimensions ?? null,
  };
}
