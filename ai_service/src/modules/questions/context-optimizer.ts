import type { Chunk, Generation, QuestionTypeName } from '../common/contracts';

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'that',
  'this',
  'with',
  'from',
  'are',
  'was',
  'were',
  'have',
  'has',
  'had',
  'not',
  'but',
  'what',
  'which',
  'when',
  'where',
  'who',
  'why',
  'how',
  'can',
  'will',
  'into',
  'than',
  'then',
  'also',
  'its',
  'their',
  'about',
  'following',
  'between',
  'during',
  'under',
  'over',
  'does',
  'did',
  'each',
  'other',
  'some',
  'such',
  'only',
  'more',
  'most',
]);

const EQUATION_PATTERN =
  /(?:[=≈≠≤≥±×÷√∫∑∏∆∞πθλμΩ]|\\(?:frac|sqrt|sum|int|alpha|beta|theta|pi|Delta)|[A-Za-z]\s*=\s*[-+\d(]|\b\d+(?:\.\d+)?\s*(?:m\/s\^?2?|km\/h|kg|cm|mm|nm|mol|k?J|k?W|k?Pa|Hz|eV|°C|K|N|V|A|Ω|s\^-?\d)\b|\^[{\d-])/i;

const DIAGRAM_CUE_PATTERN =
  /\b(?:fig(?:ure)?\.?\s*\d+|diagram|flowchart|graph|chart|circuit|labelled|labeled|sketch|illustration|plot|axes|axis|arrow|shown below|as shown)\b/i;

const NUMERIC_CUE_PATTERN =
  /\b(?:calculate|compute|find the value|solve|derive|equation|formula|substitute|given that|worked example|numerical|velocity|acceleration|force|energy|molarity|resistance|wavelength|probability)\b/i;

export function estimateTextTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(Buffer.byteLength(text, 'utf8') / 3));
}

export function normalizeContentText(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function contentTokens(text: string): Set<string> {
  // Preserve Unicode letters/digits (e.g. Hindi/Devanagari, regional scripts)
  // and mathematical operators/symbols so multilingual and numerical questions
  // are never collapsed into empty or identical token sets.
  const cleaned = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s+\-*/=^√±×÷≤≥≠≈]/gu, ' ');
  const out = new Set<string>();
  for (const token of cleaned.split(/\s+/)) {
    if (token.length > 0 && !STOP_WORDS.has(token)) {
      out.add(token);
    }
  }
  return out;
}

export function extractNumericSignature(text: string): string {
  // Preserve order and sign so "2 kg at 5 m/s" != "5 kg at 2 m/s" and "-5" != "5".
  const matches = text
    .normalize('NFKC')
    .replace(/−/g, '-')
    .match(/(?<![\p{L}\p{N}])-?\d+(?:\.\d+)?/gu);
  if (!matches || matches.length === 0) return '';
  return matches.join('|');
}

export function hasDifferentNumbers(a: string, b: string): boolean {
  const sigA = extractNumericSignature(a);
  const sigB = extractNumericSignature(b);
  if (!sigA && !sigB) return false;
  return sigA !== sigB;
}

