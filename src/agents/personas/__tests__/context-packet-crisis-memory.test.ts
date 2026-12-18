/**
 * CRISIS_NO_MEMORY_RECALL with CONTEXT_PACKET on (#4478): facts recall picked on an earlier,
 * ordinary turn ride the turn packet, which withTurnReminder (called by gatedReply) adds to
 * every request. On a call with crisis risk noted, or crisis words this turn, the packet
 * leaves them out; flag off, the request is as on main. Fixtures are fictional.
 */
import { llm } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => null }));

import * as safety from '../../../services/safety/index.js';
import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import type { RecallFact } from '../../../memory/recall/session-recall.js';
import { rememberForPacket } from '../context-packet/turn-packet.js';
import { withTurnReminder } from '../turn-request.js';

const FACT: RecallFact = {
  entity: 'user',
  key: 'dog_name',
  value: 'Pickle the beagle',
  confidence: 0.9,
  extractedAt: '2026-11-30T10:00:00.000Z',
};

let n = 0;
function call(words: string, sessionId: string | null = `crisis-packet-${++n}`) {
  const chat = llm.ChatContext.empty();
  chat.addMessage({ role: 'user', content: 'Pickle chewed my shoe again.' });
  chat.addMessage({ role: 'assistant', content: 'Classic Pickle.' });
  chat.addMessage({ role: 'user', content: words });
  const services = sessionId ? { services: { sessionId } } : {};
  const session = { userData: { userName: 'Robin', personaId: 'ferni', ...services } };
  // An earlier, ordinary turn: recall picked the dog fact for this call's packets.
  rememberForPacket(session, { facts: [FACT], rest: null });
  return { chat, session, sessionId };
}

const sent = (ctx: llm.ChatContext): string =>
  ctx.items.map((i) => (i as llm.ChatMessage).textContent ?? '').join('\n');

const ON = { CONTEXT_PACKET: 'on', CRISIS_NO_MEMORY_RECALL: 'on' };
const stub = (env: Record<string, string>) =>
  Object.entries(env).forEach(([k, v]) => vi.stubEnv(k, v));

beforeEach(() => resetCrisisCallRisk());
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('remembered facts in the turn packet on a crisis call', () => {
  it('an ordinary turn keeps them, flag on', () => {
    stub(ON);
    const { chat, session } = call('Anyway, what should I cook tonight?');
    expect(sent(withTurnReminder(chat, session))).toContain('Pickle the beagle');
  });

  it('a crisis-guided turn on a call with risk noted carries none of them', () => {
    stub(ON);
    const { chat, session, sessionId } = call('Anyway, what should I cook tonight?');
    noteCrisisRisk(sessionId!);
    const text = sent(withTurnReminder(chat, session, { shape: false }));
    expect(text).not.toContain('Pickle the beagle');
    expect(text).not.toContain('## What I remember');
  });

  it('a later turn the gate passes on that call carries none of them either', () => {
    stub(ON);
    const { chat, session, sessionId } = call('Anyway, what should I cook tonight?');
    noteCrisisRisk(sessionId!);
    expect(sent(withTurnReminder(chat, session))).not.toContain('Pickle the beagle');
  });

  it('crisis words this turn hold them before any risk is noted', () => {
    stub(ON);
    const { chat, session } = call("I don't want to be alive anymore.");
    expect(sent(withTurnReminder(chat, session))).not.toContain('Pickle the beagle');
  });

  it('fails closed with no call id', () => {
    stub(ON);
    const { chat, session } = call('Anyway, what should I cook tonight?', null);
    expect(sent(withTurnReminder(chat, session))).not.toContain('Pickle the beagle');
  });

  it('fails closed when the risk check throws', () => {
    stub(ON);
    vi.spyOn(safety, 'crisisRiskNoted').mockImplementation(() => {
      throw new Error('boom');
    });
    const { chat, session } = call('Anyway, what should I cook tonight?');
    expect(sent(withTurnReminder(chat, session))).not.toContain('Pickle the beagle');
  });

  it('CRISIS_NO_MEMORY_RECALL off: the guided request carries them, as on main', () => {
    stub({ CONTEXT_PACKET: 'on', CRISIS_NO_MEMORY_RECALL: 'off' });
    const { chat, session, sessionId } = call('Anyway, what should I cook tonight?');
    noteCrisisRisk(sessionId!);
    expect(sent(withTurnReminder(chat, session, { shape: false }))).toContain('Pickle the beagle');
  });
});
