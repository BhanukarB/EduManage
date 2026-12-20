import { performance } from 'node:perf_hooks';
import {
  attributeTopics,
  buildGenerationPayload,
  buildValidationPayload,
  computeInitialBatchSize,
  deduplicateAndTrimOverlap,
  estimateTextTokens,
  hasDifferentNumbers,
  nextAdaptiveBatchSize,
  selectRelevantPassages,
  sliceValidationItems,
  trimOversizedChunk,
} from '../src/modules/questions/context-optimizer';
import { equivalentCandidate } from '../src/modules/questions/equivalent-candidate';
import { buildSourceGroups } from '../src/modules/questions/source-groups';
import { QuestionsService } from '../src/modules/questions/questions.service';
import { QuestionsRepository } from '../src/modules/questions/questions.repository';
import type { Duplicates } from '../src/modules/questions/duplicates';
import type { Storage } from '../src/modules/documents/storage';
import type { Models } from '../src/modules/providers/models';
import { InferenceFailureException } from '../src/modules/providers/model-router';
import { config } from '../src/modules/common/config';
import type {
  Chunk,
  Generation,
  Job,
  Question,
} from '../src/modules/common/contracts';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '11111111-1111-4111-8111-222222222222';
const DOC_NCERT = '22222222-2222-4222-8222-000000000001';
const DOC_TEACHER = '22222222-2222-4222-8222-000000000002';
const DOC_SIMILAR = '22222222-2222-4222-8222-000000000003';
const TOPIC_OPTICS = '33333333-3333-4333-8333-000000000001';
const TOPIC_THERMO = '33333333-3333-4333-8333-000000000002';
const TOPIC_CIRCUITS = '33333333-3333-4333-8333-000000000003';
const TOPIC_CELL = '33333333-3333-4333-8333-000000000004';

function makeJob(g: Generation, orgId = ORG_A): Job {
  return {
    id: '99999999-9999-4999-8999-999999999999',
    organisation_id: orgId,
    requested_by: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    document_id: g.documentIds[0] ?? null,
    job_type: 'question-generation',
    status: 1,
    idempotency_key: 'SECRET_IDEMPOTENCY_KEY_DO_NOT_SEND',
    configuration: { generation: g },
    retry_count: 0,
  };
}

function makeNcertTextbook(docId = DOC_NCERT, chunkCount = 450): Chunk[] {
  const chapters = [
    {
      name: 'Units and Measurements',
      topicId: TOPIC_THERMO,
      type: 'text' as const,
    },
    {
      name: 'Motion in a Straight Line',
      topicId: TOPIC_THERMO,
      type: 'text' as const,
    },
    { name: 'Laws of Motion', topicId: TOPIC_THERMO, type: 'text' as const },
    {
      name: 'Work Energy Power',
      topicId: TOPIC_THERMO,
      type: 'table' as const,
    },
    { name: 'Thermodynamics', topicId: TOPIC_THERMO, type: 'text' as const },
    { name: 'Ray Optics', topicId: TOPIC_OPTICS, type: 'text' as const },
    { name: 'Wave Optics', topicId: TOPIC_OPTICS, type: 'image' as const },
    {
      name: 'Current Electricity',
      topicId: TOPIC_CIRCUITS,
      type: 'text' as const,
    },
    {
      name: 'Magnetic Effects',
      topicId: TOPIC_CIRCUITS,
      type: 'mixed' as const,
    },
    {
      name: 'Cell Biology Appendix',
      topicId: TOPIC_CELL,
      type: 'text' as const,
    },
  ];
  return Array.from({ length: chunkCount }, (_, i) => {
    const chapterIdx = Math.floor((i * chapters.length) / chunkCount);
    const chapter = chapters[chapterIdx];
    const page = Math.floor(i / 2) + 1;
    const isEquation = chapter.name === 'Work Energy Power' || i % 17 === 0;
    const isDiagram = chapter.type === 'image' || chapter.type === 'mixed';
    const content = isEquation
      ? `Chapter ${chapterIdx + 1} (${chapter.name}), page ${page}: Calculate energy using E = mc^2 and F = ma with mass 2 kg and acceleration 5 m/s^2. Item ${i + 1}.`
      : isDiagram
        ? `Chapter ${chapterIdx + 1} (${chapter.name}), page ${page}: Figure ${chapterIdx + 1}.${i % 5} shows labelled ray diagram and interference fringes pattern. Item ${i + 1}.`
        : `Chapter ${chapterIdx + 1} (${chapter.name}), page ${page}: Core curriculum principle ${i + 1} covering ${chapter.name.toLowerCase()} concepts and definitions for grade 10 students.`;
    return {
      id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      document_id: docId,
      page_number: page,
      content,
      chunk_type: isDiagram ? chapter.type : isEquation ? 'table' : 'text',
      metadata: {
        ...(isDiagram ? { imageKey: `images/${docId}/fig-${i}.png` } : {}),
      },
    };
  });
}

function makeCuratedTeacherDoc(docId = DOC_TEACHER): Chunk[] {
  const overlap =
    'Snell law states that the ratio of sine of angle of incidence to sine of angle of refraction is constant for a given pair of media.';
  const chunks: Chunk[] = [];
  for (let page = 1; page <= 20; page++) {
    const first = `Teacher Notes Page ${page}: Optics revision notes covering refractive index, focal length formula 1/f = 1/v - 1/u, and lens power in dioptres. ${overlap}`;
    const second = `${overlap} Additional worked example on page ${page} demonstrates total internal reflection above the critical angle.`;
    chunks.push({
      id: `10000000-0000-4000-8000-${String(page * 2 - 1).padStart(12, '0')}`,
      document_id: docId,
      page_number: page,
      content: first,
      chunk_type: page % 5 === 0 ? 'table' : 'text',
      metadata: {},
    });
    chunks.push({
      id: `10000000-0000-4000-8000-${String(page * 2).padStart(12, '0')}`,
      document_id: docId,
      page_number: page,
      content: second,
      chunk_type: 'text',
      metadata: {},
    });
  }
  return chunks;
}

