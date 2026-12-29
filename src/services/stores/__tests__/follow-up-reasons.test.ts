import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeFirestore } from './fake-firestore.js';

// FOLLOW_THROUGH_REASONS (issue #6479, frontier move 35): the caller's own reason for a plan, from
// the after-call judge, given back on the call check-in, and a decision's rationale kept on its
// follow-up as `why`. The real judge parser and screens, check-in, forget filters, sources, store,
// importer and forget release run; only the reads the sources make through their own modules
// (commitments, call summaries, the forget list) are fakes.
const h = vi.hoisted(() => ({ forgotten: [] as string[] | null }));
vi.mock('../../superhuman/commitment-follow-up.js', async (orig) => ({
  ...(await orig<typeof import('../../superhuman/commitment-follow-up.js')>()),
  firestoreCommitmentStore: { active: async () => [], markFollowedUp: async () => undefined },
}));
vi.mock('../../../memory/storage/call-summaries.js', () => ({
  readCallSummaries: async () => ({ docs: [] }),
}));
vi.mock('../../../memory/recall/forget.js', () => ({
  forgottenTopicsOrNull: async () => h.forgotten,
}));

const { createFollowUpSources } = await import('../follow-through-sources.js');
const { createFollowUpStore } = await import('../follow-through-store.js');
const { importFollowUps, releaseForgotten } = await import('../../follow-through/index.js');
const { importFollowUpsAfterCall } = await import('../../../agents/follow-through-import.js');
const { judgedCommitmentDocs } = await import('../../superhuman/judged-commitments.js');
const { screenJudged } = await import('../../superhuman/commitment-guard.js');
const { formatCheckIn, toOpenCommitment } =
  await import('../../superhuman/commitment-follow-up.js');
const { commitmentsShown } = await import('../../superhuman/commitment-forget.js');
const { shownRows } = await import('../../superhuman/commitment-single-writer.js');
const { buildCommitmentJudgePrompt, judgeCallCommitments, parseJudgedCommitments } =
  await import('../../../intelligence/world-model/extraction/commitment-judge.js');

const NOW = new Date('2026-12-28T15:00:00.000Z');
const UID = 'owner-1';
const ZONE = 'America/New_York';
const WHY = 'so I can keep up with my grandkids';
const SAID = `I'll walk every morning, ${WHY}.`;
const moment = { weekday: 'Monday', date: '2026-12-28', timezone: ZONE };

const plan = (over: Record<string, unknown> = {}) => ({
  statement: 'walk every morning',
  quote: 'walk every morning',
  isCommitment: true,
  sensitive: false,
  confidence: 0.95,
  ...over,
});
const reply = (over: Record<string, unknown> = {}) => JSON.stringify({ commitments: [plan(over)] });

/** A judged commitment row as judgedCommitmentDocs writes it, read back as the store holds it. */
function judgedRow(id: string, over: Record<string, unknown> = {}) {
  const [doc] = judgedCommitmentDocs([{ ...plan(), ...over } as never], {
    userId: UID,
    sessionId: 's1',
    now: NOW.getTime(),
    timezone: ZONE,
  });
  return { id, data: { ...doc, createdAt: NOW.getTime() } };
}

function db(decisions: Record<string, Record<string, unknown>> = {}) {
  const fake = fakeFirestore();
  fake.docs.set(`bogle_users/${UID}`, {});
  for (const [id, e] of Object.entries(decisions))
    fake.docs.set(`bogle_users/${UID}/decision_journal/${id}`, e);
  return fake;
}
const due = { status: 'active', reviewAt: '2026-12-27T15:00:00.000Z' };

beforeEach(() => {
  h.forgotten = [];
});
afterEach(() => vi.unstubAllEnvs());

describe('the judge asks for their reason only with the flag', () => {
  it('the prompt has the why field on, and is as on main off', () => {
    const on = buildCommitmentJudgePrompt('CALLER: hi', moment, { reasons: true });
    const off = buildCommitmentJudgePrompt('CALLER: hi', moment);
    expect(on).toContain('- why: only when the caller said why this plan matters to them');
    expect(off).not.toContain('- why:');
    expect(on.replace(/\n- why:[^\n]*/, '')).toBe(off);
  });

  it('keeps why from the reply only with reasons on, and never an overlong one', () => {
    expect(parseJudgedCommitments(reply({ why: WHY }), '2026-12-28', { reasons: true })?.[0]?.why).toBe(WHY); // prettier-ignore
    expect(parseJudgedCommitments(reply({ why: WHY }), '2026-12-28')?.[0]).not.toHaveProperty(
      'why'
    );
    const long = parseJudgedCommitments(reply({ why: 'x '.repeat(80) }), '2026-12-28', { reasons: true }); // prettier-ignore
    expect(long?.[0]).not.toHaveProperty('why');
  });

  it('after a call: on, their reason is stored on the row; off, no row has one', async () => {
    const turns = [{ role: 'user', content: SAID }];
    const call = { userId: UID, sessionId: 's1', startedAt: NOW, timezone: ZONE };
    const ctx = { userId: UID, sessionId: 's1', now: NOW.getTime(), timezone: ZONE };
    vi.stubEnv('FOLLOW_THROUGH_REASONS', 'on');
    const on = judgedCommitmentDocs(await judgeCallCommitments(turns, call, async () => reply({ why: WHY })), ctx); // prettier-ignore
    expect(on[0]).toMatchObject({ statement: 'walk every morning', why: WHY });
    vi.stubEnv('FOLLOW_THROUGH_REASONS', 'off');
    const off = judgedCommitmentDocs(await judgeCallCommitments(turns, call, async () => reply({ why: WHY })), ctx); // prettier-ignore
    expect(off[0]?.statement).toBe('walk every morning');
    expect(off[0]).not.toHaveProperty('why');
  });
});

