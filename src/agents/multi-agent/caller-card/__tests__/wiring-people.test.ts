/**
 * Who the caller card names as close to the caller (CALLER_CARD_PEOPLE): their stored facts by
 * key at any age, plus the newest facts. Only Firestore is faked; people are made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Fact = Record<string, unknown>;
const db = vi.hoisted(() => ({ byKey: [] as Fact[], keysAsked: [] as string[][] }));
vi.mock('../../../../utils/firestore-utils.js', async (original) => ({
  ...(await original<typeof import('../../../../utils/firestore-utils.js')>()),
  getFirestoreDb: () => ({
    collection: () => ({
      where: (_field: string, _op: string, keys: string[]) => {
        db.keysAsked.push(keys);
        const docs = db.byKey.filter((f) => keys.includes(String(f.key)));
        return {
          limit: () => ({ get: async () => ({ docs: docs.map((f) => ({ data: () => f })) }) }),
        };
      },
    }),
  }),
}));

import { firestoreRecallStore } from '../../recall-firestore-store.js';
import { callerCardPorts } from '../wiring.js';

const U = 'member-caller-card-people';
const day = (n: number) => `2026-11-${String(n).padStart(2, '0')}T12:00:00.000Z`;
const fact = (entityName: string, key: string, value: string, n = 1, over: Fact = {}): Fact => ({
  ...{ entityName, key, value, extractedAt: day(n) },
  ...over,
});
const newest = (facts: Fact[]) =>
  vi.spyOn(firestoreRecallStore, 'facts').mockResolvedValue(facts as never);
const ports = () => callerCardPorts({ userId: U, userProfile: null });
/** "Priya (sister)", with a "*" for someone they should be left to raise. */
const people = async () =>
  (await ports().people(U)).map((p) => `${p.name} (${p.relation})${p.sensitive ? '*' : ''}`);

describe('caller card: people close to them', () => {
  beforeEach(() => {
    vi.stubEnv('CALLER_CARD_PEOPLE', 'on');
    vi.stubEnv('PERSON_MODEL_READ', 'off');
    db.byKey = [];
    db.keysAsked = [];
    newest([]);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.each([
    ['CALLER_CARD_PEOPLE off', { CALLER_CARD_PEOPLE: 'off' }],
    [
      "PERSON_MODEL_READ on: the call sheet's people are in the prompt",
      { PERSON_MODEL_READ: 'on' },
    ],
  ])('%s: nothing is read', async (_why, env) => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    const read = newest([fact('Priya', 'relationship', 'sister')]);
    expect(await people()).toEqual([]);
    expect(db.keysAsked).toEqual([]);
    expect(read).not.toHaveBeenCalled();
  });

  it('finds an old relation by its key, and puts who came up last first', async () => {
    db.byKey = [
      fact('Priya', 'relationship', 'sister', 1, { extractedAt: '2024-01-05T12:00:00.000Z' }),
      fact('User', 'best_friend', 'Marcus', 2),
    ];
    newest([
      fact('User', 'plans', "going to Priya's play", 9),
      fact('Nadia', 'relationship', 'aunt', 5),
    ]);
    expect(await people()).toEqual(['Priya (sister)', 'Nadia (aunt)', 'Marcus (best friend)']);
    expect(db.keysAsked[0].length).toBeLessThanOrEqual(30); // Firestore's limit
  });

  it('names the five who came up last', async () => {
    newest(
      ['Ana', 'Ben', 'Cleo', 'Dev', 'Elsa', 'Finn'].map((n, i) =>
        fact(n, 'relationship', 'friend', i + 1)
      )
    );
    expect(await people()).toEqual(
      ['Finn', 'Elsa', 'Dev', 'Cleo', 'Ben'].map((n) => `${n} (friend)`)
    );
  });

  it('marks someone by a hard fact about them, under their name or in one of the caller’s', async () => {
    newest([
      fact('Rose', 'relationship', 'grandma', 3),
      fact('Rose', 'plans', 'surgery in the spring', 3),
      fact('Priya Shah', 'relationship', 'sister', 2),
      fact('User', 'worry', "Priya's divorce", 2),
      fact('Ana', 'relationship', 'friend', 1),
      fact('User', 'note', 'banana bread in the hospital cafe', 1),
    ]);
    expect(await people()).toEqual(['Rose (grandma)*', 'Priya Shah (sister)*', 'Ana (friend)']);
  });

  it('one person under a short and a full name is named once', async () => {
    newest([
      fact('Priya', 'relationship', 'sister', 2),
      fact('Priya Shah', 'relationship', 'sister', 1),
    ]);
    expect(await people()).toEqual(['Priya Shah (sister)']);
  });

  it.each([
    ['whose relation is not clear', [fact('Theo', 'likes', 'chess')]],
    [
      'with two relations on file',
      [fact('Theo', 'relationship', 'boss'), fact('Theo', 'relationship', 'cousin')],
    ],
    ['who is an ex', [fact('Theo', 'relationship', 'ex-husband')]],
    ['who is an ex, spelled with a space', [fact('Theo', 'relationship', 'ex husband')]],
    [
      'who was one once',
      [fact('Theo', 'relationship', 'boss'), fact('User', 'note', 'Theo is my former boss')],
    ],
    ['who is their therapist', [fact('Theo', 'relationship', 'therapist')]],
    ['on the team', [fact('Ferni', 'relationship', 'friend')]],
    ['since corrected', [fact('Theo', 'relationship', 'cousin', 1, { correctedAt: day(2) })]],
    ['since replaced', [fact('Theo', 'relationship', 'cousin', 1, { supersededAt: day(2) })]],
    ['since forgotten', [fact('Theo', 'relationship', 'cousin', 1, { forgottenAt: day(2) })]],
  ])('leaves out someone %s', async (_who, facts) => {
    newest([...facts, fact('Priya', 'relationship', 'sister')]);
    expect(await people()).toEqual(['Priya (sister)']);
  });

  it('a failed read names no one and does not throw', async () => {
    vi.spyOn(firestoreRecallStore, 'facts').mockRejectedValue(new Error('down'));
    expect(await people()).toEqual([]);
  });

  it("reads the newest facts once for this and what they can't have", async () => {
    vi.stubEnv('CALLER_CARD_CANT_HAVE', 'on');
    const read = newest([
      fact('Priya', 'relationship', 'sister'),
      fact('User', 'health', 'allergic to cashews'),
    ]);
    const card = ports();
    const [close, limits] = await Promise.all([card.people(U), card.cantHave(U)]);
    expect([close.length, limits]).toEqual([1, ['allergic to cashews']]);
    expect(read).toHaveBeenCalledTimes(1);
  });
});
