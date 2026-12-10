/**
 * Gated triggers for Seth's already-rendered `VOICED_TAKES.surprised` and
 * `VOICED_TAKES['content-sigh']` clips, plus a one-shot `postLaughWarmth`
 * window tracker (`<= 2,000 ms` after a laugh clip with sustained caller
 * laughter `> 1.0 s`).
 *
 * Pure and instance-scoped: zero module-level mutable state, zero safety-lane
 * imports, zero transcript PII in logs, and fail-closed on missing or
 * non-baseline `PlayfulGateSnapshot` via `quirksAllowed()`.
 *
 * @module agents/integrations/voiced-reaction-triggers
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

import { quirkBudgetEnabled, type QuirkBudgetLedger } from './quirk-budget.js';
import {
  applySpokenPlayfulnessOverride,
  quirksAllowed,
  type PlayfulGateSnapshot,
} from './quirk-gate.js';

const log = createLogger({ module: 'VoicedReactionTriggers' });

const PITCH_JUMP_MIN_ST = 3.5;
const POST_LAUGH_WARMTH_WINDOW_MS = 2_000;
const MIN_SUSTAINED_LAUGH_MS = 1_000;

/** Strictly positive/bright caller valences eligible for `surprised`. */
const BRIGHT_VALENCES: ReadonlySet<string> = new Set([
  'bright',
  'positive',
  'happy',
  'joyful',
  'excited',
  'amused',
  'delighted',
]);

/** Tense, distressed, or heavy valences that must always block both triggers. */
const BLOCKED_VALENCES: ReadonlySet<string> = new Set([
  'tense',
  'distressed',
  'sad',
  'hurt',
  'anxious',
  'fearful',
  'scared',
  'angry',
  'grief',
  'heavy',
  'negative',
  'panicked',
  'stressed',
  'overwhelmed',
]);

