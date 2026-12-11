/**
 * Playful relational friction (`DEVILS_ADVOCATE_MODE`, default `'off'`):
 * - Voice-triggered "Roast My Plan / Devil's Advocate" (2-min TTL, max 3 stress-tests, clean hat-off).
 * - Earned Affectionate Pattern-Tease (rapport >= 8 calls, lively, max 1/call, >= 10 turns post-heavy).
 * - Prosody-Divergence "Tell Me the Unfiltered Version" cue (>= 0.72, max 1 per 4 calls).
 *
 * Instance-scoped (zero module-level mutable state), fail-closed via `quirksAllowed()`, zero PII logged.
 *
 * @module agents/personas/playful-friction
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  applySpokenPlayfulnessOverride,
  DEFAULT_PLAYFULNESS_LEVEL,
  detectSpokenPlayfulnessOverride,
  quirksAllowed,
  type PlayfulGateSnapshot,
  type PlayfulnessLevel,
  type QuirkGateOptions,
} from '../integrations/quirk-gate.js';
import {
  detectRoastExitKind,
  divergenceBucket,
  formatRoastNote,
  isBlockedTeaseValence,
  isDistressUtterance,
  isEstablishedRapport,
  isPlayfulRationalization,
  isRoastTrigger,
  noneDecision,
  patternTeaseDecision,
  resolveDevilsAdvocateLens,
  roastExitDecision,
  unfilteredCueDecision,
  type CanonicalPersonaId,
  type ExpressiveRegisterHint,
  type FrictionKind,
  type FrictionReason,
  type RapportStage,
} from './playful-friction-lenses.js';

const log = createLogger({ module: 'PlayfulFriction' });

export const PLAYFUL_FRICTION_LIMITS = {
  roastTtlMs: 2 * 60 * 1_000,
  roastMaxStressTests: 3,
  establishedRapportCalls: 8,
  patternTeaseMaxPerCall: 1,
  patternTeaseHeavyGapTurns: 10,
  unfilteredDivergenceThreshold: 0.72,
  unfilteredCueCallGap: 4,
} as const;

export interface PlayfulFrictionSeed {
  readonly lastUnfilteredCallNumber?: number | null;
}

export interface PlayfulFrictionInput {
  readonly utterance: string;
  readonly personaId?: string;
  readonly now: number;
  readonly snapshot: PlayfulGateSnapshot | null | undefined;
  readonly callCount?: number;
  readonly rapportStage?: RapportStage;
  readonly callerValence?: string;
  readonly turnsSinceHeavy?: number;
  readonly prosodyTextDivergence?: number;
  readonly currentCallNumber?: number;
  readonly rationalizationDetected?: boolean;
}

export interface PlayfulFrictionDecision {
  readonly kind: FrictionKind;
  readonly reason: FrictionReason;
  readonly active: boolean;
  readonly note: string;
  readonly personaId?: CanonicalPersonaId;
  readonly registerHint?: ExpressiveRegisterHint;
  readonly stressTestIndex?: number;
  readonly expiresAt?: number;
}

export function devilsAdvocateEnabled(env: Env = process.env): boolean {
  return flagOn('DEVILS_ADVOCATE_MODE', env);
}

function effectiveSnapshot(
  snapshot: PlayfulGateSnapshot | null | undefined,
  utterance: string,
  quietLocked: boolean
): PlayfulGateSnapshot | null | undefined {
  if (!snapshot) return snapshot;
  const baseLevel: PlayfulnessLevel = snapshot.sessionPlayfulness ?? DEFAULT_PLAYFULNESS_LEVEL;
  const next = applySpokenPlayfulnessOverride(
    { ...snapshot, sessionPlayfulness: baseLevel },
    utterance
  );
  return quietLocked ? { ...next, sessionPlayfulness: 'quiet' } : next;
}

/** Per-call state machine for Roast Mode, Pattern-Tease, and Unfiltered Version cues. Zero PII. */
export class PlayfulFrictionSession {
  private roastActive = false;
  private roastPersonaId: CanonicalPersonaId = 'ferni';
  private roastExpiresAt = 0;
  private roastStressTests = 0;
  private patternTeasesThisCall = 0;
  private turnsSinceHeavy = Infinity;
  private quietLocked = false;
  private lastUnfilteredCallNumber: number | null;