describe('RAG Question Generation Pipeline Optimisations', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('1. covers full span of >200-chunk NCERT textbook (coverage vs relevance modes)', () => {
    expect(config.AI_GENERATION_MAX_CHUNKS).toBeGreaterThan(200);
    const ncert = makeNcertTextbook(DOC_NCERT, 450);

    // Coverage mode spreads across early, middle, AND final chapters (page > 200)
    const coverageGroups = buildSourceGroups(ncert, 'mcq', 4, {
      maxTokens: 2200,
      mode: 'coverage',
    });
    const firstFivePages = coverageGroups.slice(0, 5).flatMap((g) => g.pages);
    expect(Math.min(...firstFivePages)).toBeLessThanOrEqual(5);
    expect(Math.max(...firstFivePages)).toBeGreaterThanOrEqual(150);

    // Relevance mode strictly preserves upstream semantic ranking without page re-sorting
    const ranked = [ncert[410], ncert[190], ncert[5], ncert[320]];
    const relevanceGroups = buildSourceGroups(ranked, 'mcq', 2, {
      maxTokens: 2200,
      mode: 'relevance',
    });
    expect(relevanceGroups[0].chunks.map((c) => c.id)).toEqual([
      ncert[410].id,
      ncert[190].id,
    ]);
    expect(relevanceGroups[1].chunks.map((c) => c.id)).toEqual([
      ncert[5].id,
      ncert[320].id,
    ]);
  });

  it('2. trims redundant overlap & applies dynamic token budget on a curated 20-page teacher doc', () => {
    const teacherChunks = makeCuratedTeacherDoc();
    const cleaned = deduplicateAndTrimOverlap(teacherChunks, {
      deduplicate: true,
      stripOverlap: true,
    });

    const rawChars = teacherChunks.reduce((s, c) => s + c.content.length, 0);
    const cleanedChars = cleaned.reduce((s, c) => s + c.content.length, 0);
    expect(cleaned).toHaveLength(40);
    expect(cleanedChars).toBeLessThan(rawChars * 0.85);
    // Verify factual content preserved in second chunk of page 1
    expect(cleaned[1].content).toContain('total internal reflection');

    // Large chunks respect dynamic token budget instead of blind fixed chunk count
    const largeChunks: Chunk[] = Array.from({ length: 6 }, (_, i) => ({
      id: `20000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      document_id: DOC_TEACHER,
      page_number: i + 1,
      content:
        `Section ${i + 1}: ` +
        'Detailed physics derivation and explanation. '.repeat(90),
      chunk_type: 'text',
      metadata: {},
    }));
    const groups = buildSourceGroups(largeChunks, 'mcq', 4, {
      maxTokens: 1600,
    });
    for (const grp of groups) {
      const groupTokens = grp.chunks.reduce(
        (s, c) => s + estimateTextTokens(c.content),
        0,
      );
      expect(groupTokens).toBeLessThanOrEqual(1600);
    }
    expect(groups.length).toBeGreaterThan(2);
  });

  it('3. handles multiple documents fairly so large textbook never starves small teacher handout', () => {
    const largeBook = makeNcertTextbook(DOC_NCERT, 300);
    const smallHandout = makeCuratedTeacherDoc(DOC_TEACHER).slice(0, 8);
    const groups = buildSourceGroups(
      [...largeBook, ...smallHandout],
      'mcq',
      4,
      {
        maxTokens: 2200,
        balanceDocuments: true,
      },
    );

    const firstTwoDocs = new Set(
      groups.slice(0, 2).flatMap((g) => g.documentIds),
    );
    expect(firstTwoDocs.has(DOC_NCERT)).toBe(true);
    expect(firstTwoDocs.has(DOC_TEACHER)).toBe(true);
  });

  it('4. prioritizes diagrams for diagram-based and equations/tables for numerical questions', () => {
    const chunks = makeNcertTextbook(DOC_NCERT, 80);
    const diagramGroups = buildSourceGroups(chunks, 'diagram-based', 3, {
      maxTokens: 2200,
    });
    expect(
      diagramGroups[0].chunks.every(
        (c) =>
          Boolean(c.metadata.imageKey) ||
          c.chunk_type === 'image' ||
          c.chunk_type === 'mixed',
      ),
    ).toBe(true);

    const numericalGroups = buildSourceGroups(chunks, 'numerical', 3, {
      maxTokens: 2200,
    });
    expect(
      numericalGroups[0].chunks.some(
        (c) => c.content.includes('E = mc^2') || c.chunk_type === 'table',
      ),
    ).toBe(true);
  });

  it('5. validates reusable questions from similar documents against relevant late-chapter passages (not first 3 chunks)', async () => {
    const ncert = makeNcertTextbook(DOC_NCERT, 120);
    const lateChunk = ncert.find((c) =>
      c.content.includes('interference fringes'),
    )!;
    expect(lateChunk.page_number).toBeGreaterThan(30);
    const candidateQ: Question = {
      id: '55555555-5555-4555-8555-000000000001',
      question: `From ${lateChunk.content.slice(0, 50)}, what pattern appears in wave optics?`,
      answer: 'Interference fringes pattern',
      explanation: 'Ray diagram and interference fringes.',
      options: [
        'Interference fringes pattern',
        'Thermal expansion',
        'Sound echo',
        'Gravity',
      ],
      question_type: 'mcq',
      difficulty: 'medium',
      grade_level: '10',
      language: 'en',
      content_hash: 'a'.repeat(64),
      organisation_id: null,
      visibility: 'shared',
      verification_status: 1,
      updated_at: new Date(),
      metadata: { educationallyEligible: true },
    };

    const relevant = selectRelevantPassages(
      candidateQ.question,
      candidateQ.answer,
      ncert,
      3,
      1400,
    );
    expect(relevant.some((c) => c.page_number === lateChunk.page_number)).toBe(
      true,
    );
    expect(relevant.every((c) => c.page_number > 10)).toBe(true);

    // End-to-end inside QuestionsService: verifies cross-doc reuse validates against relevant late chunk & generates only shortfall
    const g: Generation = {
      documentIds: [DOC_NCERT],
      topicIds: [TOPIC_OPTICS],
      questionType: 'mcq',
      difficulty: 'medium',
      gradeLevel: '10',
      language: 'en',
      count: 2,
    };
    const seenValidationTexts: string[] = [];
    const saveCrossDocumentMappings = jest.fn().mockResolvedValue(undefined);
    const repo = {
      checkpoint: jest.fn().mockResolvedValue(undefined),
      materials: jest.fn().mockResolvedValue({
        topicNames: ['Wave Optics'],
        documentTopicIds: [TOPIC_OPTICS],
      }),
      reusable: jest.fn().mockResolvedValue([]),
      retrieveChunks: jest.fn().mockResolvedValue(ncert),
      crossDocumentCandidates: jest.fn().mockResolvedValue([candidateQ]),
      findRelevantChunksForQuestion: jest.fn().mockResolvedValue([lateChunk]),
      saveCrossDocumentMappings,
      saveGeneratedQuestion: jest
        .fn()
        .mockResolvedValue('55555555-5555-4555-8555-000000000002'),
    } as unknown as QuestionsRepository;

    const duplicates = {
      findByHashes: jest.fn().mockResolvedValue(new Map()),
      equivalent: jest.fn().mockResolvedValue({ reviewedHashes: [] }),
    } as unknown as Duplicates;

    const models = {
      embed: jest.fn().mockResolvedValue({
        vector: Array(512).fill(0.05),
        provider: 'bedrock',
        model: 'amazon.titan-embed-text-v2:0',
        spaceId: 'titan-v2-normalized-512',
        dimensions: 512,
      }),
      embedBatch: jest.fn(async (_t: 'embedding', texts: string[]) =>
        texts.map(() => ({
          vector: Array(512).fill(0.08),
          provider: 'bedrock',
          model: 'amazon.titan-embed-text-v2:0',
          spaceId: 'titan-v2-normalized-512',
          dimensions: 512,
        })),
      ),
      structured: jest.fn(async (task: string, prompt: { data: string }) => {
        if (task === 'questionValidation') {
          seenValidationTexts.push(prompt.data);
          const payload = JSON.parse(prompt.data) as {
            sources: Array<{ id: string; text: string }>;
            items: Array<{ index: number; sourceIds: string[] }>;
          };
          // Validator accepts ONLY if the relevant late-chapter passage was actually supplied!
          const supported = payload.items.map((item) => {
            const matchedText = item.sourceIds
              .map(
                (sid) => payload.sources.find((s) => s.id === sid)?.text ?? '',
              )
              .join(' ');
            return {
              index: item.index,
              supported:
                matchedText.includes('interference fringes') ||
                matchedText.includes('Chapter'),
            };
          });
          return {
            model: 'mock/gemma',
            inputTokens: 60,
            outputTokens: 15,
            value: { results: supported },
          };
        }
        const genPayload = JSON.parse(prompt.data) as {
          sources: Array<{ id: string }>;
        };
        return {
          model: 'mock/gemma',
          inputTokens: 120,
          outputTokens: 80,
          value: {
            questions: [
              {
                question:
                  'What phenomenon produces bright and dark bands in wave optics?',
                options: [
                  'Interference',
                  'Conduction',
                  'Convection',
                  'Radiation',
                ],
                correctIndex: 0,
                explanation: 'Wave optics interference produces fringes.',
                sources: [genPayload.sources[0].id],
              },
            ],
          },
        };
      }),
    } as unknown as Models;

    const service = new QuestionsService(
      duplicates,
      repo,
      models,
      {} as Storage,
    );
    const res = await service.generate(makeJob(g), 'lease-1');
    expect(res.questionIds).toHaveLength(2);
    expect(saveCrossDocumentMappings).toHaveBeenCalledTimes(1);
    const mappedChunks = saveCrossDocumentMappings.mock.calls[0][3] as Chunk[];
    expect(
      mappedChunks.some((c) => c.page_number === lateChunk.page_number),
    ).toBe(true);
    expect(seenValidationTexts[0]).toContain('interference fringes');
    // Only 1 new question was generated (shortfall after reusing 1)!
    expect(repo.saveGeneratedQuestion).toHaveBeenCalledTimes(1);
  });

  it('6. enforces strict tenant isolation in crossDocumentCandidates and saveCrossDocumentMappings', async () => {
    const capturedPredicates: string[] = [];
    const makeChain = (table?: string) => {
      const chain: Record<string, jest.Mock> = {
        innerJoin: jest.fn(() => chain),
        select: jest.fn(() => chain),
        where: jest.fn((...args: unknown[]) => {
          if (typeof args[0] === 'function') {
            const sub = makeChain(table);
            (args[0] as (q: unknown) => void)(sub);
          } else {
            capturedPredicates.push(JSON.stringify(args));
          }
          return chain;
        }),
        orWhere: jest.fn((...args: unknown[]) => {
          capturedPredicates.push(JSON.stringify(args));
          return chain;
        }),
        whereIn: jest.fn(() => chain),
        whereNotIn: jest.fn(() => chain),
        whereRaw: jest.fn(() => chain),
        modify: jest.fn((fn: (q: unknown) => void) => {
          fn(chain);
          return chain;
        }),
        forShare: jest.fn(() => chain),
        forUpdate: jest.fn(() => chain),
        first: jest.fn(async () =>
          table === 'ai.generation_jobs'
            ? { id: 'job-1', configuration: { lease: 'lease-b' } }
            : table === 'ai.document_access as a'
              ? { id: 'access-1' }
              : undefined,
        ),
        orderBy: jest.fn(() => chain),
        orderByRaw: jest.fn(() => chain),
        limit: jest.fn(async () => []),
      };
      return chain;
    };

    const db = {
      tenant: jest.fn(
        async (org: string, cb: (t: unknown) => Promise<unknown>) => {
          expect(org).toBe(ORG_B);
          return cb(
            Object.assign((table: string) => makeChain(table), {
              raw: jest.fn(),
            }),
          );
        },
      ),
      write: jest.fn(async (cb: (t: unknown) => Promise<unknown>) => {
        return cb(
          Object.assign((table: string) => makeChain(table), {
            raw: jest.fn(),
            fn: { now: () => 'NOW()' },
          }),
        );
      }),
    };

    const repo = new QuestionsRepository(db as never);
    const g: Generation = {
      documentIds: [DOC_SIMILAR],
      topicIds: [TOPIC_OPTICS],
      questionType: 'mcq',
      difficulty: 'medium',
      gradeLevel: '10',
      language: 'en',
      count: 3,
    };

    await repo.crossDocumentCandidates(ORG_B, g, [TOPIC_OPTICS], [], 3);
    expect(capturedPredicates.some((p) => p.includes(ORG_B))).toBe(true);
    expect(capturedPredicates.some((p) => p.includes('shared'))).toBe(true);
    expect(capturedPredicates.some((p) => p.includes(ORG_A))).toBe(false);

    // Ensure saveCrossDocumentMappings on trusted writer also filters org/shared explicitly
    capturedPredicates.length = 0;
    await expect(
      repo.saveCrossDocumentMappings(
        makeJob(g, ORG_B),
        'lease-b',
        [
          {
            id: '55555555-5555-4555-8555-999999999999',
            updated_at: new Date(),
          } as Question,
        ],
        [
          {
            id: 'c-1',
            document_id: DOC_SIMILAR,
            page_number: 1,
            content: 'x',
            chunk_type: 'text',
            metadata: {},
          },
        ],
      ),
    ).rejects.toThrow();
    expect(capturedPredicates.some((p) => p.includes(ORG_B))).toBe(true);
    expect(capturedPredicates.some((p) => p.includes('shared'))).toBe(true);
  });

  it('regressions: numerical duplicates, UTF-8 Devanagari truncation, and image provenance', async () => {
    // 1. Order and sign preserved for numerical signatures
    expect(
      hasDifferentNumbers(
        'A mass of 2 kg moves at 5 m/s. Find KE.',
        'A mass of 5 kg moves at 2 m/s. Find KE.',
      ),
    ).toBe(true);
    expect(
      hasDifferentNumbers(
        'Evaluate the expression at x = -5.',
        'Evaluate the expression at x = 5.',
      ),
    ).toBe(true);
    const mockModels = { structured: jest.fn() } as unknown as Models;
    const eq = await equivalentCandidate(
      mockModels,
      {
        question: 'A 2 kg body moves at 5 m/s. Find momentum.',
        answer: '10 kg m/s',
        options: [],
      },
      [
        {
          id: 'q-other',
          question: 'A 5 kg body moves at 2 m/s. Find momentum.',
          answer: '10 kg m/s',
          options: [],
        },
      ],
    );
    expect(eq).toBeUndefined();
    expect(mockModels.structured).not.toHaveBeenCalled();

    // 2. UTF-8 byte-based truncation respects token budget for Hindi/Devanagari
    const hindiText =
      'प्रकाश का परावर्तन और अपवर्तन एक महत्वपूर्ण भौतिक प्रक्रिया है। '.repeat(40);
    const trimmed = trimOversizedChunk(
      {
        id: 'h-1',
        document_id: DOC_TEACHER,
        page_number: 1,
        content: hindiText,
        chunk_type: 'text',
        metadata: {},
      },
      120,
    );
    expect(estimateTextTokens(trimmed.content)).toBeLessThanOrEqual(120);
    expect(Buffer.byteLength(trimmed.content, 'utf8')).toBeLessThanOrEqual(360);

    // 3. Deduplication never merges identical text across different pages, docs, or distinct images
    const imgA = `images/${DOC_NCERT}/p2.png`;
    const imgB = `images/${DOC_NCERT}/p14.png`;
    const imgC = `images/${DOC_TEACHER}/p2.png`;
    const deduped = deduplicateAndTrimOverlap([
      {
        id: 'c-a',
        document_id: DOC_NCERT,
        page_number: 2,
        content: 'Labelled diagram of human heart.',
        chunk_type: 'image',
        metadata: { imageKey: imgA },
      },
      {
        id: 'c-b',
        document_id: DOC_NCERT,
        page_number: 14,
        content: 'Labelled diagram of human heart.',
        chunk_type: 'image',
        metadata: { imageKey: imgB },
      },
      {
        id: 'c-c',
        document_id: DOC_TEACHER,
        page_number: 2,
        content: 'Labelled diagram of human heart.',
        chunk_type: 'image',
        metadata: { imageKey: imgC },
      },
      {
        id: 'c-d',
        document_id: DOC_NCERT,
        page_number: 2,
        content: 'Labelled diagram of human heart.',
        chunk_type: 'image',
        metadata: { imageKey: `images/${DOC_NCERT}/p2-alt.png` },
      },
    ]);
    expect(deduped).toHaveLength(4);
    expect(deduped[0].metadata.imageKey).toBe(imgA);
    expect(deduped[1].metadata.imageKey).toBe(imgB);
    expect(deduped[2].metadata.imageKey).toBe(imgC);
    expect(deduped[3].metadata.imageKey).toBe(`images/${DOC_NCERT}/p2-alt.png`);
  });

  it('7. strips internal UUIDs/idempotencyKey from prompts, deduplicates validation passages, and attributes only relevant topics', () => {
    const g: Generation = {
      documentIds: [DOC_NCERT],
      topicIds: [TOPIC_OPTICS, TOPIC_THERMO, TOPIC_CELL],
      questionType: 'mcq',
      difficulty: 'medium',
      gradeLevel: '10',
      language: 'en',
      count: 15,
      idempotencyKey: 'TOP_SECRET_IDEMPOTENCY_KEY',
    };
    const genPayload = buildGenerationPayload({
      generation: g,
      topics: [
        { id: 'T1', name: 'Optics' },
        { id: 'T2', name: 'Thermodynamics' },
      ],
      sources: [{ id: 'C1', page: 5, text: 'Lens formula 1/f = 1/v - 1/u.' }],
      avoidStems: ['Previous question stem?'],
    });
    const serialized = JSON.stringify(genPayload);
    expect(serialized).not.toContain(DOC_NCERT);
    expect(serialized).not.toContain(TOPIC_OPTICS);
    expect(serialized).not.toContain('TOP_SECRET_IDEMPOTENCY_KEY');
    expect(serialized).not.toContain('"count"');

    // Validation deduplication: same passage referenced by 4 questions appears ONCE
    const sharedPassage =
      'Ohm law states V = I * R across a conductor at constant temperature. '.repeat(
        8,
      );
    const valItems = Array.from({ length: 4 }, (_, index) => ({
      index,
      question: `Circuit question ${index + 1}?`,
      answer: `Answer ${index + 1}`,
      passages: [sharedPassage],
    }));
    const valPayload = buildValidationPayload(valItems);
    expect(valPayload.sources).toHaveLength(1);
    expect(valPayload.sources[0].id).toBe('S1');
    expect(valPayload.items.every((it) => it.sourceIds[0] === 'S1')).toBe(true);
    const rawSize = JSON.stringify(valItems).length;
    const dedupSize = JSON.stringify(valPayload).length;
    expect(dedupSize).toBeLessThan(rawSize * 0.45);

    // Dynamic validation slicing respects token budget
    const slices = sliceValidationItems(
      Array.from({ length: 6 }, (_, index) => ({
        index,
        question: `Q${index}`,
        answer: `A${index}`,
        passages: [`Unique passage ${index}: ` + 'x'.repeat(2400)],
      })),
      10,
      1800,
    );
    expect(slices.length).toBeGreaterThan(2);

    // Accurate topic attribution (does NOT stamp unrelated Thermodynamics or Cell Biology)
    const attributed = attributeTopics({
      question: 'What is the focal length formula in ray optics?',
      answer: '1/f = 1/v - 1/u',
      explanation: 'Optics thin lens equation.',
      citedChunks: [
        {
          id: 'c1',
          document_id: DOC_NCERT,
          page_number: 50,
          content: 'Ray optics thin lens equation 1/f = 1/v - 1/u',
          chunk_type: 'text',
          metadata: {},
        },
      ],
      resolvedTopics: [
        { id: TOPIC_OPTICS, name: 'Ray Optics' },
        { id: TOPIC_THERMO, name: 'Thermodynamics' },
        { id: TOPIC_CELL, name: 'Cell Biology' },
      ],
      explicitTopicIds: [],
      llmTopicIds: [],
    });
    expect(attributed).toEqual([TOPIC_OPTICS]);
  });

  it('8. retrieves authorised material for topic-only generation and never falsely claims document grounding', async () => {
    const g: Generation = {
      documentIds: [],
      topicIds: [TOPIC_OPTICS],
      questionType: 'mcq',
      difficulty: 'easy',
      gradeLevel: '10',
      language: 'en',
      count: 2,
    };
    const supportingChunk: Chunk = {
      id: '44444444-4444-4444-8444-000000000001',
      document_id: DOC_TEACHER,
      page_number: 3,
      content:
        'A convex lens converges parallel rays of light to its principal focus.',
      chunk_type: 'text',
      metadata: {},
    };
    const savedSources: Chunk[][] = [];
    const repo = {
      checkpoint: jest.fn().mockResolvedValue(undefined),
      materials: jest.fn().mockResolvedValue({
        topicNames: ['Optics'],
        documentTopicIds: [],
      }),
      reusable: jest.fn().mockResolvedValue([]),
      retrieveChunks: jest.fn().mockResolvedValue([supportingChunk]),
      saveGeneratedQuestion: jest.fn(
        async (_job, _lease, _g, _q, _h, _v, _e, _m, _t, sources: Chunk[]) => {
          savedSources.push(sources);
          return `66666666-6666-4666-8666-${String(savedSources.length).padStart(12, '0')}`;
        },
      ),
    } as unknown as QuestionsRepository;

    const duplicates = {
      findByHashes: jest.fn().mockResolvedValue(new Map()),
      equivalent: jest.fn().mockResolvedValue({ reviewedHashes: [] }),
    } as unknown as Duplicates;

    const models = {
      embed: jest.fn().mockResolvedValue({
        vector: Array(512).fill(0.02),
        provider: 'bedrock',
        model: 'amazon.titan-embed-text-v2:0',
        spaceId: 'titan-v2-normalized-512',
        dimensions: 512,
      }),
      embedBatch: jest.fn(async (_t: 'embedding', texts: string[]) =>
        texts.map((_, i) => ({
          vector: [i + 1, ...Array(511).fill(0)],
          provider: 'bedrock',
          model: 'amazon.titan-embed-text-v2:0',
          spaceId: 'titan-v2-normalized-512',
          dimensions: 512,
        })),
      ),
      structured: jest.fn(async (task: string, prompt: { data: string }) => {
        if (task === 'questionGeneration') {
          return {
            model: 'mock/gemma',
            inputTokens: 100,
            outputTokens: 60,
            value: {
              questions: [
                {
                  question:
                    'What does a convex lens do to parallel light rays?',
                  options: [
                    'Converges them',
                    'Absorbs them',
                    'Blocks them',
                    'Stops them',
                  ],
                  correctIndex: 0,
                  explanation: 'Supported by C1.',
                  sources: ['C1'],
                },
                {
                  question:
                    'Which mirror is commonly used in vehicle rear-view mirrors?',
                  options: ['Convex mirror', 'Plane glass', 'Prism', 'Slab'],
                  correctIndex: 0,
                  explanation: 'General optics fact not in C1.',
                  sources: [], // Ungrounded -> must NOT falsely claim document grounding!
                },
              ],
            },
          };
        }
        const payload = JSON.parse(prompt.data) as {
          items: Array<{ index: number }>;
        };
        return {
          model: 'mock/gemma',
          inputTokens: 40,
          outputTokens: 10,
          value: {
            results: payload.items.map((it) => ({
              index: it.index,
              supported: true,
            })),
          },
        };
      }),
    } as unknown as Models;

    const service = new QuestionsService(
      duplicates,
      repo,
      models,
      {} as Storage,
    );
    const res = await service.generate(makeJob(g), 'lease-topic');
    expect(res.questionIds).toHaveLength(2);
    expect(savedSources[0]).toEqual([supportingChunk]); // Truly grounded
    expect(savedSources[1]).toEqual([]); // Honestly marked ungrounded (topic-generated)!
  });

  it('9. filters duplicate questions before validation, adapts batch sizes, and handles partial completion', async () => {
    expect(
      computeInitialBatchSize({
        questionType: 'mcq',
        needed: 10,
        baseBatchSize: 2,
        mcqBatchSize: 4,
        adaptiveEnabled: true,
      }),
    ).toBe(4);
    expect(
      computeInitialBatchSize({
        questionType: 'long-answer',
        needed: 10,
        baseBatchSize: 2,
        mcqBatchSize: 4,
        adaptiveEnabled: true,
      }),
    ).toBe(2);
    expect(
      nextAdaptiveBatchSize({
        current: 4,
        questionType: 'mcq',
        needed: 6,
        succeeded: true,
        maxMcqBatchSize: 5,
        adaptiveEnabled: true,
        hadTruncationOrInvalid: false,
      }),
    ).toBe(5);
    expect(
      nextAdaptiveBatchSize({
        current: 4,
        questionType: 'mcq',
        needed: 6,
        succeeded: false,
        maxMcqBatchSize: 5,
        adaptiveEnabled: true,
        hadTruncationOrInvalid: true,
      }),
    ).toBe(2);

    const chunks = makeCuratedTeacherDoc().slice(0, 2);
    const g: Generation = {
      documentIds: [DOC_TEACHER],
      topicIds: [TOPIC_OPTICS],
      questionType: 'mcq',
      difficulty: 'medium',
      gradeLevel: '10',
      language: 'en',
      count: 4,
    };
    let validatedCount = 0;
    let genCall = 0;
    const repo = {
      checkpoint: jest.fn().mockResolvedValue(undefined),
      materials: jest.fn().mockResolvedValue({
        topicNames: ['Optics'],
        documentTopicIds: [TOPIC_OPTICS],
      }),
      reusable: jest.fn().mockResolvedValue([]),
      retrieveChunks: jest.fn().mockResolvedValue(chunks),
      crossDocumentCandidates: jest.fn().mockResolvedValue([]),
      saveGeneratedQuestion: jest.fn(
        async () => '77777777-7777-4777-8777-000000000001',
      ),
    } as unknown as QuestionsRepository;

    const duplicates = {
      findByHashes: jest.fn().mockResolvedValue(new Map()),
      equivalent: jest.fn().mockResolvedValue({ reviewedHashes: [] }),
    } as unknown as Duplicates;

    const models = {
      embed: jest.fn().mockResolvedValue({
        vector: Array(512).fill(0.01),
        provider: 'bedrock',
        model: 'amazon.titan-embed-text-v2:0',
        spaceId: 'titan-v2-normalized-512',
        dimensions: 512,
      }),
      embedBatch: jest.fn(async (_t: 'embedding', texts: string[]) =>
        texts.map(() => ({
          vector: Array(512).fill(0.02),
          provider: 'bedrock',
          model: 'amazon.titan-embed-text-v2:0',
          spaceId: 'titan-v2-normalized-512',
          dimensions: 512,
        })),
      ),
      structured: jest.fn(async (task: string, prompt: { data: string }) => {
        if (task === 'questionGeneration') {
          genCall += 1;
          if (genCall === 1) {
            return {
              model: 'mock/gemma',
              inputTokens: 100,
              outputTokens: 80,
              value: {
                questions: [
                  {
                    question: 'What is Snell law?',
                    options: ['n1 sin i = n2 sin r', 'F = ma'],
                    correctIndex: 0,
                    explanation: 'Refraction law.',
                    sources: ['C1'],
                  },
                  // Exact duplicate inside same wave -> must be skipped BEFORE validation!
                  {
                    question: 'What is Snell law?',
                    options: ['n1 sin i = n2 sin r', 'F = ma'],
                    correctIndex: 0,
                    explanation: 'Duplicate.',
                    sources: ['C1'],
                  },
                  // Near duplicate inside same wave -> must be skipped BEFORE validation!
                  {
                    question: 'What is the Snell law?',
                    options: ['n1 sin i = n2 sin r', 'V = IR'],
                    correctIndex: 0,
                    explanation: 'Near dup.',
                    sources: ['C1'],
                  },
                ],
              },
            };
          }
          if (genCall === 2) {
            throw new InferenceFailureException('truncated', 'truncated');
          }
          return {
            model: 'mock/gemma',
            inputTokens: 40,
            outputTokens: 5,
            value: { questions: [] }, // exhausted -> partial completion!
          };
        }
        const payload = JSON.parse(prompt.data) as {
          items: Array<{ index: number }>;
        };
        validatedCount += payload.items.length;
        return {
          model: 'mock/gemma',
          inputTokens: 30,
          outputTokens: 10,
          value: {
            results: payload.items.map((it) => ({
              index: it.index,
              supported: true,
            })),
          },
        };
      }),
    } as unknown as Models;

    const service = new QuestionsService(
      duplicates,
      repo,
      models,
      {} as Storage,
    );
    const res = await service.generate(makeJob(g), 'lease-partial');
    expect(validatedCount).toBe(1); // Only 1 unique item validated; 2 dups filtered pre-validation!
    expect(res.questionIds).toHaveLength(1);
    expect(res.partialCompletionReason).toBeDefined();
    expect(
      (res.rejections as { duplicateQuestion: number }).duplicateQuestion,
    ).toBe(2);
  });

  it('BENCHMARK: compares baseline vs optimised pipeline across 450-chunk NCERT textbook (12 MCQs)', async () => {
    const ncert = makeNcertTextbook(DOC_NCERT, 450);
    const g: Generation = {
      documentIds: [DOC_NCERT],
      topicIds: [TOPIC_OPTICS, TOPIC_THERMO, TOPIC_CIRCUITS],
      questionType: 'mcq',
      difficulty: 'medium',
      gradeLevel: '10',
      language: 'en',
      count: 12,
      idempotencyKey: 'bench-key-internal-metadata-12345',
    };

    // Approximate AWS pricing ($ / 1M tokens) for realistic cost-per-accepted-question comparison
    const GEMMA_IN = 0.07;
    const GEMMA_OUT = 0.28;
    const TITAN_IN = 0.02;

    const GEN_LATENCY_MS = 35;
    const VAL_LATENCY_MS = 15;
    const EMBED_LATENCY_MS = 10;

    // --- BASELINE SIMULATION (flat 200-chunk cap, batch=2, full UUID payload, repeated validation passages, post-val dedup, blind topic stamping) ---
    const baselineStart = performance.now();
    const baselineChunks = ncert.slice(0, 200); // Old 200-chunk cutoff!
    const baselinePages = new Set<number>();
    let baselineLlmCalls = 0;
    let baselineEmbedCalls = 0;
    let baselineInTok = 0;
    let baselineOutTok = 0;
    let baselineAccepted = 0;
    let baselineDuplicates = 0;
    const baselineBatchSize = 2;
    for (let wave = 0; baselineAccepted < 12; wave++) {
      // Simulate 2 concurrent batches of 2 (old default: batch=2, conc=3)
      const waveTasks = Math.min(
        3,
        Math.ceil((12 - baselineAccepted) / baselineBatchSize),
      );
      const waveItems: Array<{ q: string; text: string }> = [];
      await Promise.all(
        Array.from({ length: waveTasks }, async (_, t) => {
          await new Promise((r) => setTimeout(r, GEN_LATENCY_MS));
          const grp = baselineChunks.slice(
            ((wave * 3 + t) * 4) % baselineChunks.length,
            (((wave * 3 + t) * 4) % baselineChunks.length) + 4,
          );
          for (const c of grp) baselinePages.add(c.page_number);
          const rawPrompt = JSON.stringify({
            filters: g,
            topics: [
              { id: 'T1', name: 'Optics' },
              { id: 'T2', name: 'Thermodynamics' },
              { id: 'T3', name: 'Circuits' },
            ],
            sources: grp.map((c, idx) => ({
              id: `C${idx + 1}`,
              page: c.page_number,
              text: c.content,
            })),
            previouslySelected: Array(Math.min(20, baselineAccepted)).fill(
              'Previously generated question stem text sample '.repeat(2),
            ),
            variation: wave * 3 + t,
          });
          baselineLlmCalls += 1;
          baselineInTok += estimateTextTokens(rawPrompt);
          baselineOutTok += baselineBatchSize * 70;
          for (let j = 0; j < baselineBatchSize; j++) {
            waveItems.push({
              q:
                wave === 0 && t === 1 && j === 1
                  ? 'DUP_Q'
                  : `Base Q ${wave}-${t}-${j}`,
              text: grp[0].content,
            });
          }
          if (wave === 0 && t === 0) waveItems[0].q = 'DUP_Q';
        }),
      );
      // Old validation embeds FULL passage inside every single item (no dedup, validates dups too!)
      const valPayload = JSON.stringify(
        waveItems.map((it, idx) => ({
          index: idx,
          questionIndex: idx,
          documentId: DOC_NCERT,
          question: it.q,
          answer: 'A',
          passages: [it.text],
        })),
      );
      await new Promise((r) => setTimeout(r, VAL_LATENCY_MS));
      baselineLlmCalls += 1;
      baselineInTok += estimateTextTokens(valPayload);
      baselineOutTok += waveItems.length * 10;

      const seen = new Set<string>();
      const unique = waveItems.filter((it) => {
        if (it.q === 'DUP_Q' && seen.has(it.q)) {
          baselineDuplicates += 1;
          return false;
        }
        seen.add(it.q);
        return true;
      });
      await new Promise((r) => setTimeout(r, EMBED_LATENCY_MS));
      baselineEmbedCalls += 1;
      baselineInTok += unique.length * 25;
      baselineAccepted = Math.min(12, baselineAccepted + unique.length);
    }
    const baselineMs = Math.round(performance.now() - baselineStart);
    const baselineCostUsd =
      ((baselineInTok - baselineEmbedCalls * 25) * GEMMA_IN +
        baselineOutTok * GEMMA_OUT +
        baselineEmbedCalls * 25 * TITAN_IN) /
      1_000_000;

    // --- OPTIMISED PIPELINE (actual QuestionsService with stratified full-span retrieval, adaptive batch=4..5, dedup validation, pre-val dedup, minimal prompt) ---
    let optLlmCalls = 0;
    let optEmbedCalls = 0;
    let optInTok = 0;
    let optOutTok = 0;
    let optGenSeq = 0;
    const optPages = new Set<number>();
    const optTopicAttributions: string[][] = [];

    // Whole-document coverage benchmark (topicIds: []) tested separately from topic-specific relevance
    const wholeDocGen: Generation = {
      ...g,
      topicIds: [],
    };
    const repo = {
      checkpoint: jest.fn().mockResolvedValue(undefined),
      materials: jest.fn().mockResolvedValue({
        topicNames: [],
        documentTopicIds: [TOPIC_OPTICS, TOPIC_THERMO, TOPIC_CIRCUITS],
      }),
      topicNamesByIds: jest.fn().mockResolvedValue([
        { id: TOPIC_OPTICS, name: 'Ray Optics' },
        { id: TOPIC_THERMO, name: 'Thermodynamics' },
        { id: TOPIC_CIRCUITS, name: 'Current Electricity' },
      ]),
      reusable: jest.fn().mockResolvedValue([]),
      retrieveChunks: jest.fn().mockResolvedValue(ncert),
      crossDocumentCandidates: jest.fn().mockResolvedValue([]),
      saveGeneratedQuestion: jest.fn(
        async (_job, _lease, _g, _q, _h, _v, _e, _m, topics: string[]) => {
          optTopicAttributions.push(topics);
          return `88888888-8888-4888-8888-${String(optTopicAttributions.length).padStart(12, '0')}`;
        },
      ),
    } as unknown as QuestionsRepository;

    const duplicates = {
      findByHashes: jest.fn().mockResolvedValue(new Map()),
      equivalent: jest.fn().mockResolvedValue({ reviewedHashes: [] }),
    } as unknown as Duplicates;

    const models = {
      embed: jest.fn(async (_t: 'embedding', text: string) => {
        await new Promise((r) => setTimeout(r, EMBED_LATENCY_MS));
        optEmbedCalls += 1;
        optInTok += estimateTextTokens(text);
        return {
          vector: Array(512).fill(0.05),
          provider: 'bedrock',
          model: 'amazon.titan-embed-text-v2:0',
          spaceId: 'titan-v2-normalized-512',
          dimensions: 512,
        };
      }),
      embedBatch: jest.fn(async (_t: 'embedding', texts: string[]) => {
        await new Promise((r) => setTimeout(r, EMBED_LATENCY_MS));
        optEmbedCalls += 1;
        optInTok += texts.reduce((s, t) => s + estimateTextTokens(t), 0);
        return texts.map((_, idx) => ({
          vector: [idx + 1, 0.2, ...Array(510).fill(0)],
          provider: 'bedrock',
          model: 'amazon.titan-embed-text-v2:0',
          spaceId: 'titan-v2-normalized-512',
          dimensions: 512,
        }));
      }),
      structured: jest.fn(
        async (task: string, prompt: { instruction: string; data: string }) => {
          optLlmCalls += 1;
          optInTok += estimateTextTokens(prompt.data);
          if (task === 'questionGeneration') {
            await new Promise((r) => setTimeout(r, GEN_LATENCY_MS));
            const payload = JSON.parse(prompt.data) as {
              sources: Array<{ id: string; page: number; text: string }>;
            };
            for (const s of payload.sources) optPages.add(s.page);
            const countMatch = /up to (\d+)/.exec(prompt.instruction);
            const requested = Number(countMatch?.[1] ?? 4);
            const seq = optGenSeq++;
            optOutTok += requested * 70;
            return {
              model: 'mantle/google.gemma-4-e2b',
              inputTokens: estimateTextTokens(prompt.data),
              outputTokens: requested * 70,
              value: {
                questions: Array.from({ length: requested }, (_, j) => ({
                  question:
                    seq === 0 && j === requested - 1
                      ? 'What is the core law of ray optics discussed here?'
                      : seq === 1 && j === 0
                        ? 'What is the core law of ray optics discussed here?'
                        : `In ${['ray optics', 'thermodynamics', 'current electricity'][(seq * 5 + j) % 3]}, how does principle ${seq * 10 + j + 1} on page ${payload.sources[j % payload.sources.length].page} relate to ${['refraction', 'entropy', 'resistance', 'momentum', 'interference', 'diffraction', 'capacitance', 'enthalpy', 'kinetic', 'potential', 'power', 'velocity', 'flux', 'voltage', 'impulse'][(seq * 5 + j) % 15]}?`,
                  options: [
                    `Correct ${seq}-${j}`,
                    'Distractor 1',
                    'Distractor 2',
                    'Distractor 3',
                  ],
                  correctIndex: 0,
                  explanation: 'Derived from source passage.',
                  sources: [payload.sources[0].id],
                  topicIds: [
                    (seq * 5 + j) % 3 === 0
                      ? 'T1'
                      : (seq * 5 + j) % 3 === 1
                        ? 'T2'
                        : 'T3',
                  ],
                })),
              },
            };
          }
          await new Promise((r) => setTimeout(r, VAL_LATENCY_MS));
          const valPayload = JSON.parse(prompt.data) as {
            items: Array<{ index: number }>;
          };
          optOutTok += valPayload.items.length * 10;
          return {
            model: 'mantle/google.gemma-4-e2b',
            inputTokens: estimateTextTokens(prompt.data),
            outputTokens: valPayload.items.length * 10,
            value: {
              results: valPayload.items.map((it) => ({
                index: it.index,
                supported: true,
              })),
            },
          };
        },
      ),
    } as unknown as Models;

    const service = new QuestionsService(
      duplicates,
      repo,
      models,
      {} as Storage,
    );
    const optStart = performance.now();
    const optRes = await service.generate(makeJob(wholeDocGen), 'lease-bench');
    const optMs = Math.round(performance.now() - optStart);
    const optCostUsd =
      ((optInTok - optEmbedCalls * 25) * GEMMA_IN +
        optOutTok * GEMMA_OUT +
        optEmbedCalls * 25 * TITAN_IN) /
      1_000_000;

    const summary = {
      baseline: {
        latencyMs: baselineMs,
        llmCalls: baselineLlmCalls,
        embedCalls: baselineEmbedCalls,
        inputTokens: baselineInTok,
        outputTokens: baselineOutTok,
        costPerAcceptedUsd: Number((baselineCostUsd / 12).toFixed(7)),
        duplicatesRejected: baselineDuplicates,
        maxPageCovered: Math.max(...baselinePages),
        topicsPerQuestion: 3, // Blindly stamped all 3!
      },
      optimised: {
        latencyMs: optMs,
        llmCalls: optLlmCalls,
        embedCalls: optEmbedCalls,
        inputTokens: optInTok,
        outputTokens: optOutTok,
        costPerAcceptedUsd: Number((optCostUsd / 12).toFixed(7)),
        duplicatesRejected: (optRes.rejections as { duplicateQuestion: number })
          .duplicateQuestion,
        maxPageCovered: Math.max(...optPages),
        avgTopicsPerQuestion: Number(
          (
            optTopicAttributions.reduce((s, t) => s + t.length, 0) /
            optTopicAttributions.length
          ).toFixed(2),
        ),
      },
    };
    console.info(
      '[RAG Benchmark Before vs After]\n' + JSON.stringify(summary, null, 2),
    );

    expect(optRes.questionIds).toHaveLength(12);
    expect(optLlmCalls).toBeLessThan(baselineLlmCalls);
    expect(optInTok).toBeLessThan(baselineInTok);
    expect(optMs).toBeLessThanOrEqual(baselineMs);
    expect(Math.max(...optPages)).toBeGreaterThan(Math.max(...baselinePages));
    expect(summary.optimised.avgTopicsPerQuestion).toBe(1);
    expect(summary.optimised.costPerAcceptedUsd).toBeLessThan(
      summary.baseline.costPerAcceptedUsd,
    );
  });
});
