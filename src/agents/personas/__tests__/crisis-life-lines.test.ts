/**
 * CRISIS_NO_LIFE_LINES (#4894): the caller's life lines (WORLD_FACTS_IN_CALL, in-call.ts) stay
 * out of the same turns #4876 holds remembered facts for (turn-packet.ts crisisMoment), with
 * CONTEXT_PACKET on (the packet's "Your life right now") and off (the plain turn note). Its own
 * switch: CRISIS_NO_MEMORY_RECALL alone leaves them in. An ordinary turn's request is byte-equal
 * to the flag off. Fixtures are fictional.
 */
import { llm } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => null }));

import { loadWorldFactsForCall } from '../../../intelligence/world-model/temporal/in-call-load.js';
import { recordWorldObservations } from '../../../intelligence/world-model/temporal/ingest.js';
import { createMemoryWorldFactStore } from '../../../intelligence/world-model/temporal/__tests__/memory-store.js';
import * as safety from '../../../services/safety/index.js';
import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import { withTurnReminder } from '../turn-request.js';

const WORLD = { WORLD_MODEL_TEMPORAL: 'on', WORLD_FACTS_IN_CALL: 'on' };
const ORDINARY = 'Long day at work.';
const CRISIS_WORDS = "I don't want to be alive anymore.";
/** Both fictional life lines, and the section or note that carries them. */
const LIFE = /Juniper Labs|Pinecrest|life right now/;

async function store() {
  const s = createMemoryWorldFactStore();
  const deps = { store: s, env: WORLD, judge: async () => [], forgotten: async () => [] };
  const self = (attribute: string, value: string, extra = {}) => ({
    subject: 'self',
    subjectKind: 'self',
    attribute,
    value,
    observedAt: '2026-10-09T18:00:00Z',
    confidence: 0.9,
    source: { kind: 'summary', sessionId: 's' },
    ...extra,
  });
  await recordWorldObservations(
    'u1',
    'c1',
    [
      self('job', 'started at Juniper Labs', { since: '2026-10-05' }),
      self('event', 'move to Pinecrest', { eventDate: '2026-10-15' }),
    ],
    deps
  );
  return s;
}

let n = 0;
async function call(words: string, withId = true) {
  const sessionId = `crisis-life-${++n}`;
  const chat = llm.ChatContext.empty();
  chat.addMessage({ role: 'user', content: 'Long week.' });
  chat.addMessage({ role: 'assistant', content: 'Yeah? Tell me.' });
  chat.addMessage({ role: 'user', content: words });
  const userData = {
    userId: 'u1',
    userName: 'Robin',
    personaId: 'ferni',
    callerTimezone: 'America/Denver',
    ...(withId ? { services: { sessionId } } : {}),
  };
  const opts = { store: await store(), forgotten: async () => [], env: WORLD };
  await loadWorldFactsForCall(userData, 'u1', opts);
  return { chat, session: { userData }, sessionId };
}

const lastText = (ctx: llm.ChatContext): string =>
  (ctx.items.at(-1) as llm.ChatMessage).textContent ?? '';
const flags = (env: Record<string, string>) =>
  Object.entries({ ...WORLD, ...env }).forEach(([k, v]) => vi.stubEnv(k, v));

beforeEach(() => {
  resetCrisisCallRisk();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-11T18:00:00Z'));
  vi.spyOn(Math, 'random').mockReturnValue(0.42);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

for (const packet of ['on', 'off']) {
  describe(`caller life lines on a crisis call (CONTEXT_PACKET=${packet})`, () => {
    const ON = { CONTEXT_PACKET: packet, CRISIS_NO_LIFE_LINES: 'on' };

    it('an ordinary turn carries them, byte-equal to CRISIS_NO_LIFE_LINES off', async () => {
      flags({ ...ON, CRISIS_NO_LIFE_LINES: 'off' });
      const pre = await call(ORDINARY);
      const main = lastText(withTurnReminder(pre.chat, pre.session));
      flags(ON);
      const post = await call(ORDINARY);
      const head = lastText(withTurnReminder(post.chat, post.session));
      expect(main).toMatch(LIFE);
      expect(head).toBe(main);
    });

    it('risk noted earlier in the call: the gated and the guided request carry none', async () => {
      flags(ON);
      const { chat, session, sessionId } = await call(ORDINARY);
      noteCrisisRisk(sessionId);
      expect(lastText(withTurnReminder(chat, session))).not.toMatch(LIFE);
      expect(lastText(withTurnReminder(chat, session, { shape: false }))).not.toMatch(LIFE);
    });

    it('a held turn whose read escalates: the held and the guided request carry none', async () => {
      flags(ON);
      const { chat, session, sessionId } = await call(CRISIS_WORDS);
      const read = new Promise<unknown>(() => {}); // still in flight
      expect(lastText(withTurnReminder(chat, session, { held: read }))).not.toMatch(LIFE);
      noteCrisisRisk(sessionId); // the read escalated
      expect(lastText(withTurnReminder(chat, session, { shape: false }))).not.toMatch(LIFE);
    });

    it('fails closed with no call id: carries none', async () => {
      flags(ON);
      const { chat, session } = await call(ORDINARY, false);
      expect(lastText(withTurnReminder(chat, session))).not.toMatch(LIFE);
    });

    it('fails closed when the risk check throws: carries none', async () => {
      flags(ON);
      vi.spyOn(safety, 'crisisRiskNoted').mockImplementation(() => {
        throw new Error('boom');
      });
      const { chat, session } = await call(ORDINARY);
      expect(lastText(withTurnReminder(chat, session))).not.toMatch(LIFE);
    });

    it('CRISIS_NO_LIFE_LINES off: a call with risk noted carries them, as on main', async () => {
      flags({ ...ON, CRISIS_NO_LIFE_LINES: 'off' });
      const { chat, session, sessionId } = await call(ORDINARY);
      noteCrisisRisk(sessionId);
      expect(lastText(withTurnReminder(chat, session, { shape: false }))).toMatch(LIFE);
    });

    it('CRISIS_NO_MEMORY_RECALL on alone: a call with risk noted carries them', async () => {
      flags({ CONTEXT_PACKET: packet, CRISIS_NO_MEMORY_RECALL: 'on' });
      const { chat, session, sessionId } = await call(ORDINARY);
      noteCrisisRisk(sessionId);
      expect(lastText(withTurnReminder(chat, session, { shape: false }))).toMatch(LIFE);
    });
  });
}
