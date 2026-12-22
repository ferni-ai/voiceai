/**
 * Behavioral & D4 voice-hygiene tests for HUMAN_SPONTANEOUS_SPEECH (#6060):
 * - Persona-distinct voice banks across all 6 personas and 4 speech kinds
 * - Zero D4 violations (no em dashes, en dashes, ellipses, stage directions, ALL-CAPS)
 * - Session-scoped anti-repetition across full bank rotation and refill boundary
 * - Grave-moment quiet presence (returns null)
 * - Live caller flag-off parity & flag-on wiring across tool-wait, lookup-bridge,
 *   mind-paced-bridge, and mid-thought-pivot
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { llm } from '@livekit/agents';
import { ReadableStream } from 'node:stream/web';
import {
  allSpontaneousPhrasesForKind,
  pickSpontaneousSpeech,
  resetSpontaneousSpeechSession,
} from '../../index.js';
import { createToolWait } from '../../../../agents/multi-agent/never-silent-tool-wait.js';
import {
  afterBridge,
  BRIDGES,
  withLookupBridge,
} from '../../../../agents/personas/lookup-bridge.js';
import { MindPacedBridge } from '../../../../agents/cognition/dual-process/mind-paced-bridge.js';
import { evaluateMidThoughtPivot } from '../../../tts-gateway/mid-thought-pivot.js';

const PERSONAS = [
  'ferni',
  'maya-santos',
  'alex-chen',
  'jordan-taylor',
  'peter-john',
  'nayan-patel',
] as const;

const KINDS = ['tool_wait', 'lookup_bridge', 'mid_thought_pivot', 'mind_paced_bridge'] as const;

describe('spontaneous micro-speech domain (HUMAN_SPONTANEOUS_SPEECH)', () => {
  it('enforces D4 voice hygiene across every persona and kind (no em/en dashes, ellipses, stage directions, or ALL-CAPS)', () => {
    for (const kind of KINDS) {
      const phrases = allSpontaneousPhrasesForKind(kind);
      expect(phrases.length).toBeGreaterThanOrEqual(12);
      for (const phrase of phrases) {
        expect(phrase).not.toMatch(/[—–]/);
        expect(phrase).not.toContain('...');
        expect(phrase).not.toMatch(/[*[\]<>]/);
        expect(phrase).not.toMatch(/\b[A-Z]{2,}\b/);
      }
    }
  });

  it('gives distinct personas genuinely distinct phrasing rather than one global bank', () => {
    const firstChoices = new Map<string, string>();
    for (const persona of PERSONAS) {
      const phrase = pickSpontaneousSpeech({
        kind: 'tool_wait',
        personaId: persona,
        sessionKey: `distinct-${persona}`,
        rng: () => 0.1,
      });
      expect(phrase).toBeTruthy();
      firstChoices.set(persona, phrase!);
      resetSpontaneousSpeechSession(`distinct-${persona}`);
    }
    expect(new Set(firstChoices.values()).size).toBe(PERSONAS.length);
  });

  it('never repeats within a session until the bank rotates, and never repeats back-to-back on refill', () => {
    const session = {};
    const firstRound: string[] = [];
    for (let i = 0; i < 5; i++) {
      const phrase = pickSpontaneousSpeech({
        kind: 'tool_wait',
        personaId: 'ferni',
        sessionKey: session,
        rng: () => 0.42,
      });
      expect(phrase).toBeTruthy();
      firstRound.push(phrase!);
    }
    expect(new Set(firstRound).size).toBe(5);

    const sixth = pickSpontaneousSpeech({
      kind: 'tool_wait',
      personaId: 'ferni',
      sessionKey: session,
      rng: () => 0.42,
    });
    expect(sixth).toBeTruthy();
    expect(sixth).not.toBe(firstRound[4]);
  });

  it('stays quietly present (returns null) when grave is true', () => {
    for (const kind of KINDS) {
      expect(
        pickSpontaneousSpeech({
          kind,
          personaId: 'maya-santos',
          sessionKey: 'grave-session',
          grave: true,
        })
      ).toBeNull();
    }
  });
});

describe('live caller wiring behind HUMAN_SPONTANEOUS_SPEECH', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('never-silent-tool-wait: keeps legacy line when flag off, speaks persona-distinct anti-repeat lines when flag on', () => {
    const saidOff: string[] = [];
    const waitOff = createToolWait({
      session: {
        agentState: 'thinking',
        userState: 'listening',
        say: (t) => saidOff.push(t),
      },
      mode: 'on',
      waitMs: 500,
      personaId: () => 'peter-john',
      env: { HUMAN_SPONTANEOUS_SPEECH: 'off' },
      log: () => undefined,
    });
    waitOff.start();
    vi.advanceTimersByTime(500);
    expect(saidOff).toEqual(['Still on it, one sec.']);

    const saidOn: string[] = [];
    const waitOn = createToolWait({
      session: {
        agentState: 'thinking',
        userState: 'listening',
        say: (t) => saidOn.push(t),
      },
      mode: 'on',
      waitMs: 500,
      personaId: () => 'peter-john',
      sessionKey: 'tool-wait-pj',
      env: { HUMAN_SPONTANEOUS_SPEECH: 'on' },
      log: () => undefined,
    });
    waitOn.start();
    vi.advanceTimersByTime(500);
    waitOn.start();
    vi.advanceTimersByTime(500);
    expect(saidOn).toHaveLength(2);
    expect(saidOn[0]).not.toBe('Still on it, one sec.');
    expect(saidOn[0]).not.toBe(saidOn[1]);
    expect(allSpontaneousPhrasesForKind('tool_wait')).toContain(saidOn[0]);
    resetSpontaneousSpeechSession('tool-wait-pj');
  });

  it('lookup-bridge: speaks persona bridge when flag on and afterBridge strips it cleanly', async () => {
    vi.useRealTimers();
    const ctx = llm.ChatContext.empty();
    ctx.addMessage({ role: 'user', content: 'Check my flights' });
    ctx.insert([
      llm.FunctionCall.create({ callId: 'c1', name: 'getFlights', args: '{}' }),
      llm.FunctionCallOutput.create({
        callId: 'c1',
        name: 'getFlights',
        output: 'On time.',
        isError: false,
      }),
    ]);
    const slowStream = new ReadableStream<string>({
      start(c) {
        setTimeout(() => {
          c.enqueue('Flight is on time.');
          c.close();
        }, 80);
      },
    });
    const session = { userData: { personaId: 'jordan-taylor' } };
    const wrapped = withLookupBridge(slowStream, ctx, session, {
      LOOKUP_BRIDGE: 'on',
      LOOKUP_BRIDGE_MS: '20',
      HUMAN_SPONTANEOUS_SPEECH: 'on',
    });
    let full = '';
    for await (const chunk of wrapped as unknown as AsyncIterable<string>) {
      full += chunk;
    }
    const prefix = full.replace(/ Flight is on time\.$/, '');
    expect(allSpontaneousPhrasesForKind('lookup_bridge')).toContain(prefix);
    expect(afterBridge(full, true)).toBe('Flight is on time.');
    // Legacy bridges still strip as before.
    expect(afterBridge(`${BRIDGES[0]} Flight is on time.`, true)).toBe('Flight is on time.');
  });

  it('mind-paced-bridge: keeps legacy em-dash phrases when flag off, emits D4-clean persona bridges when flag on', () => {
    const offBridge = new MindPacedBridge({
      sessionId: 'mp-off',
      personaId: 'alex-chen',
      env: { HUMAN_SPONTANEOUS_SPEECH: 'off' },
    });
    const offRes = offBridge.beginTurnArticulation({ turnNumber: 1 });
    expect(offRes.utterance).toContain('—');

    const onBridge = new MindPacedBridge({
      sessionId: 'mp-on',
      personaId: 'alex-chen',
      env: { HUMAN_SPONTANEOUS_SPEECH: 'on' },
    });
    const first = onBridge.beginTurnArticulation({ turnNumber: 1 });
    const second = onBridge.beginTurnArticulation({ turnNumber: 2 });
    expect(first.utterance).not.toMatch(/[—–]/);
    expect(second.utterance).not.toMatch(/[—–]/);
    expect(first.utterance).not.toBe(second.utterance);
    expect(allSpontaneousPhrasesForKind('mind_paced_bridge')).toContain(first.utterance);
    resetSpontaneousSpeechSession('mp-on');
  });

  it('mid-thought-pivot: strips em dash when flag on and honors injected persona pivot prefix', () => {
    const base = {
      insight: {
        insightId: 'ins-1',
        pivotText: 'your dentist is at three today.',
        confidence: 0.92,
        arrivedAt: 1050,
      },
      gate: { state: 'none', sessionPlayfulness: 'subtle' },
      push1StartedAt: 1000,
      push2Flushed: false,
      turnIndex: 1,
    };

    const off = evaluateMidThoughtPivot({
      ...base,
      env: { MID_THOUGHT_PIVOTS: 'on', HUMAN_SPONTANEOUS_SPEECH: 'off' },
    });
    expect(off.approved).toBe(true);
    if (off.approved) expect(off.plainText).toBe('Wait—actually, your dentist is at three today.');

    const onDefault = evaluateMidThoughtPivot({
      ...base,
      env: { MID_THOUGHT_PIVOTS: 'on', HUMAN_SPONTANEOUS_SPEECH: 'on' },
    });
    expect(onDefault.approved).toBe(true);
    if (onDefault.approved) {
      expect(onDefault.plainText).toBe('Wait, actually, your dentist is at three today.');
      expect(onDefault.plainText).not.toMatch(/[—–]/);
    }

    const onInjected = evaluateMidThoughtPivot({
      ...base,
      personaId: 'alex-chen',
      sessionKey: 'pivot-alex',
      resolvePivotPrefix: (personaId, sessionKey) =>
        pickSpontaneousSpeech({ kind: 'mid_thought_pivot', personaId, sessionKey, rng: () => 0 }),
      env: { MID_THOUGHT_PIVOTS: 'on', HUMAN_SPONTANEOUS_SPEECH: 'on' },
    });
    expect(onInjected.approved).toBe(true);
    if (onInjected.approved) {
      expect(onInjected.plainText).not.toMatch(/[—–]/);
      expect(onInjected.plainText).toContain('your dentist is at three today.');
    }
    resetSpontaneousSpeechSession('pivot-alex');
  });
});
