/**
 * FOLLOW_THROUGH_CALL_ONLY_COMMITMENTS (#6519): the after-call judge marks every
 * commitment sensitive (#2128), so the importer dropped all of them and none ever
 * reached the follow-up record. On, a sensitive commitment joins it as call-only:
 * stored with the mark, never texted, and never listed as an upcoming text.
 */
import type { Firestore } from '@google-cloud/firestore';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FollowUp } from '../../follow-through/index.js';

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
const { toFollowUp } = await import('../follow-through-store.js');
const { listUpcomingOutreach } = await import('../../outreach/upcoming-outreach.js');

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

beforeEach(() => {
  process.env.COMMITMENT_SINGLE_WRITER = 'on';
  h.commitments = [
    row('j1', 'I am going to apply for that job by Friday', { source: 'after-call-llm', sensitive: true }), // prettier-ignore
    row('j2', 'I will call the plumber tomorrow', { source: 'after-call-llm' }),
  ];
});
afterEach(() => {
  delete process.env.COMMITMENT_SINGLE_WRITER;
});

describe('importing a judged commitment', () => {
  it('off: a sensitive one (every one the judge writes) never reaches the record', async () => {
    const items = await createFollowUpSources(noReminders).itemsFor('u1', NOW);
    expect(items.map((i) => i.source.ref)).toEqual(['j2']);
  });

  it('on: it joins the record marked call-only; a plain one is not marked', async () => {
    const sources = createFollowUpSources(noReminders, { callOnlyCommitments: true });
    const items = await sources.itemsFor('u1', NOW);
    expect(items.map((i) => [i.source.ref, i.callOnly ?? false])).toEqual([
      ['j1', true],
      ['j2', false],
    ]);
  });
});

describe('a stored call-only follow-up', () => {
  const base = {
    userId: 'u1',
    kind: 'commitment',
    text: 'apply for that job',
    zone: 'UTC',
    status: 'open',
    createdAt: 'a',
    updatedAt: 'a',
    dueAt: new Date(NOW.getTime() + DAY).toISOString(),
    source: { store: 'commitments', ref: 'j1' },
  };

  it('keeps the mark when read back, and only a true one', () => {
    expect(toFollowUp('x', { ...base, callOnly: true })?.callOnly).toBe(true);
    expect(toFollowUp('x', { ...base, callOnly: 'yes' })).not.toHaveProperty('callOnly');
  });

  it('is never listed as an upcoming text', async () => {
    const marked = toFollowUp('a', { ...base, callOnly: true }) as FollowUp;
    const plain = toFollowUp('b', base) as FollowUp;
    const upcoming = await listUpcomingOutreach(
      'u1',
      { heldCalls: async () => [], followUps: async () => [marked, plain], followUpTextsOn: async () => true }, // prettier-ignore
      { now: NOW }
    );
    expect(upcoming.map((u) => u.id)).toEqual(['b']);
  });
});
