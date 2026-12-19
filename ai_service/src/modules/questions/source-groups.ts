import type { Chunk, QuestionTypeName } from '../common/contracts';
import { config } from '../common/config';
import {
  chunkTypePriority,
  deduplicateAndTrimOverlap,
  estimateTextTokens,
  trimOversizedChunk,
} from './context-optimizer';

export interface SourceGroup {
  id: string;
  chunks: Chunk[];
  documentIds: string[];
  pages: number[];
  topicKey?: string;
  estimatedTokens?: number;
}

export interface SourceGroupOptions {
  maxTokens?: number;
  maxChunksPerGroup?: number;
  deduplicate?: boolean;
  stripOverlap?: boolean;
  prioritizeQuestionType?: boolean;
  balanceDocuments?: boolean;
  preserveInputOrder?: boolean;
  /**
   * - 'coverage': distribute evenly across chapters, sections, and pages (whole-document).
   * - 'relevance': preserve upstream hybrid semantic relevance ranking (topic-specific).
   */
  mode?: 'coverage' | 'relevance';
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
  for (const key of ['topicId', 'topic', 'chapter', 'section']) {
    const val = meta[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return undefined;
}

function interleaveLists<T>(lists: T[][]): T[] {
  const out: T[] = [];
  const maxLen = Math.max(...lists.map((l) => l.length), 0);
  for (let i = 0; i < maxLen; i++) {
    for (const list of lists) {
      if (i < list.length) {
        out.push(list[i]);
      }
    }
  }
  return out;
}

/**
 * Divides eligible document chunks into diverse, token-budgeted, document-balanced
 * source groups. In 'coverage' mode (whole-document) groups are spread across
 * chapters/sections/pages; in 'relevance' mode (topic-specific) upstream hybrid
 * semantic relevance order is strictly preserved.
 */
export function buildSourceGroups(
  chunks: Chunk[],
  questionType: QuestionTypeName,
  groupSize: number,
  options: SourceGroupOptions = {},
): SourceGroup[] {
  const maxTokens = Math.max(
    64,
    options.maxTokens ?? config.AI_SOURCE_GROUP_MAX_TOKENS,
  );
  const maxChunksPerGroup = Math.max(1, options.maxChunksPerGroup ?? groupSize);
  const doDeduplicate = options.deduplicate ?? true;
  const doStripOverlap = options.stripOverlap ?? true;
  const doPrioritize = options.prioritizeQuestionType ?? true;
  const balanceDocuments = options.balanceDocuments ?? true;
  const isRelevanceMode =
    options.mode === 'relevance' || options.preserveInputOrder === true;

  const processed = (
    doDeduplicate || doStripOverlap
      ? deduplicateAndTrimOverlap(chunks, {
          deduplicate: doDeduplicate,
          stripOverlap: doStripOverlap,
        })
      : chunks
          .filter((c) => c.content.trim().length > 0)
          .map((c) => ({ ...c, metadata: { ...c.metadata } }))
  ).map((c) => trimOversizedChunk(c, maxTokens));
  if (processed.length === 0) return [];

  // Group chunks by document -> topic/chapter/section bucket (coverage mode)
  // or preserve ranked order per document (relevance mode).
  const docBuckets = new Map<string, Map<string, Chunk[]>>();
  for (const chunk of processed) {
    let byTopic = docBuckets.get(chunk.document_id);
    if (!byTopic) {
      byTopic = new Map<string, Chunk[]>();
      docBuckets.set(chunk.document_id, byTopic);
    }
    const topicKey = isRelevanceMode ? undefined : getTopicKey(chunk);
    const bucketKey = topicKey ? `topic:${topicKey}` : 'ordered';
    const list = byTopic.get(bucketKey);
    if (list) {
      list.push(chunk);
    } else {
      byTopic.set(bucketKey, [chunk]);
    }
  }

  let groupSeq = 0;
  const perDocGroupLists: SourceGroup[][] = [];

  for (const [, byTopic] of docBuckets.entries()) {
    const bucketGroupLists: SourceGroup[][] = [];

    for (const [bucketKey, bucketChunks] of byTopic.entries()) {
      // Never re-sort by page_number in relevance mode — preserve semantic ranking.
      const sorted = isRelevanceMode
        ? [...bucketChunks]
        : [...bucketChunks].sort((a, b) => {
            if (doPrioritize) {
              const pa = chunkTypePriority(a, questionType);
              const pb = chunkTypePriority(b, questionType);
              if (pa !== pb) return pb - pa;
            }
            return (a.page_number ?? 0) - (b.page_number ?? 0);
          });

      // Dynamic token-budgeted packing bounded by maxChunksPerGroup & maxTokens
      const rawGroups: SourceGroup[] = [];
      let currentSlice: Chunk[] = [];
      let currentTokens = 0;

      const flush = (): void => {
        if (currentSlice.length === 0) return;
        groupSeq += 1;
        rawGroups.push({
          id: `G${groupSeq}`,
          chunks: currentSlice,
          documentIds: [...new Set(currentSlice.map((c) => c.document_id))],
          pages: [...new Set(currentSlice.map((c) => c.page_number))].sort(
            (a, b) => a - b,
          ),
          topicKey: bucketKey.startsWith('topic:')
            ? bucketKey.slice('topic:'.length)
            : undefined,
          estimatedTokens: currentTokens,
        });
        currentSlice = [];
        currentTokens = 0;
      };

      for (const chunk of sorted) {
        const tok = estimateTextTokens(chunk.content);
        if (
          currentSlice.length > 0 &&
          (currentSlice.length >= maxChunksPerGroup ||
            currentTokens + tok > maxTokens)
        ) {
          flush();
        }
        currentSlice.push(chunk);
        currentTokens += tok;
      }
      flush();

      if (isRelevanceMode) {
        bucketGroupLists.push(rawGroups);
      } else {
        const hasPriorityBoost =
          doPrioritize &&
          (questionType === 'diagram-based' || questionType === 'numerical') &&
          rawGroups.length > 1 &&
          chunkTypePriority(rawGroups[0].chunks[0], questionType) >
            chunkTypePriority(
              rawGroups[rawGroups.length - 1].chunks[0],
              questionType,
            );
        if (hasPriorityBoost) {
          bucketGroupLists.push(rawGroups);
        } else {
          const order = spreadIndices(rawGroups.length);
          bucketGroupLists.push(order.map((idx) => rawGroups[idx]));
        }
      }
    }

    perDocGroupLists.push(interleaveLists(bucketGroupLists));
  }

  if (balanceDocuments && perDocGroupLists.length > 1) {
    // Round-robin across documents FIRST so large textbooks never crowd out
    // smaller curated documents.
    return interleaveLists(perDocGroupLists);
  }

  return perDocGroupLists.flat();
}
