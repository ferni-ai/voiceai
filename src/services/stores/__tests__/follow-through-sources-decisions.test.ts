import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeFirestore } from './fake-firestore.js';

// Decisions due for review join the follow-up record (FOLLOW_THROUGH_DECISIONS, issue #6373,
// frontier move 36). The real sources, store, importer, opener pick and text job filter run on
// the fake; only the reads the sources make through their own modules (commitments, call
// summaries, the forget list) are replaced.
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
const { decisionFollowUpText } = await import('../decision-follow-ups.js');
const { importFollowUps } = await import('../../follow-through/index.js');
const { pickOpenerFollowUp } = await import('../../follow-through/opener-pick.js');
const { importFollowUpsAfterCall } = await import('../../../agents/follow-through-import.js');

const NOW = new Date('2026-12-28T15:00:00.000Z');
const UID = 'owner-1';
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW.getTime() + days * DAY).toISOString();

function withDecisions(entries: Record<string, Record<string, unknown>>) {
  const fake = fakeFirestore();
  fake.docs.set(`bogle_users/${UID}`, {});
  for (const [id, e] of Object.entries(entries)) {
    fake.docs.set(`bogle_users/${UID}/decision_journal/${id}`, e);
  }
  return fake;
}

const DECISIONS = {
  due: { decision: 'Take the job in Denver', status: 'active', reviewAt: at(-1) },
  future: { decision: 'Sell the old car', status: 'active', reviewAt: at(10) },
  reviewed: { decision: 'Quit the choir', status: 'reviewed', reviewAt: at(-40) },
  noDate: { decision: 'Start running', status: 'active', reviewAt: 'someday' },
  blank: { decision: '   ', status: 'active', reviewAt: at(-2) },
};

beforeEach(() => {
  h.forgotten = [];
});

describe('decisions due for review as follow-up sources', () => {
  it('imports only active decisions whose review date has passed, undated, as a thread', async () => {
    const { db } = withDecisions(DECISIONS);
    const items = await createFollowUpSources(db, { withDecisions: true }).itemsFor(UID, NOW);
    expect(items.filter((i) => i.source.store === 'decisions')).toEqual([
      {
        kind: 'thread',
        text: decisionFollowUpText('Take the job in Denver'),
        dueAt: null,
        repeat: null,
        source: { store: 'decisions', ref: 'due' },
      },
    ]);
  });

  it('flag off imports no decisions, as on main', async () => {
    const { db } = withDecisions(DECISIONS);
    const off = await createFollowUpSources(db).itemsFor(UID, NOW);
    const tasksOnly = await createFollowUpSources(db, { withTasks: true }).itemsFor(UID, NOW);
    expect(off.some((i) => i.source.store === 'decisions')).toBe(false);
    expect(tasksOnly.some((i) => i.source.store === 'decisions')).toBe(false);
  });

  it('leaves out a forgotten topic, every decision when that list is unreadable, and secrets', async () => {
    const { db } = withDecisions({
      ...DECISIONS,
      card: { decision: 'Put 4111 1111 1111 1111 on the loan', status: 'active', reviewAt: at(-1) },
    });
    h.forgotten = ['denver'];
    const kept = await createFollowUpSources(db, { withDecisions: true }).itemsFor(UID, NOW);
    expect(kept.some((i) => i.source.store === 'decisions')).toBe(false);
    h.forgotten = null;
    const unreadable = await createFollowUpSources(db, { withDecisions: true }).itemsFor(UID, NOW);
    expect(unreadable.some((i) => i.source.store === 'decisions')).toBe(false);
  });

  it('is asked by the next opener, once, and a released one is never reopened', async () => {
    const { db, docs } = withDecisions(DECISIONS);
    const store = createFollowUpStore(db);
    const sources = createFollowUpSources(db, { withDecisions: true });
    const first = await importFollowUps(UID, 'America/New_York', sources, store, NOW);
    expect(first.opened).toBe(1);

    const nextCall = new Date(NOW.getTime() + 3 * DAY);
    const picked = pickOpenerFollowUp(await store.live(UID), nextCall);
    expect(picked?.source).toEqual({ store: 'decisions', ref: 'due' });

    const path = [...docs.keys()].find((k) => k.includes('/follow_through/'));
    expect(path).toBeDefined();
    docs.set(path as string, { ...docs.get(path as string), status: 'released' });
    const again = await importFollowUps(UID, 'America/New_York', sources, store, nextCall);
    expect(again.opened).toBe(0);
  });
});

describe('the after-call import passes FOLLOW_THROUGH_DECISIONS to the sources', () => {
  const cohorts = { cohortsFor: async () => [], overridesFor: async () => ({}) };
  const call = { userId: UID, sessionId: 's1', timezone: 'America/New_York' };

  it.each([
    ['on', true],
    ['off', false],
    [undefined, false],
  ])('FOLLOW_THROUGH_DECISIONS=%s asks for decisions: %s', async (flag, expected) => {
    const asked: boolean[] = [];
    const env = {
      FOLLOW_THROUGH_IMPORT: 'on',
      ...(flag ? { FOLLOW_THROUGH_DECISIONS: flag } : {}),
    };
    const r = await importFollowUpsAfterCall(call, {
      env,
      cohorts,
      verifiedOwner: () => true,
      now: () => NOW,
      stores: (with_) => {
        asked.push(with_.withDecisions);
        const { db } = withDecisions(DECISIONS);
        return { store: createFollowUpStore(db), sources: createFollowUpSources(db, with_) };
      },
    });
    expect(asked).toEqual([expected]);
    expect(r).toMatchObject({ imported: true, result: { opened: expected ? 1 : 0 } });
  });
});
