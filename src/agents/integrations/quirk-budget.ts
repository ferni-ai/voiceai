/**
 * Unified per-call quirk scarcity budget and zero-PII Resonance EMA learner.
 *
 * Instance-scoped (zero module-level mutable state) and gated behind
 * `QUIRK_BUDGET_V1` (default `'off'`). Hard scarcity caps always outrank the
 * Resonance EMA probability multiplier (`[0.0, 1.25]`), and an explicit stop or
 * barge-in (`-2.0`) mutes that category for 90 days.
 *
 * @module agents/integrations/quirk-budget
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

import {
  detectSpokenPlayfulnessOverride,
  quirksAllowed,
  type PlayfulGateSnapshot,
  type PlayfulnessLevel,
  type QuirkGateOptions,
} from './quirk-gate.js';

const log = createLogger({ module: 'QuirkBudget' });

export const MAX_VOCAL_QUIRKS_PER_CALL = 2;
export const VOCAL_QUIRK_GAP_MS = 8 * 60 * 1_000;
export const STACK_WINDOW_MS = 3_000;
export const YAWN_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1_000;
export const MUTE_DURATION_MS = 90 * 24 * 60 * 60 * 1_000;

export const RESONANCE_EMA_ALPHA = 0.3;
export const RESONANCE_MULTIPLIER_MIN = 0.0;
export const RESONANCE_MULTIPLIER_MAX = 1.25;
export const RESONANCE_MUTE_THRESHOLD = -2.0;

export type QuirkCategory =
  | 'snore'
  | 'whistle'
  | 'hum'
  | 'yawn'
  | 'laugh'
  | 'surprised'
  | 'content_sigh'
  | 'comedic_beat'
  | 'inside_joke'
  | 'ambient_wink'
  | 'motif';

export type AdjacentSoundKind = 'earcon' | 'backchannel' | 'haptic';

export type QuirkRejectionReason =
  'disabled' | 'gate_blocked' | 'cap' | 'cooldown' | 'stack_window' | 'yawn_cap' | 'muted';

export type QuirkDecisionReason = 'ok' | QuirkRejectionReason;

export interface QuirkBudgetDecision {
  readonly allowed: boolean;
  readonly reason: QuirkDecisionReason;
  readonly probabilityMultiplier: number;
}

export interface QuirkBudgetRequest {
  readonly category: QuirkCategory;
  readonly now: number;
  readonly snapshot: PlayfulGateSnapshot | null | undefined;
  readonly gateOptions?: QuirkGateOptions;
  /** Optional external timestamp (ms) of the most recent earcon/backchannel/haptic. */
  readonly lastAdjacentEventAt?: number;
  readonly env?: Env;
}

export type ResonanceSignalName = 'laughed' | 'mentioned' | 'neutral' | 'cut_off' | 'muted';

export const RESONANCE_SIGNAL_WEIGHTS: Readonly<Record<ResonanceSignalName, number>> = {
  laughed: 1.0,
  mentioned: 0.5,
  neutral: 0.0,
  cut_off: -2.0,
  muted: -2.0,
};

export interface CategoryResonanceState {
  readonly ema: number;
  readonly samples: number;
  readonly mutedUntil: number | null;
}

export interface QuirkBudgetSeed {
  readonly lastYawnAt?: number | null;
  readonly categories?: Readonly<Partial<Record<QuirkCategory, CategoryResonanceState>>>;
}

export interface QuirkBudgetSnapshot {
  readonly lastYawnAt: number | null;
  readonly categories: Readonly<Partial<Record<QuirkCategory, CategoryResonanceState>>>;
}