  constructor(seed: PlayfulFrictionSeed = {}) {
    const s = seed.lastUnfilteredCallNumber;
    this.lastUnfilteredCallNumber = typeof s === 'number' && Number.isFinite(s) ? s : null;
  }

  private clearRoast(): void {
    this.roastActive = false;
    this.roastExpiresAt = 0;
    this.roastStressTests = 0;
  }

  private abortIfActive(fallback: FrictionReason, resetHeavy: boolean): PlayfulFrictionDecision {
    const wasActive = this.roastActive;
    if (resetHeavy) this.turnsSinceHeavy = 0;
    this.clearRoast();
    if (wasActive) log.info({ reason: 'roast_safety_abort' }, 'PLAYFUL_FRICTION_ROAST_ABORTED');
    return noneDecision(wasActive ? 'roast_safety_abort' : fallback);
  }

  /** Record a heavy/careful turn, immediately aborting Roast Mode and resetting heavy spacing. */
  recordHeavyTurn(): void {
    this.abortIfActive('gate_blocked', true);
  }

  isRoastActive(now?: number): boolean {
    return (
      this.roastActive && (now === undefined || (Number.isFinite(now) && now < this.roastExpiresAt))
    );
  }

  exportState() {
    return {
      lastUnfilteredCallNumber: this.lastUnfilteredCallNumber,
      roastActive: this.roastActive,
      patternTeasesThisCall: this.patternTeasesThisCall,
      quietLocked: this.quietLocked,
    } as const;
  }

  private emitRoastStep(personaId: string | undefined, step: number): PlayfulFrictionDecision {
    const lens = resolveDevilsAdvocateLens(personaId);
    const max = PLAYFUL_FRICTION_LIMITS.roastMaxStressTests;
    const isFinal = step >= max;
    if (isFinal) this.clearRoast();
    log.info(
      { personaId: lens.personaId, stressTestIndex: step, completed: isFinal },
      step === 1 ? 'PLAYFUL_FRICTION_ROAST_STARTED' : 'PLAYFUL_FRICTION_ROAST_STEP'
    );
    return {
      kind: 'roast_stress_test',
      reason: isFinal ? 'roast_completed' : 'roast_active',
      active: !isFinal,
      personaId: lens.personaId,
      registerHint: lens.registerHint,
      stressTestIndex: step,
      expiresAt: isFinal ? undefined : this.roastExpiresAt,
      note: formatRoastNote(lens, step, max, isFinal),
    };
  }

  private stepActiveRoast(input: PlayfulFrictionInput): PlayfulFrictionDecision | null {
    if (!Number.isFinite(input.now) || input.now >= this.roastExpiresAt) {
      this.clearRoast();
      log.info({ reason: 'roast_ttl_expired' }, 'PLAYFUL_FRICTION_ROAST_EXPIRED');
      return isRoastTrigger(input.utterance) ? null : noneDecision('roast_ttl_expired');
    }
    const persona = input.personaId ?? this.roastPersonaId;
    if (detectRoastExitKind(input.utterance) === 'calm_exit') {
      const lens = resolveDevilsAdvocateLens(persona);
      this.clearRoast();
      log.info(
        { personaId: lens.personaId, reason: 'roast_caller_exit' },
        'PLAYFUL_FRICTION_ROAST_EXITED'
      );
      return roastExitDecision(lens.personaId);
    }
    this.roastStressTests += 1;
    return this.emitRoastStep(persona, this.roastStressTests);
  }

