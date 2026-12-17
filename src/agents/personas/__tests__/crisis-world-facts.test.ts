/**
 * Regression tests for #4646: keep stored world facts (WORLD_FACTS_IN_CALL)
 * out of crisis replies when CRISIS_NO_MEMORY_RECALL=on.
 *
 * Drives the real `withTurnReminder` request path with both CONTEXT_PACKET
 * off and on. Fictional fixtures only (Sam Rivera, Mia, Biscuit, Northwind).
 */
import { llm } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => [] as unknown[][]);

vi.mock('../../../utils/safe-logger.js', () => {
  const make = (): Record<string, unknown> => ({
    debug: (...a: unknown[]) => logCalls.push(a),
    info: (...a: unknown[]) => logCalls.push(a),
    warn: (...a: unknown[]) => logCalls.push(a),
    error: (...a: unknown[]) => logCalls.push(a),
    child: () => make(),
  });
  return { createLogger: make, getLogger: make };
});

vi.mock('../../../intelligence/world-model/temporal/in-call-load.js', () => ({
  worldFactLinesFor: () => [
    'Sam Rivera works at Northwind Labs and walks Biscuit with Mia on Sundays.',
  ],
  worldFactsNoteFor: () =>
    '[WORLD] Sam Rivera works at Northwind Labs and walks Biscuit with Mia on Sundays.',
}));

import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import { withTurnReminder } from '../turn-request.js';

function makeRequest(callerText: string): llm.ChatContext {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'system', content: 'You are Ferni.' });
  ctx.addMessage({ role: 'user', content: callerText });
  return ctx;
}

function makeSession(sessionId: string | undefined): object {
  return {
    userData: {
      personaId: 'ferni',
      userId: 'sam-rivera-4646',
      userName: 'Sam Rivera',
      services: sessionId ? { sessionId } : undefined,
    },
  };
}

function allText(ctx: llm.ChatContext): string {
  return ctx.items.map((i) => (i.type === 'message' ? (i.textContent ?? '') : '')).join('\n');
}

describe.each([
  ['CONTEXT_PACKET off', 'off'],
  ['CONTEXT_PACKET on', 'on'],
])('crisis world facts isolation (#4646, %s)', (_label, packetMode) => {
  beforeEach(() => {
    resetCrisisCallRisk();
    logCalls.length = 0;
    vi.unstubAllEnvs();
    vi.stubEnv('CONTEXT_PACKET', packetMode);
  });

  afterEach(() => {
    resetCrisisCallRisk();
    vi.unstubAllEnvs();
  });

  it('flag off: a crisis-guided request still carries world facts', () => {
    vi.stubEnv('CRISIS_NO_MEMORY_RECALL', 'off');
    const out = withTurnReminder(makeRequest('Everything feels heavy tonight'), makeSession('s1'), {
      shape: false,
    });
    expect(allText(out)).toContain('Northwind Labs');
  });

  it('flag on: a crisis-guided request withholds world facts and logs count only (zero PII)', () => {
    vi.stubEnv('CRISIS_NO_MEMORY_RECALL', 'on');
    const out = withTurnReminder(makeRequest('Everything feels heavy tonight'), makeSession('s2'), {
      shape: false,
    });
    expect(allText(out)).not.toContain('Northwind Labs');
    expect(allText(out)).not.toContain('Biscuit');

    const heldLog = logCalls.find((args) => args.includes('CRISIS_WORLD_FACTS_HELD'));
    expect(heldLog).toBeDefined();
    expect(heldLog?.[0]).toEqual({ held: 1 });

    const serialized = JSON.stringify(logCalls);
    expect(serialized).not.toContain('Northwind');
    expect(serialized).not.toContain('Sam Rivera');
    expect(serialized).not.toContain('Biscuit');
    expect(serialized).not.toContain('Mia');
  });

  it('flag on: ordinary turn carries world facts until risk is noted on the call', () => {
    vi.stubEnv('CRISIS_NO_MEMORY_RECALL', 'on');
    const session = makeSession('s3');
    const before = withTurnReminder(makeRequest('Good morning Ferni'), session);
    expect(allText(before)).toContain('Northwind Labs');

    noteCrisisRisk('s3');
    const after = withTurnReminder(makeRequest('Just checking in'), session);
    expect(allText(after)).not.toContain('Northwind Labs');
  });

  it('flag on: ordinary turn with no risk is byte-equal to flag off', () => {
    const req = makeRequest('Good morning Ferni');
    const session = makeSession('s4');
    vi.stubEnv('CRISIS_NO_MEMORY_RECALL', 'off');
    const offOut = allText(withTurnReminder(req, session));
    vi.stubEnv('CRISIS_NO_MEMORY_RECALL', 'on');
    const onOut = allText(withTurnReminder(req, session));
    expect(onOut).toBe(offOut);
  });

  it('flag on: a call with no session id fails closed and withholds world facts', () => {
    vi.stubEnv('CRISIS_NO_MEMORY_RECALL', 'on');
    const out = withTurnReminder(makeRequest('Hello'), makeSession(undefined));
    expect(allText(out)).not.toContain('Northwind Labs');
  });
});
