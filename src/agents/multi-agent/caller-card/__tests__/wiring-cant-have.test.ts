/**
 * Where the caller card reads what someone can't have (CALLER_CARD_CANT_HAVE): their stored facts
 * by key at any age, plus the newest facts by wording. Only Firestore is faked; people are made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  byKey: [] as Array<Record<string, unknown>>,
  keysAsked: [] as unknown[],
}));
vi.mock('../../../../utils/firestore-utils.js', async (original) => ({
  ...(await original<typeof import('../../../../utils/firestore-utils.js')>()),
  getFirestoreDb: () => ({
    collection: () => ({
      where: (_field: string, _op: string, keys: string[]) => {
        db.keysAsked.push(keys);
        const hits = db.byKey.filter((f) => keys.includes(String(f.key)));
        return {
          limit: () => ({ get: async () => ({ docs: hits.map((f) => ({ data: () => f })) }) }),
        };
      },
    }),
  }),
}));

import { firestoreRecallStore } from '../../recall-firestore-store.js';
import { callerCardPorts } from '../wiring.js';

const U = 'member-caller-card-limits';
const fact = (key: string, value: string, over: Record<string, unknown> = {}) => ({
  entityName: 'User',
  key,
  value,
  extractedAt: '2026-11-01T12:00:00.000Z',
  ...over,
});
const newest = (facts: Array<Record<string, unknown>>) =>
  vi.spyOn(firestoreRecallStore, 'facts').mockResolvedValue(facts as never);
const cantHave = async () => callerCardPorts({ userId: U, userProfile: null }).cantHave(U);

describe("caller card: what they can't have", () => {
  beforeEach(() => {
    vi.stubEnv('CALLER_CARD_CANT_HAVE', 'on');
    db.byKey = [];
    db.keysAsked = [];
    newest([]);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('off: nothing is read', async () => {
    vi.stubEnv('CALLER_CARD_CANT_HAVE', 'off');
    db.byKey = [fact('allergy', 'allergic to cashews')];
    const read = newest([fact('health', 'allergic to cashews')]);
    expect(await cantHave()).toEqual([]);
    expect(db.keysAsked).toEqual([]);
    expect(read).not.toHaveBeenCalled();
  });

  it('finds an old allergy by its key and a new one by its wording, once each', async () => {
    const old = { extractedAt: '2024-01-05T12:00:00.000Z' };
    db.byKey = [fact('allergy', 'shellfish allergy', old), fact('allergy', 'allergic to cashews')];
    newest([
      fact('note', "can't eat gluten"),
      fact('allergy', 'allergic to cashews'),
      fact('plans', 'making soup tonight'),
    ]);
    expect(await cantHave()).toEqual([
      'allergic to cashews',
      "can't eat gluten",
      'shellfish allergy',
    ]);
    expect((db.keysAsked[0] as string[]).length).toBeLessThanOrEqual(30); // Firestore's limit
  });

  it.each([
    ['replaced', { supersededAt: '2026-11-02T12:00:00.000Z' }],
    ['forgotten', { forgottenAt: '2026-11-02T12:00:00.000Z' }],
    ['corrected', { correctedAt: '2026-11-02T12:00:00.000Z' }],
    ['past', { validityState: 'past' }],
    ["Ferni's own", { entityName: 'Ferni' }],
  ])('a %s fact is not one of them', async (_why, over) => {
    db.byKey = [fact('diet', 'vegan', over)];
    newest([fact('health', 'allergic to cashews', over), fact('health', 'allergic to kiwi')]);
    expect(await cantHave()).toEqual(['allergic to kiwi']);
  });

  it('keeps the six newest', async () => {
    newest(
      ['kiwi', 'mango', 'soy', 'sesame', 'oats', 'celery', 'mustard'].map((food, i) =>
        fact('health', `allergic to ${food}`, { extractedAt: `2026-11-0${i + 1}T12:00:00.000Z` })
      )
    );
    const lines = await cantHave();
    expect(lines).toHaveLength(6);
    expect(lines[0]).toBe('allergic to mustard');
    expect(lines).not.toContain('allergic to kiwi');
  });

  it('a failed read gives none and does not throw', async () => {
    vi.spyOn(firestoreRecallStore, 'facts').mockRejectedValue(new Error('down'));
    expect(await cantHave()).toEqual([]);
  });
});