describe('the screens drop a reason that is not theirs, never the plan', () => {
  const screened = (why: string, turns = [SAID]) => screenJudged([plan({ why })], turns)[0];

  it('keeps a reason copied from their turn', () => {
    expect(screened(WHY)).toMatchObject({ statement: 'walk every morning', why: WHY });
  });

  it('drops a reason they never said or that holds a secret, and keeps the plan', () => {
    const made = screened('because the doctor told them to');
    expect(made).toMatchObject({ statement: 'walk every morning' });
    expect(made).not.toHaveProperty('why');
    const pin = screened('my pin is 4512', [SAID, 'Oh and my pin is 4512 if you need it.']);
    expect(pin).toMatchObject({ statement: 'walk every morning' });
    expect(pin).not.toHaveProperty('why');
  });
});

describe('the call check-in gives a judged commitment its reason back', () => {
  const row = (over: Record<string, unknown> = {}) => judgedRow('c1', { why: WHY, ...over }).data;

  it('on: the check-in line carries their reason; off: the line is as on main', () => {
    const c = toOpenCommitment('c1', row(), { withContext: true, judgedOnly: true });
    expect(c?.why).toBe(WHY);
    const later = NOW.getTime() + 86_400_000;
    vi.stubEnv('FOLLOW_THROUGH_REASONS', 'on');
    expect(formatCheckIn([c!], later)).toContain(
      `"walk every morning" (they said this yesterday) (their own reason for it, in their words: "${WHY}".`
    );
    vi.stubEnv('FOLLOW_THROUGH_REASONS', 'off');
    const off = formatCheckIn([c!], later) ?? '';
    expect(off).toContain('"walk every morning" (they said this yesterday)');
    expect(off).not.toContain('grandkids');
  });

  it('a commitment whose reason they asked Ferni to forget is not shown at all', async () => {
    const shown = await commitmentsShown(UID, async () => ['grandkids']);
    expect(shown(row())).toBe(false);
    expect(shown(row({ why: undefined }))).toBe(true);
    const judged = await shownRows(UID, true, async () => ['grandkids']);
    expect(judged(row())).toBe(false);
  });
});

describe('decisions pass their rationale on only with withReasons', () => {
  const decision = { ...due, decision: 'Take the job in Denver', rationale: 'closer to my sister' };

  it('on: the rationale becomes the follow-up’s why', async () => {
    const { db: d } = db({ d1: decision });
    const items = await createFollowUpSources(d, { withDecisions: true, withReasons: true }).itemsFor(UID, NOW); // prettier-ignore
    expect(items).toHaveLength(1);
    expect(items[0]?.why).toBe('closer to my sister');
  });

  it('off: the same decision gives a follow-up with no why, as on main', async () => {
    const { db: d } = db({ d1: decision });
    const items = await createFollowUpSources(d, { withDecisions: true }).itemsFor(UID, NOW);
    expect(items).toHaveLength(1);
    expect(items[0]).not.toHaveProperty('why');
  });

  it('drops a forgotten, secret or overlong rationale and keeps the follow-up', async () => {
    h.forgotten = ['sister'];
    const { db: d } = db({
      d1: decision,
      d2: { ...due, decision: 'Pay off the loan', rationale: 'card 4111 1111 1111 1111 is maxed' },
      d3: { ...due, decision: 'Sell the old car', rationale: 'because '.repeat(30) },
    });
    const items = await createFollowUpSources(d, { withDecisions: true, withReasons: true }).itemsFor(UID, NOW); // prettier-ignore
    expect(items.map((i) => i.source.ref).sort()).toEqual(['d1', 'd2', 'd3']);
    for (const i of items) expect(i).not.toHaveProperty('why');
  });

  it('round-trips through the store, and a forgotten reason is stripped while it stays open', async () => {
    const { db: d } = db({ d1: decision });
    const store = createFollowUpStore(d);
    const sources = createFollowUpSources(d, { withDecisions: true, withReasons: true });
    await importFollowUps(UID, ZONE, sources, store, NOW);
    const [f] = await store.live(UID);
    expect(f).toMatchObject({ why: 'closer to my sister', status: 'open' });

    const closed = await releaseForgotten(store, UID, (t) => /sister/i.test(t), NOW);
    expect(closed).toBe(0);
    const [after] = await store.live(UID);
    expect(after).toMatchObject({ text: f?.text, status: 'open' });
    expect(after).not.toHaveProperty('why');
  });
});

describe('the after-call import passes FOLLOW_THROUGH_REASONS to the sources', () => {
  const cohorts = { cohortsFor: async () => [], overridesFor: async () => ({}) };
  const call = { userId: UID, sessionId: 's1', timezone: ZONE };

  it.each([
    ['on', true],
    ['off', false],
    [undefined, false],
  ])('FOLLOW_THROUGH_REASONS=%s asks for reasons: %s', async (flag, expected) => {
    const asked: boolean[] = [];
    const env = { FOLLOW_THROUGH_IMPORT: 'on', ...(flag ? { FOLLOW_THROUGH_REASONS: flag } : {}) };
    await importFollowUpsAfterCall(call, {
      env,
      cohorts,
      verifiedOwner: () => true,
      now: () => NOW,
      stores: (with_) => {
        asked.push(with_.withReasons);
        const { db: d } = db();
        return { store: createFollowUpStore(d), sources: createFollowUpSources(d, with_) };
      },
    });
    expect(asked).toEqual([expected]);
  });
});
