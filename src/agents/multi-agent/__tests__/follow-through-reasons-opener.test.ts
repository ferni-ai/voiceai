/**
 * FOLLOW_THROUGH_REASONS at call start (issue #6479, frontier move 35): a follow-up that kept the
 * caller's own reason carries it into the opener's note, with how to use it; off, or once that
 * reason is forgotten, the note is word for word as on main. The real store over the Firestore
 * fake, the real opener and the real recall hook; only the in-call forget list is replaced.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';

const h = vi.hoisted(() => ({ db: null as unknown, forgottenNow: [] as string[] }));
vi.mock('../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => h.db }));
vi.mock('../../../memory/index.js', async (orig) => ({
  ...(await orig<typeof import('../../../memory/index.js')>()),
  forgottenInProcess: () => h.forgottenNow,
}));

import type { FollowUp, FollowUpStore } from '../../../services/follow-through/index.js';
import { createFollowUpStore } from '../../../services/stores/follow-through-store.js';
import { createMemoryRecall } from '../memory-recall-hook.js';
import { clearRaisedFollowUps, createFollowThroughOpener } from '../follow-through-opener.js';

const NOW = new Date('2026-10-14T18:00:00.000Z');
const WHY = 'so I can keep up with my grandkids';
const recallStore = { forgotten: async () => [], facts: async () => [], summaries: async () => [] };

let store: FollowUpStore;
let docs: Map<string, Record<string, unknown>>;

beforeEach(() => {
  const f = fakeFirestore();
  h.db = f.db;
  h.forgottenNow = [];
  docs = f.docs;
  store = createFollowUpStore(f.db);
  clearRaisedFollowUps();
  vi.stubEnv('FOLLOW_THROUGH_OPENER', 'on');
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function seed(over: Partial<FollowUp> = {}): Promise<FollowUp> {
  return store.open(
    {
      userId: 'u1',
      kind: 'commitment',
      text: 'walk every morning',
      dueAt: '2026-10-13T16:00:00.000Z',
      zone: 'America/New_York',
      repeat: null,
      source: { store: 'commitments', ref: 'c1' },
      ...over,
    },
    new Date('2026-10-12T15:00:00.000Z')
  );
}

const flush = async (): Promise<void> => {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
};

async function openerNote(): Promise<string> {
  const ft = createFollowThroughOpener({ userId: 'u1', store, now: () => NOW });
  const recall = createMemoryRecall({ userId: 'u1', store: recallStore, followThrough: ft });
  await recall.ready;
  const note = recall.noteFor("Hey Ferni, it's me!") ?? '';
  await flush();
  return note;
}

describe('the opener with the caller’s own reason', () => {
  it('on: the note carries their reason and when to give it back, and the follow-up is raised', async () => {
    vi.stubEnv('FOLLOW_THROUGH_REASONS', 'on');
    const f = await seed({ why: WHY });
    const note = await openerNote();
    expect(note).toContain(
      `walk every morning (their own reason for it, in their words: "${WHY}".`
    );
    expect(note).toContain('If it stalled, give that reason back to them in one sentence');
    expect(docs.get(`bogle_users/u1/follow_through/${f.id}`)).toMatchObject({
      status: 'surfaced',
      surfaced: [{ via: 'opener' }],
    });
  });

  it('off: the same stored reason never reaches the note, and it is raised as on main', async () => {
    const f = await seed({ why: WHY });
    const note = await openerNote();
    expect(note).toContain('walk every morning');
    expect(note).not.toContain('grandkids');
    expect(note).not.toContain('their own reason');
    expect(docs.get(`bogle_users/u1/follow_through/${f.id}`)).toMatchObject({ status: 'surfaced' });
  });

  it('a reason forgotten during the call is left out; the plan is still asked', async () => {
    vi.stubEnv('FOLLOW_THROUGH_REASONS', 'on');
    h.forgottenNow = ['grandkids'];
    await seed({ why: WHY });
    const note = await openerNote();
    expect(note).toContain('walk every morning');
    expect(note).not.toContain('grandkids');
  });

  it('a follow-up with no reason reads as on main with the flag on', async () => {
    vi.stubEnv('FOLLOW_THROUGH_REASONS', 'on');
    await seed();
    const note = await openerNote();
    expect(note).toContain('walk every morning');
    expect(note).not.toContain('their own reason');
  });
});
