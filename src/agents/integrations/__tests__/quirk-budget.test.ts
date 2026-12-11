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
  quirkEvents,
  recordQuirk,
  recordQuirkOutcome,
  takeQuirks,
  type QuirkOutcome,
} from '../../../services/session/quirk-log.js';
import {
  createQuirkBudgetLedger,
  quirkBudgetEnabled,
  QuirkBudgetLedger,
  type AdjacentSoundKind,
  type CategoryResonanceState,
  type QuirkBudgetDecision,
  type QuirkBudgetRequest,
  type QuirkBudgetSeed,
  type QuirkBudgetSnapshot,
  type QuirkCategory,
  type QuirkRejectionReason,
  type ResonanceSignalName,
} from '../quirk-budget.js';

type QuirkDecisionReason = QuirkBudgetDecision['reason'];

const MAX_VOCAL_QUIRKS_PER_CALL = 2;
const VOCAL_QUIRK_GAP_MS = 8 * 60 * 1_000;
const STACK_WINDOW_MS = 3_000;
const YAWN_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1_000;
const MUTE_DURATION_MS = 90 * 24 * 60 * 60 * 1_000;
const RESONANCE_EMA_ALPHA = 0.3;
const RESONANCE_MULTIPLIER_MIN = 0.0;
const RESONANCE_MULTIPLIER_MAX = 1.25;
const RESONANCE_MUTE_THRESHOLD = -2.0;
const RESONANCE_SIGNAL_WEIGHTS: Readonly<Record<ResonanceSignalName, number>> = {
  laughed: 1.0,
  mentioned: 0.5,
  neutral: 0.0,
  cut_off: -2.0,
  muted: -2.0,
};
import type { PlayfulGateSnapshot } from '../quirk-gate.js';

const ENV_ON = { QUIRK_BUDGET_V1: 'on' } as const;
const ENV_OFF = { QUIRK_BUDGET_V1: 'off' } as const;

const OPEN_SNAPSHOT: PlayfulGateSnapshot = {
  state: 'none',
  suppressPlayfulSounds: false,
  suppressCelebrations: false,
  heavyCallSticky: false,
  sessionPlayfulness: 'unfiltered',
  audienceScope: 'solo_verified_owner',
};

const T0 = 1_700_000_000_000;

afterEach(() => {
  logCalls.length = 0;
  takeQuirks('sess-flag-off');
  takeQuirks('sess-flag-on');
  takeQuirks('sess-obj');
});

describe('quirk-budget: Flag-Off Byte-Identical Parity', () => {
  it('fails closed with reason="disabled" when QUIRK_BUDGET_V1 is off or unset', () => {
    expect(quirkBudgetEnabled(ENV_OFF)).toBe(false);
    expect(quirkBudgetEnabled({})).toBe(false);
    expect(quirkBudgetEnabled(ENV_ON)).toBe(true);

    const ledger = createQuirkBudgetLedger();
    const req: QuirkBudgetRequest = {
      category: 'hum',
      now: T0,
      snapshot: OPEN_SNAPSHOT,
      env: ENV_OFF,
    };
    const decision: QuirkBudgetDecision = ledger.tryAcquire(req);
    expect(decision).toEqual({ allowed: false, reason: 'disabled', probabilityMultiplier: 0 });
    expect(logCalls).toHaveLength(0);

    // Turning the flag on afterwards sees an unconsumed call budget.
    expect(ledger.tryAcquire({ ...req, env: ENV_ON }).allowed).toBe(true);
  });

  it('recordQuirkOutcome is a byte-identical no-op when QUIRK_BUDGET_V1=off and records when on', () => {
    const awareOff = { QUIRK_AWARENESS: 'on', QUIRK_BUDGET_V1: 'off' } as const;
    const awareOn = { QUIRK_AWARENESS: 'on', QUIRK_BUDGET_V1: 'on' } as const;

    recordQuirk('sess-flag-off', { kind: 'yawn', source: 'clip' }, awareOff);
    const before = JSON.stringify(quirkEvents('sess-flag-off'));
    expect(recordQuirkOutcome('sess-flag-off', 'yawn', 'laughed', awareOff)).toBe(false);
    expect(JSON.stringify(quirkEvents('sess-flag-off'))).toBe(before);

    recordQuirk('sess-flag-on', { kind: 'hum', source: 'clip' }, awareOn);
    const outcomes: readonly QuirkOutcome[] = [
      'laughed',
      'mentioned',
      'neutral',
      'cut_off',
      'muted',
    ];
    for (const outcome of outcomes) {
      expect(recordQuirkOutcome('sess-flag-on', 'hum', outcome, awareOn)).toBe(true);
      expect(quirkEvents('sess-flag-on')[0]?.outcome).toBe(outcome);
    }

    // Supports session object extraction without exposing or requiring PII.
    recordQuirk('sess-obj', { kind: 'whistle', source: 'clip' }, awareOn);
    expect(
      recordQuirkOutcome(
        { userData: { services: { sessionId: 'sess-obj' } } },
        'whistle',
        'mentioned',
        awareOn
      )
    ).toBe(true);
    expect(quirkEvents('sess-obj')[0]?.outcome).toBe('mentioned');
    expect(quirkEvents('sess-obj')[0]?.landed).toBe('mentioned');
  });
});