/** Heavy or tense phrasing that disqualifies a completion utterance from `content-sigh`. */
const DISTRESS_PHRASES =
  /\b(?:terrible|awful|horrible|scared|worried|panick\w*|stressed|overwhelmed|crying|sad|hurt|angry|exhausted|give\s+up|hopeless|can'?t\s+take|not\s+okay|not\s+fine)\b/i;

/** Relaxed completion cues paired with a caller relief exhale for `content-sigh`. */
const RELAXED_COMPLETION_PATTERNS: readonly RegExp[] = [
  /\b(?:whew|phew)\b/i,
  /\b(?:what\s+a|such\s+a|that'?s\s+a|huge|big)\s+relief\b/i,
  /\b(?:finally|all)\s+(?:done|finished|wrapped\s+up|set|settled|sorted|over\s+with)\b/i,
  /\b(?:glad|so\s+glad|relieved|good)\s+(?:that'?s|it'?s|we'?re|i'?m)\s+(?:done|over|finished|settled|all\s+set|through)\b/i,
  /\bweight\s+off\s+(?:my|our)\s+(?:shoulders|chest|mind)\b/i,
  /\b(?:feels?\s+(?:so\s+)?good|nice)\s+to\s+(?:be\s+done|have\s+that\s+(?:done|behind\s+me|finished))\b/i,
  /\b(?:we|i)\s+(?:did\s+it|made\s+it|got\s+it\s+done|pulled\s+it\s+off)\b/i,
  /\bthat\s+went\s+(?:really\s+|so\s+)?well\b/i,
];

type VoicedReactionCategory = 'surprised' | 'content-sigh';

interface SurprisedSignal {
  /** Caller turn median pitch relative to baseline in semitones (`>= +3.5 st` required). */
  readonly pitchRelSt?: number;
  /** Caller valence label (must be bright/positive; tense/distressed/neutral/missing blocks). */
  readonly valence?: string;
  /** Explicit tension flag; always blocks `surprised` when true. */
  readonly tense?: boolean;
  /** Explicit distress flag; always blocks `surprised` when true. */
  readonly distressed?: boolean;
}

interface ContentSighSignal {
  /** Paralinguistic relief exhale detected on the caller's audio. */
  readonly reliefExhale?: boolean;
  /** Caller valence label (blocked when tense/distressed/heavy). */
  readonly valence?: string;
  /** Pre-classified relaxed completion cue when available upstream. */
  readonly relaxedCompletion?: boolean;
  /** Optional caller utterance matched locally for relaxed completion cues; never logged. */
  readonly utterance?: string;
}

export interface VoicedReactionInput {
  readonly at: number;
  readonly snapshot: PlayfulGateSnapshot | null | undefined;
  readonly surprised?: SurprisedSignal;
  readonly contentSigh?: ContentSighSignal;
  readonly budget?: QuirkBudgetLedger;
  readonly lastAdjacentEventAt?: number;
  readonly env?: Env;
}

export interface VoicedReactionDecision {
  readonly trigger: VoicedReactionCategory | null;
  readonly reason:
    'ok' | 'flag_off' | 'gate_blocked' | 'no_match' | 'tense_or_distressed' | 'budget_blocked';
  readonly budgetCategory?: 'surprised' | 'content_sigh';
}

export interface LaughClipRecord {
  readonly at: number;
  /** Sustained caller laughter duration in milliseconds (`> 1,000 ms` required). */
  readonly callerLaughDurationMs: number;
  readonly snapshot: PlayfulGateSnapshot | null | undefined;
  readonly env?: Env;
}

export interface PostLaughWarmthConsumeInput {
  readonly at: number;
  readonly snapshot: PlayfulGateSnapshot | null | undefined;
  readonly env?: Env;
}

export function voicedReactionTriggersEnabled(env: Env = process.env): boolean {
  return flagOn('VOICED_REACTION_TRIGGERS', env);
}

function normalizeValence(valence: string | undefined): string {
  return typeof valence === 'string' ? valence.trim().toLowerCase() : '';
}

function isBrightValence(valence: string | undefined): boolean {
  return BRIGHT_VALENCES.has(normalizeValence(valence));
}

function isBlockedValence(valence: string | undefined): boolean {
  return BLOCKED_VALENCES.has(normalizeValence(valence));
}

function hasRelaxedCompletionCue(utterance: string | undefined): boolean {
  if (!utterance) return false;
  const trimmed = utterance.trim();
  if (!trimmed || DISTRESS_PHRASES.test(trimmed)) return false;
  for (const pattern of RELAXED_COMPLETION_PATTERNS) {
    if (pattern.test(trimmed)) return true;
  }
  return false;
}

function checkBudget(category: 'surprised' | 'content_sigh', input: VoicedReactionInput): boolean {
  const env = input.env ?? process.env;
  if (!input.budget || !quirkBudgetEnabled(env)) return true;
  const decision = input.budget.evaluate({
    category,
    now: input.at,
    snapshot: input.snapshot,
    lastAdjacentEventAt: input.lastAdjacentEventAt,
    env,
  });
  return decision.allowed;
}

function evaluateSurprised(
  s: SurprisedSignal,
  input: VoicedReactionInput
): VoicedReactionDecision | null {
  const pitch = s.pitchRelSt;
  const isPitchJump =
    typeof pitch === 'number' && Number.isFinite(pitch) && pitch >= PITCH_JUMP_MIN_ST;
  if (s.tense === true || s.distressed === true || isBlockedValence(s.valence)) {
    if (isPitchJump) {
      log.debug(
        {
          category: 'surprised',
          reason: 'tense_or_distressed',
          pitchRelSt: Math.round(pitch * 10) / 10,
        },
        'VOICED_REACTION_BLOCKED'
      );
    }
    return { trigger: null, reason: 'tense_or_distressed' };
  }
  if (!isPitchJump || !isBrightValence(s.valence)) return null;
  if (!checkBudget('surprised', input)) {
    log.debug({ category: 'surprised', reason: 'budget_blocked' }, 'VOICED_REACTION_BLOCKED');
    return { trigger: null, reason: 'budget_blocked', budgetCategory: 'surprised' };
  }
  log.debug(
    { category: 'surprised', pitchRelSt: Math.round(pitch * 10) / 10 },
    'VOICED_REACTION_MATCHED'
  );
  return { trigger: 'surprised', reason: 'ok', budgetCategory: 'surprised' };
}

function evaluateContentSigh(
  c: ContentSighSignal,
  input: VoicedReactionInput
): VoicedReactionDecision | null {
  if (isBlockedValence(c.valence)) {
    return { trigger: null, reason: 'tense_or_distressed' };
  }
  const completed = c.relaxedCompletion === true || hasRelaxedCompletionCue(c.utterance);
  if (c.reliefExhale !== true || !completed) return null;
  if (!checkBudget('content_sigh', input)) {
    log.debug({ category: 'content-sigh', reason: 'budget_blocked' }, 'VOICED_REACTION_BLOCKED');
    return { trigger: null, reason: 'budget_blocked', budgetCategory: 'content_sigh' };
  }
  log.debug({ category: 'content-sigh' }, 'VOICED_REACTION_MATCHED');
  return { trigger: 'content-sigh', reason: 'ok', budgetCategory: 'content_sigh' };
}

/**
 * Pure, non-consuming evaluation of `surprised` and `content-sigh` triggers.
 * Fail-closed when `VOICED_REACTION_TRIGGERS` is off, `quirksAllowed()` blocks,
 * valence is tense/distressed, or `QuirkBudgetLedger` rejects.
 */
export function evaluateVoicedReaction(input: VoicedReactionInput): VoicedReactionDecision {
  const env = input.env ?? process.env;
  if (!voicedReactionTriggersEnabled(env)) {
    return { trigger: null, reason: 'flag_off' };
  }
  const snapshot =
    input.snapshot && input.contentSigh?.utterance
      ? applySpokenPlayfulnessOverride(input.snapshot, input.contentSigh.utterance)
      : input.snapshot;
  if (!quirksAllowed(snapshot)) {
    return { trigger: null, reason: 'gate_blocked' };
  }
  const effectiveInput: VoicedReactionInput = { ...input, snapshot };

  if (input.surprised !== undefined) {
    const decision = evaluateSurprised(input.surprised, effectiveInput);
    if (decision !== null) return decision;
  }

  if (input.contentSigh !== undefined) {
    const decision = evaluateContentSigh(input.contentSigh, effectiveInput);
    if (decision !== null) return decision;
  }

  return { trigger: null, reason: 'no_match' };
}

/**
 * Instance-scoped, strictly one-shot `postLaughWarmth` window tracker.
 * Arms only after a laugh clip paired with sustained caller laughter (`> 1.0 s`)
 * and expires after `2,000 ms` or immediately on first consume.
 */
export class PostLaughWarmthTracker {
  private armedAt: number | null = null;
  private armedUntil: number | null = null;

  recordLaughClip(input: LaughClipRecord): boolean {
    const env = input.env ?? process.env;
    if (!voicedReactionTriggersEnabled(env)) return false;
    if (!quirksAllowed(input.snapshot)) {
      this.clear();
      return false;
    }
    if (
      !Number.isFinite(input.at) ||
      !Number.isFinite(input.callerLaughDurationMs) ||
      input.callerLaughDurationMs <= MIN_SUSTAINED_LAUGH_MS
    ) {
      return false;
    }
    this.armedAt = input.at;
    this.armedUntil = input.at + POST_LAUGH_WARMTH_WINDOW_MS;
    log.debug({ windowMs: POST_LAUGH_WARMTH_WINDOW_MS }, 'POST_LAUGH_WARMTH_ARMED');
    return true;
  }

  /** Strictly one-shot: returns true once within `<= 2,000 ms`, always clearing state. */
  consume(input: PostLaughWarmthConsumeInput): boolean {
    const env = input.env ?? process.env;
    if (!voicedReactionTriggersEnabled(env)) return false;
    const { armedAt, armedUntil } = this;
    if (armedAt === null || armedUntil === null) return false;
    this.clear();
    if (!quirksAllowed(input.snapshot)) return false;
    const active = Number.isFinite(input.at) && input.at >= armedAt && input.at <= armedUntil;
    if (active) {
      log.debug({ elapsedMs: Math.round(input.at - armedAt) }, 'POST_LAUGH_WARMTH_CONSUMED');
    }
    return active;
  }

  clear(): void {
    this.armedAt = null;
    this.armedUntil = null;
  }
}
