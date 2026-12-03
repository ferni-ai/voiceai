/**
 * CRISIS_NO_MEMORY_RECALL on the world facts (crisis-world-facts.ts): "where their life stands" is
 * built from what is stored about the caller, so a crisis-guided request, and every request on a
 * call with crisis risk noted, carries none of it, in the legacy note or the context packet.
 * Ordinary turns, and every turn with the flag off, send the same request as before. The real
 * request path (turn-request.ts withTurnReminder) with real facts loaded for the call.
 */
import { llm } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logged = vi.hoisted(() => [] as unknown[][]);
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const logger = {
    debug: () => undefined,
    info: (...args: unknown[]) => logged.push(args),
    warn: (...args: unknown[]) => logged.push(args),
    error: (...args: unknown[]) => logged.push(args),
    child: () => logger,
  };
  return { ...actual, createLogger: () => logger };
});
vi.mock('../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => null }));

import { loadWorldFactsForCall } from '../../../intelligence/world-model/temporal/in-call-load.js';
import { recordWorldObservations } from '../../../intelligence/world-model/temporal/ingest.js';
import { createMemoryWorldFactStore } from '../../../intelligence/world-model/temporal/__tests__/memory-store.js';
import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import { setDirector, type Director } from '../director-notes.js';
import { withTurnReminder } from '../turn-request.js';

const ON = { WORLD_MODEL_TEMPORAL: 'on', WORLD_FACTS_IN_CALL: 'on' };
const FACTS = /Stripe|Beta|life right now/i;
const lastText = (ctx: llm.ChatContext): string =>
  (ctx.items.at(-1) as llm.ChatMessage).textContent ?? '';

async function store() {
  const s = createMemoryWorldFactStore();
  const deps = { store: s, env: ON, judge: async () => [], forgotten: async () => [] };
  const observed = {
    subject: 'self',
    subjectKind: 'self',
    observedAt: '2026-10-09T18:00:00Z',
    confidence: 0.9,
    source: { kind: 'summary', sessionId: 's' },
  };
  await recordWorldObservations(
    'u1',
    'c1',
    [
      { ...observed, attribute: 'job', value: 'started at Beta', since: '2026-10-05' },
      { ...observed, attribute: 'event', value: 'interview at Stripe', eventDate: '2026-10-15' },
    ],
    deps
  );
  return s;
}

/**
 * A call with the caller's facts loaded; `sessionId` null: a call with no id to read its risk by.
 * (Null, not undefined: a default parameter would turn undefined back into an id.)
 */
async function loaded(sessionId: string | null = 'call-1') {
  const chat = llm.ChatContext.empty();
  chat.addMessage({ role: 'user', content: 'Long week.' });
  chat.addMessage({ role: 'assistant', content: 'Yeah? Tell me.' });
  chat.addMessage({ role: 'user', content: 'Long day at work.' });
  const userData = {
    userId: 'u1',
    userName: 'Sam',
    personaId: 'ferni',
    callerTimezone: 'America/Denver',
    ...(sessionId ? { services: { sessionId } } : {}),
  };
  const session = { userData };
  const director = { current: () => ['They sound tired.'], told: () => '' };
  setDirector(session, director as unknown as Director);
  await loadWorldFactsForCall(userData, 'u1', {
    store: await store(),
    forgotten: async () => [],
    env: ON,
  });
  return { chat, session };
}

const guided = async () => {
  const { chat, session } = await loaded();
  return lastText(withTurnReminder(chat, session, { shape: false }));
};
const ordinary = async (sessionId: string | null) => {
  const { chat, session } = await loaded(sessionId);
  return lastText(withTurnReminder(chat, session));
};
const heldLogs = () => logged.filter((args) => args.includes('CRISIS_WORLD_FACTS_HELD'));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-11T18:00:00Z'));
  vi.spyOn(Math, 'random').mockReturnValue(0.42);
  vi.stubEnv('WORLD_FACTS_IN_CALL', 'on');
  logged.length = 0;
  resetCrisisCallRisk();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  resetCrisisCallRisk();
});

for (const packet of ['off', 'on']) {
  describe(`CONTEXT_PACKET=${packet}`, () => {
    beforeEach(() => vi.stubEnv('CONTEXT_PACKET', packet));

    it('flag off: a crisis-guided request still carries the facts (unchanged)', async () => {
      vi.stubEnv('CRISIS_NO_MEMORY_RECALL', 'off');
      expect(await guided()).toMatch(/Stripe/);
      expect(heldLogs()).toEqual([]);
    });

    it('flag on: a crisis-guided request carries none of them', async () => {
      vi.stubEnv('CRISIS_NO_MEMORY_RECALL', 'off');
      expect(await guided()).toMatch(/Stripe/); // the same turn carries them with the flag off
      vi.stubEnv('CRISIS_NO_MEMORY_RECALL', 'on');
      expect(await guided()).not.toMatch(FACTS);
    });

    it('flag on: an ordinary turn on a call with risk noted carries none', async () => {
      vi.stubEnv('CRISIS_NO_MEMORY_RECALL', 'on');
      expect(await ordinary('call-1')).toMatch(/Stripe/); // no risk yet
      noteCrisisRisk('call-1');
      expect(await ordinary('call-1')).not.toMatch(FACTS);
    });

    it('flag on: an ordinary turn, no risk on the call: the same request as off', async () => {
      vi.stubEnv('CRISIS_NO_MEMORY_RECALL', 'off');
      const off = await ordinary('call-a'); // two calls: no once-per-call note differs
      vi.stubEnv('CRISIS_NO_MEMORY_RECALL', 'on');
      const on = await ordinary('call-b');
      expect(off).toMatch(/Stripe/);
      expect(on).toBe(off);
      expect(heldLogs()).toEqual([]);
    });

    it("flag on: a call whose risk can't be read (no call id) is held", async () => {
      vi.stubEnv('CRISIS_NO_MEMORY_RECALL', 'on');
      expect(await ordinary('call-1')).toMatch(/Stripe/); // the same call with an id
      expect(await ordinary(null)).not.toMatch(FACTS);
    });
  });
}

it('the held log line is a count, never the facts', async () => {
  vi.stubEnv('CRISIS_NO_MEMORY_RECALL', 'on');
  vi.stubEnv('CONTEXT_PACKET', 'off'); // the legacy note: one line
  await guided();
  expect(heldLogs()).toEqual([[{ held: 1 }, 'CRISIS_WORLD_FACTS_HELD']]);
  expect(JSON.stringify(logged)).not.toMatch(/Stripe|Beta/);
});
