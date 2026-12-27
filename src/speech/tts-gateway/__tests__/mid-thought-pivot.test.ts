import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => [] as Array<{ level: string; args: unknown[] }>);

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => ({
    debug: (...args: unknown[]) => logCalls.push({ level: 'debug', args }),
    info: (...args: unknown[]) => logCalls.push({ level: 'info', args }),
    warn: (...args: unknown[]) => logCalls.push({ level: 'warn', args }),
    error: (...args: unknown[]) => logCalls.push({ level: 'error', args }),
  }),
}));

import {
  createMidThoughtPivotTracker,
  evaluateMidThoughtPivot,
  isMidThoughtGateOpen,
  midThoughtPivotsEnabled,
  type MidThoughtGateSnapshot,
  type MidThoughtInsight,
} from '../mid-thought-pivot.js';

const ENV_ON = { MID_THOUGHT_PIVOTS: 'on' } as const;
const ENV_OFF = { MID_THOUGHT_PIVOTS: 'off' } as const;
const OPEN_GATE: MidThoughtGateSnapshot = { state: 'none', sessionPlayfulness: 'subtle' };
const KNOWN_PVC_VOICE_ID = 'ebaf7477-b6ae-417e-be54-19e6176777ea';

function validInsight(overrides: Partial<MidThoughtInsight> = {}): MidThoughtInsight {
  return {
    insightId: 'ego2-insight-42',
    pivotText: 'you already booked Friday off, so Thursday morning is wide open.',
    confidence: 0.91,
    arrivedAt: 1_050,
    ...overrides,
  };
}

afterEach(() => {
  logCalls.length = 0;
});

describe('mid-thought-pivot: Flag default & clean layering', () => {
  it('defaults MID_THOUGHT_PIVOTS to off and disables evaluation when off', () => {
    expect(midThoughtPivotsEnabled({})).toBe(false);
    expect(midThoughtPivotsEnabled(ENV_OFF)).toBe(false);
    expect(midThoughtPivotsEnabled(ENV_ON)).toBe(true);

    const decision = evaluateMidThoughtPivot({
      insight: validInsight(),
      gate: OPEN_GATE,
      push1StartedAt: 1_000,
      push2Flushed: false,
      turnIndex: 1,
      env: ENV_OFF,
    });
    expect(decision).toEqual({ approved: false, reason: 'disabled' });
    expect(logCalls).toHaveLength(0);
  });

  it('keeps clean L1/L2 layering with zero safety/agents imports, console.*, or as any', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const source = readFileSync(resolve(here, '../mid-thought-pivot.ts'), 'utf8');
    expect(source).not.toMatch(/\/safety\//);
    expect(source).not.toMatch(/crisis/i);
    expect(source).not.toMatch(/agents\/integrations/);
    expect(source).not.toMatch(/\bconsole\./);
    expect(source).not.toMatch(/\bas any\b/);
  });
});

describe('mid-thought-pivot: Adversarial 1 — No-Fake-Stutter Invariant', () => {
  it('rejects null, undefined, empty insightId, empty/tag-only pivotText, and confidence < 0.82', () => {
    const cases: Array<{
      name: string;
      insight: MidThoughtInsight | null | undefined;
      reason: string;
    }> = [
      { name: 'null insight', insight: null, reason: 'invalid_insight' },
      { name: 'undefined insight', insight: undefined, reason: 'invalid_insight' },
      {
        name: 'empty insightId',
        insight: validInsight({ insightId: '   ' }),
        reason: 'invalid_insight',
      },
      {
        name: 'empty pivotText',
        insight: validInsight({ pivotText: '   ' }),
        reason: 'invalid_insight',
      },
      {
        name: 'tag-only pivotText',
        insight: validInsight({ pivotText: '<speed ratio="1.1"/><emotion value="happy"/>' }),
        reason: 'invalid_insight',
      },
      {
        name: 'confidence 0.81',
        insight: validInsight({ confidence: 0.81 }),
        reason: 'low_confidence',
      },
      {
        name: 'confidence 0.5',
        insight: validInsight({ confidence: 0.5 }),
        reason: 'low_confidence',
      },
      {
        name: 'confidence NaN',
        insight: validInsight({ confidence: Number.NaN }),
        reason: 'low_confidence',
      },
    ];

    const tracker = createMidThoughtPivotTracker();
    for (const c of cases) {
      const res = evaluateMidThoughtPivot({
        insight: c.insight,
        gate: OPEN_GATE,
        push1StartedAt: 1_000,
        push2Flushed: false,
        turnIndex: 1,
        tracker,
        env: ENV_ON,
      });
      expect(res, c.name).toEqual({ approved: false, reason: c.reason });
    }
    expect(tracker.getCount()).toBe(0);
  });

  it('approves at the exact 0.82 confidence boundary', () => {
    const res = evaluateMidThoughtPivot({
      insight: validInsight({ confidence: 0.82 }),
      gate: OPEN_GATE,
      push1StartedAt: 1_000,
      push2Flushed: false,
      turnIndex: 1,
      env: ENV_ON,
    });
    expect(res.approved).toBe(true);
  });
});