  private tryUnfilteredCue(input: PlayfulFrictionInput): PlayfulFrictionDecision | null {
    const div = input.prosodyTextDivergence;
    const callNum = input.currentCallNumber ?? input.callCount ?? 1;
    const gapBlocked =
      this.lastUnfilteredCallNumber !== null &&
      callNum - this.lastUnfilteredCallNumber < PLAYFUL_FRICTION_LIMITS.unfilteredCueCallGap;
    if (
      div === undefined ||
      !Number.isFinite(div) ||
      div < PLAYFUL_FRICTION_LIMITS.unfilteredDivergenceThreshold ||
      !input.utterance.trim() ||
      !Number.isFinite(callNum) ||
      callNum < 1 ||
      gapBlocked
    ) {
      return null;
    }
    const lens = resolveDevilsAdvocateLens(input.personaId);
    this.lastUnfilteredCallNumber = callNum;
    log.info(
      { personaId: lens.personaId, divergenceBucket: divergenceBucket(div) },
      'PLAYFUL_FRICTION_UNFILTERED_CUE'
    );
    return unfilteredCueDecision(lens.personaId);
  }

  private tryPatternTease(
    input: PlayfulFrictionInput,
    effective: PlayfulGateSnapshot | null | undefined
  ): PlayfulFrictionDecision | null {
    const lively: QuirkGateOptions = { minPlayfulness: 'lively' };
    const heavyGap =
      input.turnsSinceHeavy !== undefined
        ? Math.min(this.turnsSinceHeavy, input.turnsSinceHeavy)
        : this.turnsSinceHeavy;
    const eligible =
      this.patternTeasesThisCall < PLAYFUL_FRICTION_LIMITS.patternTeaseMaxPerCall &&
      quirksAllowed(effective, lively) &&
      isEstablishedRapport(
        PLAYFUL_FRICTION_LIMITS.establishedRapportCalls,
        input.callCount,
        input.rapportStage
      ) &&
      heavyGap >= PLAYFUL_FRICTION_LIMITS.patternTeaseHeavyGapTurns &&
      (input.rationalizationDetected === true || isPlayfulRationalization(input.utterance));
    if (!eligible) return null;
    const lens = resolveDevilsAdvocateLens(input.personaId);
    this.patternTeasesThisCall += 1;
    log.info({ personaId: lens.personaId }, 'PLAYFUL_FRICTION_PATTERN_TEASE');
    return patternTeaseDecision(lens);
  }

  evaluate(input: PlayfulFrictionInput, env: Env = process.env): PlayfulFrictionDecision {
    if (!devilsAdvocateEnabled(env)) return noneDecision('disabled');
    if (detectSpokenPlayfulnessOverride(input.utterance) === 'quiet') {
      this.quietLocked = true;
      log.info(
        { reason: this.roastActive ? 'roast_safety_abort' : 'quiet_override' },
        'PLAYFUL_FRICTION_QUIET_LOCK'
      );
      return this.abortIfActive('quiet_override', false);
    }

    const effective = effectiveSnapshot(input.snapshot, input.utterance, this.quietLocked);
    const distressed =
      isBlockedTeaseValence(input.callerValence) || isDistressUtterance(input.utterance);
    if (!quirksAllowed(effective) || distressed) {
      const heavy =
        distressed ||
        input.snapshot?.heavyCallSticky === true ||
        Boolean(input.snapshot?.state && input.snapshot.state !== 'none');
      return this.abortIfActive('gate_blocked', heavy);
    }

    if (Number.isFinite(this.turnsSinceHeavy)) this.turnsSinceHeavy += 1;
    if (this.roastActive) {
      const activeDecision = this.stepActiveRoast(input);
      if (activeDecision !== null) return activeDecision;
    }

    if (isRoastTrigger(input.utterance) && Number.isFinite(input.now)) {
      const lens = resolveDevilsAdvocateLens(input.personaId);
      this.roastActive = true;
      this.roastPersonaId = lens.personaId;
      this.roastExpiresAt = input.now + PLAYFUL_FRICTION_LIMITS.roastTtlMs;
      this.roastStressTests = 1;
      return this.emitRoastStep(lens.personaId, 1);
    }
    return (
      this.tryUnfilteredCue(input) ??
      this.tryPatternTease(input, effective) ??
      noneDecision('no_trigger')
    );
  }
}

export function createPlayfulFrictionSession(
  seed: PlayfulFrictionSeed = {}
): PlayfulFrictionSession {
  return new PlayfulFrictionSession(seed);
}
