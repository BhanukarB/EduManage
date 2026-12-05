import { TopicsService } from './topics.service';
import type { Database } from '../common/database';
import type { Models } from '../providers/models';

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
    const db = {
      tenant: jest.fn().mockResolvedValueOnce([exactTopic]),
    } as unknown as Database;
    const models = { embed: jest.fn() } as unknown as Models;

    const service = new TopicsService(db, models);
    const results = await service.search(orgId, 'Light Reaction', 5);

    expect(results).toEqual([exactTopic]);
    expect(models.embed).not.toHaveBeenCalled();
  });

  it('validates semantic equivalence before reusing a vector-similar topic and creates missing subtopics', async () => {
    const bioId = '10000000-0000-4000-8000-000000000001';
    const cellId = '10000000-0000-4000-8000-000000000002';

    const db = {
      tenant: jest
        .fn()
        // 1. exact match for "Biology" -> found
        .mockResolvedValueOnce({ id: bioId })
        // 2. exact match for "Cellular Biology" -> none
        .mockResolvedValueOnce(undefined)
        // 3. vector similar match -> "Cell Biology"
        .mockResolvedValueOnce({ id: cellId, name: 'Cell Biology' })
        // 4. exact match for "Mitosis" -> none
        .mockResolvedValueOnce(undefined)
        // 5. vector similar match -> none
        .mockResolvedValueOnce(undefined),
      write: jest.fn(async (cb) => {
        const mitosisId = '10000000-0000-4000-8000-000000000003';
        const trx = jest.fn(() => ({
          insert: () => ({
            onConflict: () => ({ ignore: async () => undefined }),
          }),
          where: () => ({
            whereRaw: () => ({ first: async () => ({ id: mitosisId }) }),
          }),
        }));
        return cb(trx);
      }),
    } as unknown as Database;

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
      embed: jest.fn().mockResolvedValue(Array(512).fill(0.01)),
    } as unknown as Models;

    const service = new TopicsService(db, models);
    const ids = await service.identify(orgId, 'Mitosis in eukaryotic cells');

    expect(ids).toEqual([
      bioId,
      cellId,
      '10000000-0000-4000-8000-000000000003',
    ]);
    expect(models.structured).toHaveBeenCalledTimes(2);
    expect(db.write).toHaveBeenCalledTimes(1);
  });
});