describe('mid-thought-pivot: Adversarial 2 — Fail-Closed Gate & Suppression Veto', () => {
  it.each<[string, MidThoughtGateSnapshot | null | undefined]>([
    ['missing undefined', undefined],
    ['missing null', null],
    ['missing state', {}],
    ['state watch', { state: 'watch', sessionPlayfulness: 'unfiltered' }],
    ['state elevated', { state: 'elevated', sessionPlayfulness: 'unfiltered' }],
    ['state acute', { state: 'acute', sessionPlayfulness: 'unfiltered' }],
    ['state post_crisis_deescalation', { state: 'post_crisis_deescalation' }],
    ['state unknown', { state: 'unknown' }],
    ['suppressPlayfulSounds', { state: 'none', suppressPlayfulSounds: true }],
    ['suppressCelebrations', { state: 'none', suppressCelebrations: true }],
    ['heavyCallSticky', { state: 'none', heavyCallSticky: true }],
    ['sessionPlayfulness quiet', { state: 'none', sessionPlayfulness: 'quiet' }],
    ['unrecognized sessionPlayfulness', { state: 'none', sessionPlayfulness: 'silent' }],
  ])('blocks pivot even at confidence 0.99 when %s', (_label, gate) => {
    expect(isMidThoughtGateOpen(gate)).toBe(false);
    const res = evaluateMidThoughtPivot({
      insight: validInsight({ confidence: 0.99 }),
      gate,
      push1StartedAt: 1_000,
      push2Flushed: false,
      turnIndex: 1,
      env: ENV_ON,
    });
    expect(res).toEqual({ approved: false, reason: 'gate_blocked' });
  });
});

describe('mid-thought-pivot: Adversarial 3 — Timing Window Invariant', () => {
  it('defers cleanly when insight arrives before push 1 started', () => {
    const noPush1 = evaluateMidThoughtPivot({
      insight: validInsight({ arrivedAt: 950 }),
      gate: OPEN_GATE,
      push1StartedAt: null,
      push2Flushed: false,
      turnIndex: 1,
      env: ENV_ON,
    });
    expect(noPush1).toEqual({ approved: false, reason: 'before_push1' });

    const early = evaluateMidThoughtPivot({
      insight: validInsight({ arrivedAt: 999 }),
      gate: OPEN_GATE,
      push1StartedAt: 1_000,
      push2Flushed: false,
      turnIndex: 1,
      env: ENV_ON,
    });
    expect(early).toEqual({ approved: false, reason: 'before_push1' });
  });

  it('defers cleanly when push 2 already started flushing', () => {
    const flushedFlag = evaluateMidThoughtPivot({
      insight: validInsight({ arrivedAt: 1_050 }),
      gate: OPEN_GATE,
      push1StartedAt: 1_000,
      push2Flushed: true,
      turnIndex: 1,
      env: ENV_ON,
    });
    expect(flushedFlag).toEqual({ approved: false, reason: 'after_push2' });

    const flushedTimestamp = evaluateMidThoughtPivot({
      insight: validInsight({ arrivedAt: 1_250 }),
      gate: OPEN_GATE,
      push1StartedAt: 1_000,
      push2Flushed: false,
      push2FlushedAt: 1_200,
      turnIndex: 1,
      env: ENV_ON,
    });
    expect(flushedTimestamp).toEqual({ approved: false, reason: 'after_push2' });
  });
});