describe('quirk-budget: Adversarial Mutations 1 & 2 — Gate & Suppression Enforcement', () => {
  it('blocks non-none states and suppression flags with reason="gate_blocked" without consuming cap', () => {
    const ledger = new QuirkBudgetLedger();
    const blockedSnapshots: ReadonlyArray<PlayfulGateSnapshot | null | undefined> = [
      undefined,
      null,
      { ...OPEN_SNAPSHOT, state: 'watch' },
      { ...OPEN_SNAPSHOT, state: 'active' },
      { ...OPEN_SNAPSHOT, state: 'deescalating' },
      { ...OPEN_SNAPSHOT, state: 'unknown' },
      { ...OPEN_SNAPSHOT, suppressPlayfulSounds: true },
      { ...OPEN_SNAPSHOT, suppressCelebrations: true },
      { ...OPEN_SNAPSHOT, heavyCallSticky: true },
      { ...OPEN_SNAPSHOT, sessionPlayfulness: 'quiet' },
    ];

    for (const snapshot of blockedSnapshots) {
      const res = ledger.tryAcquire({
        category: 'hum',
        now: T0,
        snapshot,
        env: ENV_ON,
      });
      const expectedReason: QuirkRejectionReason = 'gate_blocked';
      expect(res).toEqual({ allowed: false, reason: expectedReason, probabilityMultiplier: 0 });
    }

    // None of the blocked attempts consumed budget.
    expect(
      ledger.tryAcquire({ category: 'hum', now: T0, snapshot: OPEN_SNAPSHOT, env: ENV_ON }).reason
    ).toBe('ok');
  });
});

