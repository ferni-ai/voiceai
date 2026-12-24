/**
 * A handoff on a call held for a crisis read brings none of the caller's stated plans to the
 * next persona. Through agent-setup's real buildHandoffContext: the call's session id reaches
 * the trust-systems handoff, which reads the hold. Only the store handle is faked. Fictional
 * caller only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('../../../services/trust-systems/trust-doc.js', async (original) => ({
  ...(await original<typeof import('../../../services/trust-systems/trust-doc.js')>()),
  getTrustDb: () => {
    if (!h.db) throw new Error('Firestore not available');
    return h.db;
  },
}));

import { pathFirestore } from '../../../services/outreach/proactive-channels/__tests__/path-firestore.js';
import {
  forgetSmallWinsUser,
  importSmallWinsProfile,
} from '../../../services/trust-systems/small-wins.js';
import { holdForCrisis, resetCrisisMemoryHold } from '../../../utils/crisis-memory-hold.js';
import { buildHandoffContext } from '../agent-setup.js';

const U = 'member-setup-handoff-held';
const PLAN = 'call the landlord about the lease';

const handoff = (sessionId: string) =>
  buildHandoffContext({
    isHandoff: true,
    previousPersonaId: 'ferni',
    userData: { userId: U },
    persona: { id: 'maya-santos' },
    sessionId,
  } as never);

describe('agent-setup handoff on a held call', () => {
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

  it('an everyday call: the stated plan comes along', async () => {
    expect(await handoff('call-setup-a')).toContain(PLAN);
  });

  it('the call held for a crisis read: the plan stays behind', async () => {
    holdForCrisis('call-setup-held');
    const out = await handoff('call-setup-held');
    expect(out).toContain('[HANDOFF CONTEXT]');
    expect(out).not.toContain(PLAN);
  });

  it('another call held, this one not: the plan comes along', async () => {
    holdForCrisis('call-setup-other');
    expect(await handoff('call-setup-a')).toContain(PLAN);
  });
});