describe('mid-thought-pivot: Adversarial 4 — Per-Call Cadence Ceiling & Isolation', () => {
  it('enforces max 2 pivots/call, >= 4 turns apart, optional budgetCheck, and call isolation', () => {
    const callA = createMidThoughtPivotTracker();
    const callB = createMidThoughtPivotTracker();

    const evalFor = (
      tracker: ReturnType<typeof createMidThoughtPivotTracker>,
      turnIndex: number,
      budgetCheck?: () => boolean
    ) =>
      evaluateMidThoughtPivot({
        insight: validInsight({ insightId: `ins-${turnIndex}` }),
        gate: OPEN_GATE,
        push1StartedAt: 1_000,
        push2Flushed: false,
        turnIndex,
        tracker,
        budgetCheck,
        env: ENV_ON,
      });

    // Budget veto does not consume cadence.
    expect(evalFor(callA, 1, () => false)).toEqual({ approved: false, reason: 'budget_blocked' });
    expect(callA.getCount()).toBe(0);

    // Pivot 1 on turn 1 succeeds.
    expect(evalFor(callA, 1, () => true).approved).toBe(true);
    expect(callA.getCount()).toBe(1);
    expect(callA.getLastTurn()).toBe(1);

    // Turns 2, 3, 4 are < 4 turns apart -> rejected.
    expect(evalFor(callA, 2)).toEqual({ approved: false, reason: 'turn_gap' });
    expect(evalFor(callA, 3)).toEqual({ approved: false, reason: 'turn_gap' });
    expect(evalFor(callA, 4)).toEqual({ approved: false, reason: 'turn_gap' });

    // Turn 5 (5 - 1 = 4) succeeds as pivot 2.
    expect(evalFor(callA, 5).approved).toBe(true);
    expect(callA.getCount()).toBe(2);

    // Turn 9 hits the max-2/call cap.
    expect(evalFor(callA, 9)).toEqual({ approved: false, reason: 'call_cap' });

    // Call B is completely isolated from Call A.
    expect(callB.getCount()).toBe(0);
    expect(evalFor(callB, 1).approved).toBe(true);
    expect(callB.getCount()).toBe(1);
  });
});

describe('mid-thought-pivot: Adversarial 5 — PVC Safety, Visual Cue & Zero-PII Logging', () => {
  it('emits <speed ratio="1.07"/> + 180ms cut + aha_micro_lift on instant clone', () => {
    const res = evaluateMidThoughtPivot({
      insight: validInsight(),
      gate: OPEN_GATE,
      push1StartedAt: 1_000,
      push2Flushed: false,
      turnIndex: 1,
      isProVoiceClone: false,
      env: ENV_ON,
    });
    expect(res.approved).toBe(true);
    if (!res.approved) return;
    expect(res.cutPauseMs).toBe(180);
    expect(res.speedRatio).toBe(1.07);
    expect(res.ttsText).toBe(
      '<break time="180ms"/><speed ratio="1.07"/>Wait—actually, you already booked Friday off, so Thursday morning is wide open.'
    );
    expect(res.visualCue.kind).toBe('aha_micro_lift');
    expect(res.visualCue.durationMs).toBe(120);
    expect(res.visualCue.leadMs).toBeGreaterThanOrEqual(100);
    expect(res.visualCue.leadMs).toBeLessThanOrEqual(250);
  });

  it('emits ZERO <speed> or <emotion> tags on Pro Voice Clones (flag and voiceId)', () => {
    const taggedPivot =
      '<speed ratio="1.2"/><emotion value="excited"/>Wait—actually, Thursday morning is open.';
    const viaFlag = evaluateMidThoughtPivot({
      insight: validInsight({ pivotText: taggedPivot }),
      gate: OPEN_GATE,
      push1StartedAt: 1_000,
      push2Flushed: false,
      turnIndex: 1,
      isProVoiceClone: true,
      env: ENV_ON,
    });
    const viaVoiceId = evaluateMidThoughtPivot({
      insight: validInsight({ pivotText: taggedPivot }),
      gate: OPEN_GATE,
      push1StartedAt: 1_000,
      push2Flushed: false,
      turnIndex: 1,
      voiceId: KNOWN_PVC_VOICE_ID,
      env: ENV_ON,
    });

    for (const res of [viaFlag, viaVoiceId]) {
      expect(res.approved).toBe(true);
      if (!res.approved) continue;
      expect(res.cutPauseMs).toBe(180);
      expect(res.speedRatio).toBeNull();
      expect(res.ttsText).not.toMatch(/<speed|<emotion/i);
      expect(res.ttsText).toBe('<break time="180ms"/>Wait—actually, Thursday morning is open.');
      expect(res.visualCue).toEqual({ kind: 'aha_micro_lift', durationMs: 120, leadMs: 150 });
    }
  });

  it('logs structured metadata only with zero raw pivotText or caller PII', () => {
    const secretPhrase = 'PRIVATE_CALLER_MEMORY_TOKEN_98765';
    evaluateMidThoughtPivot({
      insight: validInsight({ pivotText: secretPhrase }),
      gate: OPEN_GATE,
      push1StartedAt: 1_000,
      push2Flushed: false,
      turnIndex: 2,
      env: ENV_ON,
    });

    expect(logCalls.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(logCalls);
    expect(serialized).not.toContain(secretPhrase);
    expect(serialized).not.toContain('Wait—actually');
    expect(serialized).toContain('MID_THOUGHT_PIVOT_APPROVED');
  });
});