describe('quirk-budget: Adversarial Mutation 3 — Hard Scarcity & Anti-Stacking Boundaries', () => {
  it('enforces 8-minute gap (7m59.999s blocked, 8m00s allowed) and max 2 quirks/call even at max EMA', () => {
    expect(MAX_VOCAL_QUIRKS_PER_CALL).toBe(2);
    expect(VOCAL_QUIRK_GAP_MS).toBe(480_000);

    const ledger = createQuirkBudgetLedger();
    // Boost Resonance EMA to its ceiling before attempting quirks.
    for (let i = 0; i < 12; i += 1) {
      ledger.recordResonance('hum', 'laughed', T0 - 10_000 + i);
    }
    expect(ledger.getProbabilityMultiplier('hum', T0)).toBeLessThanOrEqual(
      RESONANCE_MULTIPLIER_MAX
    );
    expect(ledger.getProbabilityMultiplier('hum', T0)).toBeGreaterThan(1.0);

    // 1st quirk allowed.
    const first = ledger.tryAcquire({
      category: 'hum',
      now: T0,
      snapshot: OPEN_SNAPSHOT,
      env: ENV_ON,
    });
    expect(first.allowed).toBe(true);
    expect(first.reason).toBe('ok');

    // 7m59.999s later -> rejected with cooldown (does not consume 2nd slot).
    const tooSoon = ledger.tryAcquire({
      category: 'whistle',
      now: T0 + VOCAL_QUIRK_GAP_MS - 1,
      snapshot: OPEN_SNAPSHOT,
      env: ENV_ON,
    });
    expect(tooSoon.allowed).toBe(false);
    expect(tooSoon.reason).toBe('cooldown');

    // Exactly 8m00s later -> 2nd quirk allowed.
    const second = ledger.tryAcquire({
      category: 'whistle',
      now: T0 + VOCAL_QUIRK_GAP_MS,
      snapshot: OPEN_SNAPSHOT,
      env: ENV_ON,
    });
    expect(second.allowed).toBe(true);
    expect(second.reason).toBe('ok');

    // 3rd quirk 16m00s later -> ALWAYS rejected with cap, even with high Resonance EMA!
    const third = ledger.tryAcquire({
      category: 'hum',
      now: T0 + VOCAL_QUIRK_GAP_MS * 2,
      snapshot: OPEN_SNAPSHOT,
      env: ENV_ON,
    });
    expect(third.allowed).toBe(false);
    expect(third.reason).toBe('cap');
  });

  it('enforces 3,000ms anti-stacking window (2,999ms blocked, 3,000ms allowed) across earcon/backchannel/haptic', () => {
    expect(STACK_WINDOW_MS).toBe(3_000);
    const kinds: readonly AdjacentSoundKind[] = ['earcon', 'backchannel', 'haptic'];

    for (const kind of kinds) {
      const ledger = createQuirkBudgetLedger();
      ledger.recordAdjacentEvent(kind, T0);
      const blocked = ledger.evaluate({
        category: 'laugh',
        now: T0 + STACK_WINDOW_MS - 1,
        snapshot: OPEN_SNAPSHOT,
        env: ENV_ON,
      });
      expect(blocked.allowed).toBe(false);
      expect(blocked.reason).toBe('stack_window');

      const allowed = ledger.evaluate({
        category: 'laugh',
        now: T0 + STACK_WINDOW_MS,
        snapshot: OPEN_SNAPSHOT,
        env: ENV_ON,
      });
      expect(allowed.allowed).toBe(true);
      expect(allowed.reason).toBe('ok');
    }

    // Also honors external `lastAdjacentEventAt` on the request.
    const ledger = createQuirkBudgetLedger();
    expect(
      ledger.evaluate({
        category: 'content_sigh',
        now: T0 + 2_999,
        lastAdjacentEventAt: T0,
        snapshot: OPEN_SNAPSHOT,
        env: ENV_ON,
      }).reason
    ).toBe('stack_window');
  });

  it('enforces max 1 yawn per 7 days across calls via zero-PII export/seed', () => {
    expect(YAWN_COOLDOWN_MS).toBe(7 * 24 * 60 * 60 * 1_000);

    const call1 = createQuirkBudgetLedger();
    expect(
      call1.tryAcquire({ category: 'yawn', now: T0, snapshot: OPEN_SNAPSHOT, env: ENV_ON }).reason
    ).toBe('ok');

    const persisted: QuirkBudgetSnapshot = call1.exportState();
    const seed: QuirkBudgetSeed = persisted;
    const call2 = createQuirkBudgetLedger(seed);

    const before7d = call2.tryAcquire({
      category: 'yawn',
      now: T0 + YAWN_COOLDOWN_MS - 1,
      snapshot: OPEN_SNAPSHOT,
      env: ENV_ON,
    });
    expect(before7d.allowed).toBe(false);
    expect(before7d.reason).toBe('yawn_cap');

    // Non-yawn category is unaffected by the 7-day yawn cap.
    expect(
      call2.evaluate({
        category: 'hum',
        now: T0 + YAWN_COOLDOWN_MS - 1,
        snapshot: OPEN_SNAPSHOT,
        env: ENV_ON,
      }).reason
    ).toBe('ok');

    // Exactly 7 days later -> yawn is allowed again.
    expect(
      call2.tryAcquire({
        category: 'yawn',
        now: T0 + YAWN_COOLDOWN_MS,
        snapshot: OPEN_SNAPSHOT,
        env: ENV_ON,
      }).reason
    ).toBe('ok');
  });
});

