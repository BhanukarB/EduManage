import { ChatService } from '../src/modules/rag/chat.service';
import type { RagRepository } from '../src/modules/rag/rag.repository';
import type { QuestionsRepository } from '../src/modules/questions/questions.repository';
import type { Models } from '../src/modules/providers/models';
import type { Storage } from '../src/modules/documents/storage';
import type { Actor } from '../src/modules/common/context';

describe('ChatService (Student RAG)', () => {
  const student: Actor = {
    userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    organisationId: '11111111-1111-4111-8111-111111111111',
    branchId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    role: 'student',
    permissions: ['ai_read', 'ai_chat'],
  };
  const docId = '22222222-2222-4222-8222-222222222222';
  const chunkId = '44444444-4444-4444-8444-444444444444';
  const qId = '55555555-5555-4555-8555-555555555555';

  it('reuses exact verified question-document answer without calling LLM', async () => {
    const repo = {
      materials: jest
        .fn()
        .mockResolvedValue({ topicNames: [], documentTopicIds: [] }),
    } as unknown as QuestionsRepository;
    const ragRepo = {
      findExactReusedAnswer: jest.fn().mockResolvedValueOnce({
        answer: 'Photosynthesis converts light energy into chemical energy.',
        chunks: [
          { id: chunkId, document_id: docId, page_number: 3, metadata: {} },
        ],
      }),
    } as unknown as RagRepository;

    const models = {
      embed: jest.fn(),
      structured: jest.fn(),
    } as unknown as Models;
    const service = new ChatService(repo, ragRepo, models, {} as Storage);

    const res = await service.answer(student, {
      documentIds: [docId],
      question: 'What is photosynthesis?',
    });

    expect(res).toEqual({
      answer: 'Photosynthesis converts light energy into chemical energy.',
      citations: [{ documentId: docId, page: 3, chunkId }],
      reused: true,
      grounded: true,
    });
    expect(models.embed).not.toHaveBeenCalled();
    expect(models.structured).not.toHaveBeenCalled();
  });

  it('retrieves and validates semantically equivalent verified answer before falling back to document RAG', async () => {
    const repo = {
      materials: jest
        .fn()
        .mockResolvedValue({ topicNames: [], documentTopicIds: [] }),
      chunks: jest.fn(),
    } as unknown as QuestionsRepository;

    const ragRepo = {
      findExactReusedAnswer: jest.fn().mockResolvedValueOnce(undefined),
      findSemanticAnswerCandidates: jest.fn().mockResolvedValueOnce([
        {
          id: qId,
          question: 'What is the boiling point of water?',
          answer: 'Water boils at 100°C at standard pressure.',
          sources: [{ chunkId }],
          document_id: docId,
        },
      ]),
      findChunksByIds: jest
        .fn()
        .mockResolvedValueOnce([
          { id: chunkId, document_id: docId, page_number: 2, metadata: {} },
        ]),
    } as unknown as RagRepository;

    const models = {
      embed: jest.fn().mockResolvedValue({
        vector: Array(512).fill(0.01),
        provider: 'bedrock',
        model: 'test',
        spaceId: 'test-512',
        dimensions: 512,
      }),
      structured: jest.fn().mockResolvedValueOnce({
        value: { matchedId: qId },
        model: 'google.gemma-4-e2b',
        inputTokens: 15,
        outputTokens: 4,
      }),
    } as unknown as Models;

    const service = new ChatService(repo, ragRepo, models, {} as Storage);
    const res = await service.answer(student, {
      documentIds: [docId],
      question: 'At what temperature does water boil?',
    });

    expect(res).toEqual({
      answer: 'Water boils at 100°C at standard pressure.',
      citations: [{ documentId: docId, page: 2, chunkId }],
      reused: true,
      grounded: true,
    });
    expect(repo.chunks).not.toHaveBeenCalled();
  });

  it('returns insufficient evidence when no chunks match', async () => {
    const repo = {
      materials: jest
        .fn()
        .mockResolvedValue({ topicNames: [], documentTopicIds: [] }),
      chunks: jest.fn().mockResolvedValue([]),
    } as unknown as QuestionsRepository;
    const ragRepo = {
      findExactReusedAnswer: jest.fn().mockResolvedValueOnce(undefined),
      findSemanticAnswerCandidates: jest.fn().mockResolvedValueOnce([]),
    } as unknown as RagRepository;
    const models = {
      embed: jest.fn().mockResolvedValue({
        vector: Array(512).fill(0.01),
        provider: 'bedrock',
        model: 'test',
        spaceId: 'test-512',
        dimensions: 512,
      }),
      structured: jest.fn(),
    } as unknown as Models;

    const service = new ChatService(repo, ragRepo, models, {} as Storage);
    const res = await service.answer(student, {
      documentIds: [docId],
      question: 'Unrelated?',
    });

    expect(res.grounded).toBe(false);
    expect(res.reused).toBe(false);
    expect(models.structured).not.toHaveBeenCalled();
  });
});
