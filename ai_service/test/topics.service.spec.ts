import { TopicsService } from '../src/modules/topics/topics.service';
import { TopicsRepository } from '../src/modules/topics/topics.repository';
import type { Models } from '../src/modules/providers/models';

describe('TopicsService', () => {
  const orgId = '11111111-1111-4111-8111-111111111111';

  it('uses exact/alias search before falling back to semantic vector search', async () => {
    const exactTopic = {
      id: 't1',
      name: 'Photosynthesis',
      parent_id: null,
      aliases: ['Light Reaction'],
      description: null,
    };
    const repo = {
      searchExact: jest.fn().mockResolvedValueOnce([exactTopic]),
      searchSemantic: jest.fn(),
    } as unknown as TopicsRepository;
    const models = { embed: jest.fn() } as unknown as Models;

    const service = new TopicsService(repo, models);
    const results = await service.search(orgId, 'Light Reaction', 5);

    expect(results).toEqual([exactTopic]);
    expect(models.embed).not.toHaveBeenCalled();
    expect(repo.searchSemantic).not.toHaveBeenCalled();
  });

  it('validates semantic equivalence before reusing a vector-similar topic and creates missing subtopics', async () => {
    const bioId = '10000000-0000-4000-8000-000000000001';
    const cellId = '10000000-0000-4000-8000-000000000002';
    const mitosisId = '10000000-0000-4000-8000-000000000003';

    const repo = {
      findExactChild: jest
        .fn()
        .mockResolvedValueOnce({ id: bioId })
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(undefined),
      findSimilarChild: jest
        .fn()
        .mockResolvedValueOnce({ id: cellId, name: 'Cell Biology' })
        .mockResolvedValueOnce(undefined),
      createIfNotExists: jest.fn().mockResolvedValueOnce(mitosisId),
    } as unknown as TopicsRepository;

    const models = {
      structured: jest
        .fn()
        .mockResolvedValueOnce({
          value: { paths: [['Biology', 'Cellular Biology', 'Mitosis']] },
          model: 'gemma',
          inputTokens: 10,
          outputTokens: 5,
        })
        .mockResolvedValueOnce({
          value: { equivalent: true },
          model: 'gemma',
          inputTokens: 5,
          outputTokens: 2,
        }),
      embed: jest.fn().mockResolvedValue({
        vector: Array(512).fill(0.01),
        provider: 'bedrock',
        model: 'test',
        spaceId: 'test-512',
        dimensions: 512,
      }),
    } as unknown as Models;

    const service = new TopicsService(repo, models);
    const ids = await service.identify(orgId, 'Mitosis in eukaryotic cells');

    expect(ids).toEqual([bioId, cellId, mitosisId]);
    expect(models.structured).toHaveBeenCalledTimes(2);
    expect(repo.createIfNotExists).toHaveBeenCalledTimes(1);
  });
});
