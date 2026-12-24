/**
 * A handoff carries the caller's stated intentions as follow-ups only when they may be said back:
 * not on a call held for a crisis read, not within the crisis quiet days, not when the crisis
 * record can't be read. Only the store handle is faked. Fictional caller only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('../trust-doc.js', async (original) => ({
  ...(await original<typeof import('../trust-doc.js')>()),
  getTrustDb: () => {
    if (!h.db) throw new Error('Firestore not available');
    return h.db;
  },
}));

import { pathFirestore } from '../../outreach/proactive-channels/__tests__/path-firestore.js';
import { CRISIS_QUIET_DAYS } from '../../human-transfer/crisis-signals.js';
import { holdForCrisis, resetCrisisMemoryHold } from '../../../utils/crisis-memory-hold.js';
import { buildHandoffContext } from '../handoff-context.js';
import { forgetSmallWinsUser, importSmallWinsProfile } from '../small-wins.js';

const U = 'member-handoff-intentions';
const PLAN = 'call the landlord about the lease';

function crisisSignalDb(daysAgo: number) {
  const at = new Date(Date.now() - daysAgo * 86_400_000).toISOString();
  return pathFirestore(
    new Map([
      [
        `bogle_users/${U}/crisis_signals/c0`,
        { timestamp: at, signals: { suicidalIdeation: true, severity: 8 } },
      ],
    ])
  );
}

const followUps = async (sessionId: string | undefined) =>
  (await buildHandoffContext(U, 'ferni', { personaId: 'maya-santos', sessionId })).pendingFollowUps
    .filter((f) => f.type === 'intention')
    .map((f) => f.description);

describe('handoff intention follow-ups', () => {
  beforeEach(() => {
    importSmallWinsProfile({
      userId: U,
      wins: [],
      pendingIntentions: [
        {
          id: 'i0',
          intention: PLAN,
          statedAt: new Date(),
          completionKeywords: [],
          status: 'pending',
        },
      ],
      knownDifficulties: [],
      celebrationPreference: 'understated',
    });
    h.db = pathFirestore(new Map());
  });
  afterEach(() => {
    forgetSmallWinsUser(U);
    resetCrisisMemoryHold();
  });

  it('an everyday handoff keeps the stated plan', async () => {
    expect(await followUps('call-a')).toEqual([PLAN]);
  });

  it('a call held for a crisis read: none', async () => {
    holdForCrisis('call-held');
    expect(await followUps('call-held')).toEqual([]);
  });

  it('a crisis-level signal inside the quiet days: none', async () => {
    h.db = crisisSignalDb(CRISIS_QUIET_DAYS - 1);
    expect(await followUps('call-a')).toEqual([]);
  });

  it('crisis record unreadable: none (fails closed)', async () => {
    h.db = {
      collection: () => {
        throw new Error('store down');
      },
    };
    expect(await followUps('call-a')).toEqual([]);
  });

  it('no store: none', async () => {
    h.db = null;
    expect(await followUps('call-a')).toEqual([]);
  });
});