describe('quirk-budget: Adversarial Mutation 4 — Spoken Override, 90-Day Mute & Zero-PII Proof', () => {
  it('locks the call to quiet on spoken override and never leaks transcript PII to state or logs', () => {
    const sentinel = 'CALLER_SECRET_SSN_8842_JOHN_DOE';
    const ledger = createQuirkBudgetLedger();

    const matched = ledger.applySpokenUtterance(`${sentinel} serious mode today please`);
    expect(matched).toBe('quiet');
    expect(ledger.isQuietLocked()).toBe(true);

    // Subsequent quirk attempts are blocked even when caller snapshot says "unfiltered".
    const decision = ledger.tryAcquire({
      category: 'comedic_beat',
      now: T0,
      snapshot: OPEN_SNAPSHOT,
      env: ENV_ON,
    });
    expect(decision).toEqual({ allowed: false, reason: 'gate_blocked', probabilityMultiplier: 0 });

    // Zero-PII proof across both exported state and all structured log emissions.
    const serializedState = JSON.stringify(ledger.exportState());
    const serializedLogs = JSON.stringify(logCalls);
    expect(serializedState).not.toContain(sentinel);
    expect(serializedState).not.toContain('serious mode');
    expect(serializedLogs).not.toContain(sentinel);
    expect(serializedLogs).not.toContain('serious mode');
  });

  it('computes bounded Resonance EMA [0.0, 1.25] and enforces 90-day category mute on -2.0', () => {
    expect(RESONANCE_EMA_ALPHA).toBe(0.3);
    expect(RESONANCE_MULTIPLIER_MIN).toBe(0.0);
    expect(RESONANCE_MULTIPLIER_MAX).toBe(1.25);
    expect(RESONANCE_MUTE_THRESHOLD).toBe(-2.0);
    expect(MUTE_DURATION_MS).toBe(90 * 24 * 60 * 60 * 1_000);
    expect(RESONANCE_SIGNAL_WEIGHTS.laughed).toBe(1.0);
    expect(RESONANCE_SIGNAL_WEIGHTS.neutral).toBe(0.0);
    expect(RESONANCE_SIGNAL_WEIGHTS.cut_off).toBe(-2.0);
    expect(RESONANCE_SIGNAL_WEIGHTS.muted).toBe(-2.0);

    const ledger = createQuirkBudgetLedger();
    const cat: QuirkCategory = 'whistle';
    const signals: readonly ResonanceSignalName[] = ['laughed', 'neutral'];

    const afterLaugh: CategoryResonanceState = ledger.recordResonance(cat, signals[0], T0);
    expect(afterLaugh.ema).toBeCloseTo(0.3, 6);
    expect(ledger.getProbabilityMultiplier(cat, T0)).toBeCloseTo(1.075, 6);

    const afterNeutral = ledger.recordResonance(cat, signals[1], T0 + 1_000);
    expect(afterNeutral.ema).toBeLessThan(afterLaugh.ema);

    // Barge-in / explicit stop (-2.0) triggers a 90-day mute for that category only.
    const afterCutOff = ledger.recordResonance(cat, 'cut_off', T0 + 2_000);
    expect(afterCutOff.mutedUntil).toBe(T0 + 2_000 + MUTE_DURATION_MS);
    expect(ledger.isCategoryMuted(cat, T0 + 2_000 + MUTE_DURATION_MS - 1)).toBe(true);
    expect(ledger.getProbabilityMultiplier(cat, T0 + 2_000 + MUTE_DURATION_MS - 1)).toBe(0.0);

    const blocked: QuirkDecisionReason = ledger.evaluate({
      category: cat,
      now: T0 + 2_000 + MUTE_DURATION_MS - 1,
      snapshot: OPEN_SNAPSHOT,
      env: ENV_ON,
    }).reason;
    expect(blocked).toBe('muted');

    // Other categories remain unmuted.
    expect(ledger.isCategoryMuted('hum', T0 + 2_000)).toBe(false);

    // After 90 days, the mute expires.
    expect(ledger.isCategoryMuted(cat, T0 + 2_000 + MUTE_DURATION_MS)).toBe(false);
    expect(
      ledger.evaluate({
        category: cat,
        now: T0 + 2_000 + MUTE_DURATION_MS,
        snapshot: OPEN_SNAPSHOT,
        env: ENV_ON,
      }).reason
    ).toBe('ok');
  });

  it('maintains strict per-instance isolation with zero shared module-level state', () => {
    const a = createQuirkBudgetLedger();
    const b = createQuirkBudgetLedger();

    a.applySpokenUtterance('no jokes today');
    a.recordResonance('hum', 'muted', T0);
    a.tryAcquire({ category: 'whistle', now: T0, snapshot: OPEN_SNAPSHOT, env: ENV_ON });

    expect(a.isQuietLocked()).toBe(true);
    expect(b.isQuietLocked()).toBe(false);
    expect(b.isCategoryMuted('hum', T0)).toBe(false);
    expect(
      b.tryAcquire({ category: 'hum', now: T0, snapshot: OPEN_SNAPSHOT, env: ENV_ON }).reason
    ).toBe('ok');
  });
});