export function quirkBudgetEnabled(env: Env = process.env): boolean {
  return flagOn('QUIRK_BUDGET_V1', env);
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function multiplierFromEma(ema: number): number {
  return clamp(1.0 + 0.25 * ema, RESONANCE_MULTIPLIER_MIN, RESONANCE_MULTIPLIER_MAX);
}

/**
 * Per-call quirk scarcity budget and per-category Resonance EMA tracker.
 * Holds zero caller transcript text.
 */
export class QuirkBudgetLedger {
  private vocalQuirksThisCall = 0;
  private lastVocalQuirkAt: number | null = null;
  private lastAdjacentEventAt: number | null = null;
  private lastYawnAt: number | null;
  private sessionQuietLocked = false;
  private readonly resonance = new Map<QuirkCategory, CategoryResonanceState>();

  constructor(seed: QuirkBudgetSeed = {}) {
    this.lastYawnAt = seed.lastYawnAt ?? null;
    if (seed.categories) {
      for (const [category, state] of Object.entries(seed.categories)) {
        if (state !== undefined) this.resonance.set(category as QuirkCategory, { ...state });
      }
    }
  }

  /** Record an earcon, backchannel, or haptic timestamp for anti-stacking checks. */
  recordAdjacentEvent(kind: AdjacentSoundKind, at: number): void {
    if (!Number.isFinite(at)) return;
    if (this.lastAdjacentEventAt === null || at > this.lastAdjacentEventAt) {
      this.lastAdjacentEventAt = at;
    }
    log.debug({ adjacentKind: kind }, 'QUIRK_ADJACENT_EVENT');
  }

  /** Lock the call to `'quiet'` on a spoken quiet override without storing/logging utterance text. */
  applySpokenUtterance(utterance: string | null | undefined): PlayfulnessLevel | null {
    const override = detectSpokenPlayfulnessOverride(utterance);
    if (override === 'quiet') {
      this.sessionQuietLocked = true;
      log.info({ sessionPlayfulness: 'quiet' }, 'QUIRK_SPOKEN_QUIET_LOCK');
    }
    return override;
  }

  isQuietLocked(): boolean {
    return this.sessionQuietLocked;
  }

  /** Current probability multiplier for `category` in `[0.0, 1.25]` (`0.0` while muted). */
  getProbabilityMultiplier(category: QuirkCategory, now: number): number {
    const state = this.resonance.get(category);
    if (!state) return 1.0;
    if (state.mutedUntil !== null && now < state.mutedUntil) return 0.0;
    return multiplierFromEma(state.ema);
  }

  isCategoryMuted(category: QuirkCategory, now: number): boolean {
    const state = this.resonance.get(category);
    return state !== undefined && state.mutedUntil !== null && now < state.mutedUntil;
  }

  /**
   * Update the per-category Resonance EMA (`+1.0` laugh, `0.0` neutral, `-2.0`
   * barge-in or explicit stop -> 90-day mute).
   */
  recordResonance(
    category: QuirkCategory,
    signal: ResonanceSignalName | number,
    now: number
  ): CategoryResonanceState {
    const weight = typeof signal === 'number' ? signal : RESONANCE_SIGNAL_WEIGHTS[signal];
    const prev = this.resonance.get(category) ?? { ema: 0.0, samples: 0, mutedUntil: null };
    const nextEma =
      prev.samples === 0
        ? RESONANCE_EMA_ALPHA * weight
        : (1 - RESONANCE_EMA_ALPHA) * prev.ema + RESONANCE_EMA_ALPHA * weight;
    const mutedUntil =
      weight <= RESONANCE_MUTE_THRESHOLD
        ? now + MUTE_DURATION_MS
        : prev.mutedUntil !== null && now < prev.mutedUntil
          ? prev.mutedUntil
          : null;
    const next: CategoryResonanceState = {
      ema: clamp(nextEma, -2.0, 1.0),
      samples: prev.samples + 1,
      mutedUntil,
    };
    this.resonance.set(category, next);
    log.info(
      {
        category,
        signalWeight: weight,
        samples: next.samples,
        muted: mutedUntil !== null && now < mutedUntil,
        probabilityMultiplier: this.getProbabilityMultiplier(category, now),
      },
      'QUIRK_RESONANCE_UPDATED'
    );
    return next;
  }

  private checkHardCaps(req: QuirkBudgetRequest): QuirkRejectionReason | null {
    if (this.vocalQuirksThisCall >= MAX_VOCAL_QUIRKS_PER_CALL) return 'cap';
    if (this.lastVocalQuirkAt !== null && req.now - this.lastVocalQuirkAt < VOCAL_QUIRK_GAP_MS) {
      return 'cooldown';
    }
    const latestAdjacent = Math.max(
      this.lastAdjacentEventAt ?? -Infinity,
      req.lastAdjacentEventAt ?? -Infinity
    );
    if (latestAdjacent > -Infinity && req.now - latestAdjacent < STACK_WINDOW_MS) {
      return 'stack_window';
    }
    if (
      req.category === 'yawn' &&
      this.lastYawnAt !== null &&
      req.now - this.lastYawnAt < YAWN_COOLDOWN_MS
    ) {
      return 'yawn_cap';
    }
    return null;
  }

  /** Pure evaluation of all gates and hard caps without consuming budget. */
  evaluate(req: QuirkBudgetRequest): QuirkBudgetDecision {
    if (!quirkBudgetEnabled(req.env ?? process.env)) {
      return { allowed: false, reason: 'disabled', probabilityMultiplier: 0 };
    }
    const effectiveSnapshot: PlayfulGateSnapshot | null | undefined =
      this.sessionQuietLocked && req.snapshot
        ? { ...req.snapshot, sessionPlayfulness: 'quiet' }
        : req.snapshot;
    if (!quirksAllowed(effectiveSnapshot, req.gateOptions)) {
      return { allowed: false, reason: 'gate_blocked', probabilityMultiplier: 0 };
    }
    if (this.isCategoryMuted(req.category, req.now)) {
      return { allowed: false, reason: 'muted', probabilityMultiplier: 0 };
    }

    const mult = this.getProbabilityMultiplier(req.category, req.now);
    const capRejection = this.checkHardCaps(req);
    if (capRejection !== null) {
      return { allowed: false, reason: capRejection, probabilityMultiplier: mult };
    }
    return { allowed: true, reason: 'ok', probabilityMultiplier: mult };
  }

  /** Atomically evaluate and consume a vocal quirk slot when permitted. */
  tryAcquire(req: QuirkBudgetRequest): QuirkBudgetDecision {
    const decision = this.evaluate(req);
    if (!decision.allowed) {
      if (decision.reason !== 'disabled') {
        log.debug(
          { category: req.category, allowed: false, reason: decision.reason },
          'QUIRK_BUDGET_REJECTED'
        );
      }
      return decision;
    }
    this.vocalQuirksThisCall += 1;
    this.lastVocalQuirkAt = req.now;
    if (req.category === 'yawn') this.lastYawnAt = req.now;
    log.info(
      {
        category: req.category,
        allowed: true,
        reason: decision.reason,
        vocalQuirksThisCall: this.vocalQuirksThisCall,
        probabilityMultiplier: decision.probabilityMultiplier,
      },
      'QUIRK_BUDGET_ACQUIRED'
    );
    return decision;
  }

  /** Export zero-PII state suitable for caller-scoped persistence adapters. */
  exportState(): QuirkBudgetSnapshot {
    const categories: Partial<Record<QuirkCategory, CategoryResonanceState>> = {};
    for (const [category, state] of this.resonance.entries()) {
      categories[category] = { ...state };
    }
    return { lastYawnAt: this.lastYawnAt, categories };
  }
}

export function createQuirkBudgetLedger(seed: QuirkBudgetSeed = {}): QuirkBudgetLedger {
  return new QuirkBudgetLedger(seed);
}