export function tokenJaccardSimilarity(a: string, b: string): number {
  const setA = contentTokens(a);
  const setB = contentTokens(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  return intersection / (setA.size + setB.size - intersection);
}

export function lexicalOverlapScore(query: string, text: string): number {
  const qTokens = contentTokens(query);
  if (qTokens.size === 0) return 0;
  const tTokens = contentTokens(text);
  if (tTokens.size === 0) return 0;
  let hits = 0;
  for (const tok of qTokens) {
    if (tTokens.has(tok)) hits++;
  }
  return hits / qTokens.size;
}

export function hasEquationSignals(text: string): boolean {
  return EQUATION_PATTERN.test(text);
}

export function hasTableSignals(chunk: Chunk): boolean {
  if (chunk.chunk_type === 'table') return true;
  const lines = chunk.content.split('\n');
  let pipeLines = 0;
  for (const line of lines) {
    if ((line.match(/\|/g)?.length ?? 0) >= 2) {
      pipeLines++;
      if (pipeLines >= 2) return true;
    }
  }
  return false;
}

export function hasDiagramSignals(chunk: Chunk): boolean {
  return (
    Boolean(chunk.metadata?.imageKey) ||
    chunk.chunk_type === 'image' ||
    chunk.chunk_type === 'mixed' ||
    DIAGRAM_CUE_PATTERN.test(chunk.content)
  );
}

export function chunkTypePriority(
  chunk: Chunk,
  questionType: QuestionTypeName,
): number {
  if (questionType === 'diagram-based') {
    if (chunk.metadata?.imageKey) return 4;
    if (chunk.chunk_type === 'image' || chunk.chunk_type === 'mixed') return 3;
    if (DIAGRAM_CUE_PATTERN.test(chunk.content)) return 2;
    return 0;
  }
  if (questionType === 'numerical') {
    let score = 0;
    if (hasEquationSignals(chunk.content)) score += 3;
    if (hasTableSignals(chunk)) score += 2;
    if (NUMERIC_CUE_PATTERN.test(chunk.content)) score += 1;
    return score;
  }
  if (hasTableSignals(chunk) || chunk.chunk_type === 'mixed') return 1;
  return 0;
}

/**
 * Finds the length of the longest suffix of `prev` that equals a prefix of `next`,
 * bounded to a reasonable chunk-overlap search window.
 */
function suffixPrefixOverlap(
  prev: string,
  next: string,
  minOverlap = 40,
  maxWindow = 600,
): number {
  const prevTail = prev.slice(-Math.min(prev.length, maxWindow));
  const maxLen = Math.min(prevTail.length, next.length, maxWindow);
  if (maxLen < minOverlap) return 0;

  // Probe descending from maxLen using a fast anchor check before exact compare.
  for (let len = maxLen; len >= minOverlap; len--) {
    if (prevTail.charCodeAt(prevTail.length - len) !== next.charCodeAt(0)) {
      continue;
    }
    if (prevTail.slice(prevTail.length - len) === next.slice(0, len)) {
      return len;
    }
  }
  return 0;
}

export interface DeduplicateOptions {
  deduplicate?: boolean;
  stripOverlap?: boolean;
  nearDuplicateThreshold?: number;
}

/**
 * Trims an oversized individual chunk to fit within a token budget counted by
 * UTF-8 bytes (safe for Devanagari/multilingual scripts and astral code points),
 * preferring newline, sentence, or whitespace boundaries.
 */
export function trimOversizedChunk(chunk: Chunk, maxTokens: number): Chunk {
  const budget = Math.max(64, maxTokens);
  if (estimateTextTokens(chunk.content) <= budget) {
    return chunk;
  }
  const maxBytes = budget * 3;
  // Binary-search the largest JS string prefix whose UTF-8 byte length <= maxBytes
  const text = chunk.content;
  let lo = 0;
  let hi = Math.min(text.length, maxBytes);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (Buffer.byteLength(text.slice(0, mid), 'utf8') <= maxBytes) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  // Avoid splitting a UTF-16 surrogate pair
  if (lo > 0 && lo < text.length) {
    const code = text.charCodeAt(lo - 1);
    if (code >= 0xd800 && code <= 0xdbff) lo -= 1;
  }
  const sliced = text.slice(0, lo);
  const lastSentence = Math.max(
    sliced.lastIndexOf('\n'),
    sliced.lastIndexOf('. '),
    sliced.lastIndexOf('। '),
  );
  const cut =
    lastSentence > sliced.length * 0.55
      ? lastSentence + 1
      : Math.max(sliced.lastIndexOf(' '), Math.floor(sliced.length * 0.8));
  const content = (cut > 0 ? sliced.slice(0, cut) : sliced).trim();
  return { ...chunk, content, metadata: { ...chunk.metadata } };
}

function canAttachImageMetadata(target: Chunk, source: Chunk): boolean {
  const key = source.metadata?.imageKey;
  if (!key || target.metadata?.imageKey) return false;
  // Require identical document AND page provenance before attaching visual metadata.
  if (
    target.document_id !== source.document_id ||
    target.page_number !== source.page_number
  ) {
    return false;
  }
  return key.startsWith(`images/${target.document_id}/`);
}

/**
 * Removes exact/near-duplicate chunks STRICTLY within the same document and page
 * while preserving provenance-safe visual metadata, never mutating caller objects,
 * and trims redundant suffix-prefix overlap on the same document and page.
 */
export function deduplicateAndTrimOverlap(
  chunks: Chunk[],
  options: DeduplicateOptions = {},
): Chunk[] {
  const doDedupe = options.deduplicate ?? true;
  const doStripOverlap = options.stripOverlap ?? true;
  const threshold = options.nearDuplicateThreshold ?? 0.96;

  const kept: Chunk[] = [];
  const seenByDocPage = new Map<string, Map<string, number>>();
  const keptTokens: Array<{
    docId: string;
    page: number;
    tokens: Set<string>;
    idx: number;
  }> = [];

  for (const chunk of chunks) {
    const raw = chunk.content.trim();
    if (!raw) continue;

    if (doDedupe) {
      const norm = normalizeContentText(raw);
      const docPageKey = `${chunk.document_id}:${chunk.page_number}`;
      let pageSeen = seenByDocPage.get(docPageKey);
      if (!pageSeen) {
        pageSeen = new Map<string, number>();
        seenByDocPage.set(docPageKey, pageSeen);
      }
      const existingIdx = pageSeen.get(norm);
      if (existingIdx !== undefined) {
        const existing = kept[existingIdx];
        const existingImg = existing.metadata?.imageKey;
        const incomingImg = chunk.metadata?.imageKey;
        // Never collapse two chunks that reference distinct images
        if (!existingImg || !incomingImg || existingImg === incomingImg) {
          if (canAttachImageMetadata(existing, chunk)) {
            existing.metadata = {
              ...existing.metadata,
              imageKey: incomingImg,
            };
          }
          continue;
        }
      }

      const tokens = contentTokens(raw);
      let isNearDup = false;
      if (tokens.size >= 12) {
        for (const prior of keptTokens) {
          // Only collapse near-duplicates on the same document & page with compatible images
          if (
            prior.docId !== chunk.document_id ||
            prior.page !== chunk.page_number
          ) {
            continue;
          }
          const priorImg = kept[prior.idx].metadata?.imageKey;
          const incomingImg = chunk.metadata?.imageKey;
          if (priorImg && incomingImg && priorImg !== incomingImg) {
            continue;
          }
          const minSize = Math.min(tokens.size, prior.tokens.size);
          const maxSize = Math.max(tokens.size, prior.tokens.size);
          if (minSize / maxSize < threshold) continue;
          let inter = 0;
          for (const t of tokens) {
            if (prior.tokens.has(t)) inter++;
          }
          const jaccard = inter / (tokens.size + prior.tokens.size - inter);
          if (jaccard >= threshold) {
            if (canAttachImageMetadata(kept[prior.idx], chunk)) {
              kept[prior.idx].metadata = {
                ...kept[prior.idx].metadata,
                imageKey: incomingImg,
              };
            }
            isNearDup = true;
            break;
          }
        }
      }
      if (isNearDup) continue;

      if (existingIdx === undefined) {
        pageSeen.set(norm, kept.length);
      }
      keptTokens.push({
        docId: chunk.document_id,
        page: chunk.page_number,
        tokens,
        idx: kept.length,
      });
    }

    let content = raw;
    if (doStripOverlap && kept.length > 0) {
      const prev = kept[kept.length - 1];
      const prevImg = prev.metadata?.imageKey;
      const incomingImg = chunk.metadata?.imageKey;
      if (
        prev.document_id === chunk.document_id &&
        prev.page_number === chunk.page_number &&
        (!prevImg || !incomingImg || prevImg === incomingImg)
      ) {
        const overlap = suffixPrefixOverlap(prev.content, content);
        if (overlap > 0 && content.length - overlap >= 40) {
          content = content.slice(overlap).trim();
        }
      }
    }

    kept.push({ ...chunk, content, metadata: { ...chunk.metadata } });
  }

  return kept;
}

/**
 * Selects the most relevant passages across the entire document for validating
 * a reusable candidate question using hybrid semantic + keyword scoring.
 */
export function selectRelevantPassages(
  questionText: string,
  answerText: string,
  chunks: Chunk[],
  maxPassages = 3,
  maxTokens = 1400,
  semanticScores?: Map<string, number>,
): Chunk[] {
  if (chunks.length === 0) return [];
  if (chunks.length <= maxPassages) {
    const out: Chunk[] = [];
    let used = 0;
    for (const c of chunks) {
      const fitted = trimOversizedChunk(c, maxTokens);
      const tok = estimateTextTokens(fitted.content);
      if (out.length > 0 && used + tok > maxTokens) break;
      out.push(fitted);
      used += tok;
    }
    return out;
  }

  const query = `${questionText} ${answerText}`;
  const queryNorm = normalizeContentText(answerText);
  const hasSemantic = Boolean(semanticScores && semanticScores.size > 0);
  const scored = chunks.map((chunk, idx) => {
    const qOverlap = lexicalOverlapScore(questionText, chunk.content);
    const aOverlap = lexicalOverlapScore(answerText, chunk.content);
    const combined = lexicalOverlapScore(query, chunk.content);
    const exactAnswerBoost =
      queryNorm.length >= 4 &&
      normalizeContentText(chunk.content).includes(queryNorm)
        ? 0.5
        : 0;
    const lexicalScore =
      qOverlap * 0.45 + aOverlap * 0.35 + combined * 0.2 + exactAnswerBoost;
    const sem = hasSemantic ? (semanticScores?.get(chunk.id) ?? 0) : 0;
    const score = hasSemantic ? sem * 0.65 + lexicalScore * 0.35 : lexicalScore;
    return { chunk, idx, score };
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);

  const chosen: Chunk[] = [];
  let usedTokens = 0;
  for (const entry of scored) {
    if (chosen.length >= maxPassages) break;
    const fitted = trimOversizedChunk(entry.chunk, maxTokens);
    const tok = estimateTextTokens(fitted.content);
    if (chosen.length > 0 && usedTokens + tok > maxTokens) continue;
    chosen.push(fitted);
    usedTokens += tok;
  }
  return chosen.length > 0
    ? chosen
    : [trimOversizedChunk(scored[0].chunk, maxTokens)];
}

export function getChunkTopicHints(chunk: Chunk): string[] {
  const meta = chunk.metadata as Record<string, unknown> | undefined;
  if (!meta) return [];
  const hints: string[] = [];
  for (const key of ['topicId', 'topic', 'chapter', 'section', 'heading']) {
    const val = meta[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      hints.push(val.trim());
    }
  }
  if (Array.isArray(meta.topicIds)) {
    for (const val of meta.topicIds) {
      if (typeof val === 'string' && val.trim().length > 0) {
        hints.push(val.trim());
      }
    }
  }
  return hints;
}

/**
 * Attributes a generated question ONLY to genuinely relevant topics from the
 * allowed taxonomy. Validates model-provided topic IDs against actual question
 * content and supporting passages instead of blindly trusting them.
 */
export function attributeTopics(params: {
  question: string;
  answer: string;
  explanation: string;
  citedChunks: Chunk[];
  resolvedTopics: Array<{ id: string; name: string }>;
  explicitTopicIds: string[];
  llmTopicIds: string[];
}): string[] {
  const {
    question,
    answer,
    explanation,
    citedChunks,
    resolvedTopics,
    explicitTopicIds,
    llmTopicIds,
  } = params;

  const allowedIds =
    explicitTopicIds.length > 0
      ? explicitTopicIds
      : resolvedTopics.map((t) => t.id);
  const allowedSet = new Set(allowedIds);

  // Single-topic request or single available topic: straightforward match
  if (allowedIds.length <= 1) {
    return allowedIds;
  }

  // Score every allowed topic against question, answer, explanation, and cited passages
  const qaText = `${question} ${answer} ${explanation}`;
  const qaNorm = normalizeContentText(qaText);
  const citedText = citedChunks.map((c) => c.content).join(' ');
  const citedHints = new Set(
    citedChunks.flatMap((c) =>
      getChunkTopicHints(c).map((h) => h.toLowerCase()),
    ),
  );
  const modelSet = new Set(llmTopicIds.filter((id) => allowedSet.has(id)));

  const scored: Array<{ id: string; score: number; modelPicked: boolean }> = [];
  for (const topic of resolvedTopics) {
    if (!allowedSet.has(topic.id)) continue;
    const topicNameNorm = normalizeContentText(topic.name);
    let score = 0;

    if (
      citedHints.has(topic.id.toLowerCase()) ||
      citedHints.has(topicNameNorm)
    ) {
      score += 1.0;
    }
    if (topicNameNorm.length >= 3 && qaNorm.includes(topicNameNorm)) {
      score += 0.9;
    }
    score += lexicalOverlapScore(topic.name, qaText) * 0.8;
    if (citedText) {
      score += lexicalOverlapScore(topic.name, citedText) * 0.35;
    }
    scored.push({
      id: topic.id,
      score,
      modelPicked: modelSet.has(topic.id),
    });
  }

  scored.sort((a, b) => b.score - a.score);

  // Validate model-provided topic IDs against content/passage relevance.
  // Keep only model picks backed by genuine content or passage evidence.
  if (modelSet.size > 0) {
    const validatedModel = scored
      .filter((s) => s.modelPicked && s.score >= 0.2)
      .slice(0, 3)
      .map((s) => s.id);
    if (validatedModel.length > 0) {
      return validatedModel;
    }
  }

  const relevant = scored.filter((s) => s.score >= 0.45);
  if (relevant.length > 0) {
    const topScore = relevant[0].score;
    return relevant
      .filter((s) => s.score >= Math.max(0.45, topScore * 0.6))
      .slice(0, 3)
      .map((s) => s.id);
  }

  if (scored.length > 0 && scored[0].score >= 0.25) {
    return [scored[0].id];
  }
  return [];
}

export interface GenerationPayload {
  type: QuestionTypeName;
  difficulty: Generation['difficulty'];
  grade: string;
  language: string;
  topics?: Array<{ id: string; name: string }>;
  sources?: Array<{ id: string; page: number; text: string }>;
  avoid?: string[];
}

/**
 * Constructs a minimal generation payload excluding internal UUIDs,
 * idempotency keys, global job count, and unrelated metadata.
 */
export function buildGenerationPayload(params: {
  generation: Generation;
  topics: Array<{ id: string; name: string }>;
  sources: Array<{ id: string; page: number; text: string }>;
  avoidStems: string[];
}): GenerationPayload {
  const { generation, topics, sources, avoidStems } = params;
  const payload: GenerationPayload = {
    type: generation.questionType,
    difficulty: generation.difficulty,
    grade: generation.gradeLevel,
    language: generation.language,
  };
  if (topics.length > 0) {
    payload.topics = topics;
  }
  if (sources.length > 0) {
    payload.sources = sources;
  }
  if (avoidStems.length > 0) {
    payload.avoid = avoidStems;
  }
  return payload;
}

/**
 * Selects the most relevant and recent prior question stems to send as
 * anti-duplication hints without bloating every batch prompt.
 */
export function selectRecentStems(
  stems: Iterable<string>,
  groupText: string,
  maxStems = 12,
  maxChars = 140,
): string[] {
  if (maxStems <= 0) return [];
  const list: string[] = [];
  for (const s of stems) {
    if (s && s.trim().length > 0) list.push(s.trim());
  }
  if (list.length === 0) return [];
  if (list.length <= maxStems || !groupText.trim()) {
    return list.slice(-maxStems).map((s) => s.slice(0, maxChars));
  }

  // Prioritize stems overlapping the current source group + most recent entries
  const recentSet = new Set(list.slice(-Math.ceil(maxStems / 2)));
  const scored = list.map((stem, idx) => ({
    stem,
    idx,
    score:
      lexicalOverlapScore(groupText, stem) + (recentSet.has(stem) ? 0.35 : 0),
  }));
  scored.sort((a, b) => b.score - a.score || b.idx - a.idx);
  return scored
    .slice(0, maxStems)
    .map((entry) => entry.stem.slice(0, maxChars));
}

export interface ValidationInputItem {
  index: number;
  question: string;
  answer: string;
  explanation?: string;
  options?: string[];
  correctOptions?: string[];
  grade?: string;
  passages: string[];
}

export interface DeduplicatedValidationPayload {
  sources: Array<{ id: string; text: string }>;
  items: Array<{
    index: number;
    question: string;
    answer: string;
    explanation?: string;
    options?: string[];
    correctOptions?: string[];
    grade?: string;
    sourceIds: string[];
  }>;
}

/**
 * Deduplicates unique source passages inside a validation slice and references
 * them via compact source IDs ("S1", "S2", ...), excluding internal UUIDs.
 */
export function buildValidationPayload(
  slice: ValidationInputItem[],
): DeduplicatedValidationPayload {
  const passageToId = new Map<string, string>();
  const sources: Array<{ id: string; text: string }> = [];

  const items = slice.map((item) => {
    const sourceIds: string[] = [];
    for (const raw of item.passages) {
      const text = raw.trim();
      if (!text) continue;
      let id = passageToId.get(text);
      if (!id) {
        id = `S${sources.length + 1}`;
        passageToId.set(text, id);
        sources.push({ id, text });
      }
      if (!sourceIds.includes(id)) {
        sourceIds.push(id);
      }
    }
    const compact: DeduplicatedValidationPayload['items'][number] = {
      index: item.index,
      question: item.question,
      answer: item.answer,
      sourceIds,
    };
    if (item.explanation && item.explanation.trim().length > 0) {
      compact.explanation = item.explanation;
    }
    if (item.options && item.options.length > 0) {
      compact.options = item.options;
    }
    if (item.correctOptions && item.correctOptions.length > 0) {
      compact.correctOptions = item.correctOptions;
    }
    if (item.grade) {
      compact.grade = item.grade;
    }
    return compact;
  });

  return { sources, items };
}

/**
 * Splits validation items into slices respecting both maximum item count and
 * dynamic token budget (counting each unique passage only once per slice).
 */
export function sliceValidationItems(
  items: ValidationInputItem[],
  maxBatchSize: number,
  maxTokens: number,
): ValidationInputItem[][] {
  if (items.length === 0) return [];
  const slices: ValidationInputItem[][] = [];
  let current: ValidationInputItem[] = [];
  let currentSources = new Set<string>();
  let currentTokens = 0;

  for (const item of items) {
    let addedTokens = estimateTextTokens(
      `${item.question} ${item.answer} ${item.explanation ?? ''} ${(item.options ?? []).join(' ')}`,
    );
    const newSources: string[] = [];
    for (const raw of item.passages) {
      const text = raw.trim();
      if (text && !currentSources.has(text)) {
        addedTokens += estimateTextTokens(text);
        newSources.push(text);
      }
    }

    if (
      current.length > 0 &&
      (current.length >= maxBatchSize ||
        currentTokens + addedTokens > maxTokens)
    ) {
      slices.push(current);
      current = [];
      currentSources = new Set<string>();
      currentTokens = 0;
      // Recompute added tokens with empty source set
      addedTokens = estimateTextTokens(
        `${item.question} ${item.answer} ${item.explanation ?? ''} ${(item.options ?? []).join(' ')}`,
      );
      const uniqueForFresh = new Set<string>();
      for (const raw of item.passages) {
        const text = raw.trim();
        if (text && !uniqueForFresh.has(text)) {
          uniqueForFresh.add(text);
          addedTokens += estimateTextTokens(text);
        }
      }
      for (const s of uniqueForFresh) currentSources.add(s);
      current.push(item);
      currentTokens = addedTokens;
      continue;
    }

    for (const s of newSources) currentSources.add(s);
    current.push(item);
    currentTokens += addedTokens;
  }

  if (current.length > 0) {
    slices.push(current);
  }
  return slices;
}

/**
 * Computes initial batch size based on question complexity and configuration.
 * Starts at 3-5 for MCQs/simple types when adaptive batching is enabled, and
 * stays conservative (1-2) for complex types (long-answer, numerical, diagram-based).
 */
export function computeInitialBatchSize(params: {
  questionType: QuestionTypeName;
  needed: number;
  baseBatchSize: number;
  mcqBatchSize: number;
  adaptiveEnabled: boolean;
}): number {
  const { questionType, needed, baseBatchSize, mcqBatchSize, adaptiveEnabled } =
    params;
  if (needed <= 0) return 1;
  if (!adaptiveEnabled) {
    return Math.min(needed, Math.max(1, baseBatchSize));
  }
  switch (questionType) {
    case 'mcq':
    case 'true-false':
    case 'fill-in-the-blanks':
      return Math.min(needed, Math.max(baseBatchSize, mcqBatchSize));
    case 'multiple-select':
    case 'short-answer':
      return Math.min(
        needed,
        Math.max(baseBatchSize, Math.min(3, mcqBatchSize)),
      );
    case 'numerical':
    case 'long-answer':
    case 'diagram-based':
      return Math.min(needed, Math.max(1, Math.min(2, baseBatchSize)));
  }
}

export function nextAdaptiveBatchSize(params: {
  current: number;
  questionType: QuestionTypeName;
  needed: number;
  succeeded: boolean;
  maxMcqBatchSize: number;
  adaptiveEnabled: boolean;
  hadTruncationOrInvalid: boolean;
  acceptanceRate?: number;
  minAcceptanceForScaleUp?: number;
}): number {
  const {
    current,
    questionType,
    needed,
    succeeded,
    maxMcqBatchSize,
    adaptiveEnabled,
    hadTruncationOrInvalid,
    acceptanceRate,
    minAcceptanceForScaleUp = 0.7,
  } = params;

  if (hadTruncationOrInvalid) {
    return Math.max(1, Math.floor(current / 2));
  }
  if (!adaptiveEnabled || !succeeded) {
    return Math.min(current, Math.max(1, needed));
  }
  const ceiling =
    questionType === 'mcq' ||
    questionType === 'true-false' ||
    questionType === 'fill-in-the-blanks'
      ? Math.max(5, maxMcqBatchSize)
      : questionType === 'multiple-select' || questionType === 'short-answer'
        ? 3
        : 2;

  if (acceptanceRate !== undefined) {
    if (acceptanceRate < 0.4) {
      return Math.max(1, Math.min(needed, current - 1));
    }
    if (acceptanceRate < minAcceptanceForScaleUp) {
      return Math.min(current, Math.max(1, needed));
    }
  }
  return Math.min(needed, ceiling, current + 1);
}
