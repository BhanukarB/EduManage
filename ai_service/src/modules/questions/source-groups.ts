import type { Chunk, QuestionTypeName } from '../common/contracts';

export interface SourceGroup {
  id: string;
  chunks: Chunk[];
  documentIds: string[];
  pages: number[];
  topicKey?: string;
}

/**
 * Generates a deterministic low-discrepancy permutation of [0, length)
 * so any prefix of groups spans the full document range evenly.
 */
function spreadIndices(length: number): number[] {
  if (length <= 1) return length === 1 ? [0] : [];
  const result: number[] = [];
  const visited = new Set<number>();
  const queue: Array<[number, number]> = [[0, length - 1]];

  while (queue.length > 0) {
    const [lo, hi] = queue.shift()!;
    if (lo > hi) continue;
    const mid = lo === 0 && hi === length - 1 ? 0 : Math.floor((lo + hi) / 2);
    if (!visited.has(mid)) {
      visited.add(mid);
      result.push(mid);
    }
    if (mid === 0 && lo === 0 && hi > 0) {
      queue.push([1, hi]);
    } else {
      if (lo <= mid - 1) queue.push([lo, mid - 1]);
      if (mid + 1 <= hi) queue.push([mid + 1, hi]);
    }
  }
  return result;
}

function getTopicKey(chunk: Chunk): string | undefined {
  const meta = chunk.metadata as Record<string, unknown> | undefined;
  if (!meta) return undefined;
  for (const key of ['topicId', 'topic', 'section']) {
    const val = meta[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return undefined;
}

/**
 * Divides eligible document chunks into diverse topic-based or page-based source groups
 * and orders them to maximize coverage across all documents and pages.
 */
export function buildSourceGroups(
  chunks: Chunk[],
  questionType: QuestionTypeName,
  groupSize: number,
): SourceGroup[] {
  const eligible = chunks.filter((c) => c.content.trim().length > 0);
  if (eligible.length === 0) return [];

  const effectiveSize = Math.max(1, groupSize);
  const buckets = new Map<string, Chunk[]>();

  for (const chunk of eligible) {
    const topicKey = getTopicKey(chunk);
    const bucketKey = topicKey
      ? `${chunk.document_id}:topic:${topicKey}`
      : `${chunk.document_id}:pages`;
    const list = buckets.get(bucketKey);
    if (list) {
      list.push(chunk);
    } else {
      buckets.set(bucketKey, [chunk]);
    }
  }

  const bucketGroupLists: SourceGroup[][] = [];
  let groupSeq = 0;

  for (const [bucketKey, bucketChunks] of buckets.entries()) {
    const sorted = [...bucketChunks].sort((a, b) => {
      if (questionType === 'diagram-based') {
        const aVisual =
          Boolean(a.metadata?.imageKey) ||
          a.chunk_type === 'image' ||
          a.chunk_type === 'mixed';
        const bVisual =
          Boolean(b.metadata?.imageKey) ||
          b.chunk_type === 'image' ||
          b.chunk_type === 'mixed';
        if (aVisual !== bVisual) return aVisual ? -1 : 1;
      }
      return (a.page_number ?? 0) - (b.page_number ?? 0);
    });

    const rawGroups: SourceGroup[] = [];
    for (let i = 0; i < sorted.length; i += effectiveSize) {
      const slice = sorted.slice(i, i + effectiveSize);
      groupSeq += 1;
      rawGroups.push({
        id: `G${groupSeq}`,
        chunks: slice,
        documentIds: [...new Set(slice.map((c) => c.document_id))],
        pages: [...new Set(slice.map((c) => c.page_number))].sort(
          (a, b) => a - b,
        ),
        topicKey: bucketKey.includes(':topic:')
          ? bucketKey.split(':topic:')[1]
          : undefined,
      });
    }

    const order = spreadIndices(rawGroups.length);
    bucketGroupLists.push(order.map((idx) => rawGroups[idx]));
  }

  // Round-robin interleave across buckets/documents for diversity
  const interleaved: SourceGroup[] = [];
  const maxLen = Math.max(...bucketGroupLists.map((l) => l.length), 0);
  for (let i = 0; i < maxLen; i++) {
    for (const list of bucketGroupLists) {
      if (i < list.length) {
        interleaved.push(list[i]);
      }
    }
  }

  return interleaved;
}
