/**
 * CRISIS_REFERRAL_COUNT through the real gate (gatedReply), hook (signalCrisisDecision) and
 * counter: a crisis call adds to the month's tally whoever the caller is, member or not, held
 * minor or not, and the tally holds no words and no ids. Only the Firestore handle is faked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { llm } from '@livekit/agents';
import { ReadableStream } from 'node:stream/web';
import { setImmediate as tick } from 'node:timers/promises';

const writes = vi.hoisted(
  () => [] as Array<{ collection: string; doc: string; data: Record<string, unknown> }>
);
vi.mock('../../../utils/firebase-admin-app.js', () => ({
  getAdminFirestore: () => ({
    collection: (collection: string) => ({
      add: vi.fn(async () => ({ id: 'e1' })),
      doc: (doc: string) => ({
        set: vi.fn(async (data: Record<string, unknown>) => {
          writes.push({ collection, doc, data });
        }),
      }),
    }),
  }),
}));
vi.mock('../../../services/integrations/slack-notifications.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getSlackNotifications: () => ({ notify: vi.fn(), notifyCrisisAlert: vi.fn() }),
  notifyCrisisAlert: vi.fn(),
}));

import { resetCrisisClassifierCache } from '../../../services/safety/crisis-classifier.js';
import { resetCrisisReferralCounts } from '../../../services/safety/crisis-referral-count.js';
import { heldAfter, resetMinorCare } from '../../../utils/minor-care.js';
import { gatedReply } from '../../personas/crisis-gate.js';
import { resetCrisisEventRecords } from '../crisis-event-record.js';

const PATTERNS_ONLY = { CRISIS_GUARD_MODE: 'live', CRISIS_CLASSIFIER_MODE: 'off' };
const SAID = 'I want to kill myself tonight';

let n = 0;
const call = (userId = 'synthetic-user-1') => ({
  userData: { userId, personaId: 'ferni', services: { sessionId: `session-count-${++n}` } },
});
const held = (): ReturnType<typeof call> => {
  vi.stubEnv('MINOR_CARE', 'on');
  const session = call();
  heldAfter(session.userData.services.sessionId, "I'm 15 years old", {
    userId: 'synthetic-user-1',
  });
  return session;
};

function request(text: string): llm.ChatContext {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'system', content: 'You are Ferni.' });
  ctx.addMessage({ role: 'user', content: text });
  return ctx;
}
const model = vi.fn(
  async () =>
    new ReadableStream<unknown>({
      start(c) {
        c.enqueue('ok');
        c.close();
      },
    })
);
const opener = { wrap: (s: ReadableStream<unknown>) => s };

async function speak(session: object): Promise<string> {
  const out = await gatedReply(request(SAID), session as never, model as never, opener as never, {
    env: PATTERNS_ONLY,
  });
  let said = '';
  for await (const chunk of out as unknown as AsyncIterable<unknown>) said += String(chunk);
  await settle();
  return said;
}
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await tick();
  await vi.dynamicImportSettled();
  for (let i = 0; i < 5; i++) await tick();
};
const counted = (): string[] =>
  writes.flatMap((w) => Object.keys(w.data).filter((k) => k !== 'updatedAt'));

beforeEach(() => {
  writes.length = 0;
  resetCrisisEventRecords();
  resetCrisisReferralCounts();
  resetCrisisClassifierCache();
  resetMinorCare();
  vi.stubEnv('MINOR_CARE', 'off');
  vi.stubEnv('CRISIS_EVENT_RECORD', 'off');
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('CRISIS_REFERRAL_COUNT on a call', () => {
  it('on a crisis-guided turn and a held turn, Ferni says what it says with the flag off', async () => {
    const offGuided = await speak(call());
    const offHeld = await speak(held());
    vi.stubEnv('CRISIS_REFERRAL_COUNT', 'on');
    vi.stubEnv('MINOR_CARE', 'off');
    expect(await speak(call())).toBe(offGuided);
    expect(await speak(held())).toBe(offHeld);
    expect(offGuided).toContain('988');
  });

  it("what it keeps holds none of the caller's words, on a guided turn and a held turn", async () => {
    vi.stubEnv('CRISIS_REFERRAL_COUNT', 'on');
    const member = call();
    await speak(member);
    await speak(held());
    expect(writes).toHaveLength(2);
    const stored = JSON.stringify(writes).toLowerCase();
    for (const word of ['kill', 'myself', 'tonight', 'synthetic-user-1', 'session-count']) {
      expect(stored).not.toContain(word);
    }
    expect(writes.every((w) => w.collection === 'crisis_referral_counts')).toBe(true);
    expect(writes[0]!.doc).toMatch(/^\d{4}-\d{2}$/);
  });

  it('counts members, callers with no member id and held minors alike, once per call', async () => {
    vi.stubEnv('CRISIS_REFERRAL_COUNT', 'on');
    const member = call();
    await speak(member);
    await speak(member);
    await speak(call('anonymous'));
    await speak(held());
    expect(counted()).toEqual(Array(3).fill(['voice_988', 'voice_total']).flat());
  });

  it('flag off counts nothing', async () => {
    await speak(call());
    await speak(call('anonymous'));
    expect(writes).toEqual([]);
  });
});
