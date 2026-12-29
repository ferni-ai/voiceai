/**
 * JUDGED_ORDINARY_FOLLOW_UPS (#6519). The after-call judge's commitments are all stored
 * sensitive (#2128), so none reached the follow-up record. Seth (2026-12-29) chose to let
 * ordinary ones show in the app and get a text, while money, passwords and accounts never do.
 * A row joins only when the judge said "not sensitive" and a fixed rule agrees, checked when
 * written and again when imported. Fictional people and numbers.
 */
import type { Firestore } from '@google-cloud/firestore';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  commitments: [] as Array<{ id: string; data: Record<string, unknown> }>,
}));
vi.mock('../../superhuman/commitment-follow-up.js', async (orig) => ({
  ...(await orig<typeof import('../../superhuman/commitment-follow-up.js')>()),
  firestoreCommitmentStore: {
    active: async () => h.commitments,
    markFollowedUp: async () => undefined,
  },
}));
vi.mock('../../../memory/storage/call-summaries.js', () => ({
  readCallSummaries: async () => ({ docs: [] }),
}));
vi.mock('../../../memory/recall/forget.js', () => ({ forgottenTopicsOrNull: async () => [] }));

const { createFollowUpSources } = await import('../follow-through-sources.js');
const { plainlyOrdinary } = await import('../../superhuman/ordinary-commitment.js');
const { judgedCommitmentDocs, screenJudged } =
  await import('../../superhuman/judged-commitments.js');

const NOW = new Date('2026-10-12T22:00:00.000Z');
const DAY = 86_400_000;
const noReminders = {
  collection: () => ({
    doc: () => ({
      collection: () => ({
        where: () => ({ limit: () => ({ get: async () => ({ docs: [] }) }) }),
      }),
    }),
  }),
} as unknown as Firestore;
const row = (id: string, statement: string, over: Record<string, unknown> = {}) => ({
  id,
  data: { status: 'active', statement, createdAt: NOW.getTime() - DAY, followUpAfter: NOW.getTime() + DAY, ...over }, // prettier-ignore
});
const judged = { source: 'after-call-llm', sensitive: true };

describe('the fixed rule', () => {
  it.each([
    'book the dentist on Friday',
    'call Mindy tomorrow at 5pm',
    'go for a run on March 3',
    'read one chapter tonight',
  ])('lets an ordinary promise through when the judge said plain: %s', (text) => {
    expect(plainlyOrdinary(true, [text])).toBe(true);
  });

  it.each([
    'pay back Kyle for the tickets',
    'send Kyle $200',
    'give Kyle five hundred',
    'give Kyle 300 tomorrow',
    'reset my bank password',
    'transfer it to savings',
    'Venmo Jo for dinner',
    'cancel my credit card',
    'send the code 4417 to Jo',
  ])('keeps money, accounts and credentials out: %s', (text) => {
    expect(plainlyOrdinary(true, [text])).toBe(false);
  });

  it('never passes what the judge called sensitive, however plain it reads', () => {
    expect(plainlyOrdinary(false, ['book the dentist on Friday'])).toBe(false);
  });

  it('checks every field: a plain statement with a money quote is out', () => {
    expect(plainlyOrdinary(true, ['sort it out with Kyle', 'I owe Kyle for the tickets'])).toBe(
      false
    );
  });
});

describe('the writer', () => {
  const ctx = { userId: 'u1', sessionId: 's1', now: NOW.getTime(), timezone: 'UTC' };
  const item = (statement: string, sensitive?: boolean) => ({
    statement,
    quote: statement,
    isCommitment: true,
    confidence: 0.9,
    ...(sensitive !== undefined && { sensitive }),
  });
  const turnsFor = (s: string) => [`I'll ${s}`];

  it("stamps ordinary only on the judge's explicit not-sensitive, and stays sensitive", () => {
    const s = 'book the dentist on Friday';
    const [plain] = judgedCommitmentDocs(screenJudged([item(s, false)], turnsFor(s)), ctx);
    expect(plain).toMatchObject({ sensitive: true, ordinary: true });
    const [unsaid] = judgedCommitmentDocs(screenJudged([item(s)], turnsFor(s)), ctx);
    expect(unsaid.ordinary).toBeUndefined();
    const [flagged] = judgedCommitmentDocs(screenJudged([item(s, true)], turnsFor(s)), ctx);
    expect(flagged.ordinary).toBeUndefined();
  });

  it('never stamps a money promise, even when the judge called it plain', () => {
    const s = 'pay back Kyle for the tickets';
    const [doc] = judgedCommitmentDocs(screenJudged([item(s, false)], turnsFor(s)), ctx);
    expect(doc.sensitive).toBe(true);
    expect(doc.ordinary).toBeUndefined();
  });

  it.each([
    'text Sam the gate code 4821 on Friday',
    'send Sam 55501429 on Friday',
    'give Sam the alarm number tonight',
    'send Mike the code',
    'leave the spare key with Ana',
    'tell Ana the password for the wifi',
  ])('never stamps a code, key or bare number, even with the judge saying plain: %s', (s) => {
    const [doc] = judgedCommitmentDocs([{ ...item(s), judgedPlain: true }], ctx);
    expect(doc?.ordinary).toBeUndefined();
  });

  it('never stamps one whose saved reason names money', () => {
    const s = 'book the dentist on Friday';
    const plain = { ...item(s), judgedPlain: true };
    const [ordinary] = judgedCommitmentDocs([plain], ctx);
    expect(ordinary.ordinary).toBe(true);
    const [withRent] = judgedCommitmentDocs([{ ...plain, why: 'before the rent is due' }], ctx);
    expect(withRent.why).toBe('before the rent is due');
    expect(withRent.ordinary).toBeUndefined();
  });
});

describe('importing a judged commitment', () => {
  beforeEach(() => {
    process.env.COMMITMENT_SINGLE_WRITER = 'on';
    h.commitments = [
      row('plain', 'book the dentist on Friday', { ...judged, ordinary: true }),
      row('money', 'pay back Kyle for the tickets', { ...judged, ordinary: true }),
      row('unstamped', 'call the plumber tomorrow', judged),
      row('other-source', 'water the plants', { sensitive: true, ordinary: true }),
      row('not-sensitive', 'call the plumber tomorrow', { source: 'after-call-llm' }),
    ];
  });
  afterEach(() => {
    delete process.env.COMMITMENT_SINGLE_WRITER;
    delete process.env.JUDGED_ORDINARY_FOLLOW_UPS;
  });

  const refs = async () =>
    (await createFollowUpSources(noReminders).itemsFor('u1', NOW)).map((i) => i.source.ref);

  it('off: no sensitive row joins the record, stamped or not', async () => {
    expect(await refs()).toEqual(['not-sensitive']);
  });

  it('on: only the plainly ordinary judged row joins, checked again on import', async () => {
    process.env.JUDGED_ORDINARY_FOLLOW_UPS = 'on';
    expect(await refs()).toEqual(['plain', 'not-sensitive']);
  });
});
