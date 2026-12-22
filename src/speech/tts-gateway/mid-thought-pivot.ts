/**
 * Mid-thought self-interrupt evaluator for genuine late-arriving Loop-2 / ego_v2 insights.
 *
 * Evaluates whether a real, high-confidence insight arrived after push 1 started and before
 * push 2 flushed, behind `MID_THOUGHT_PIVOTS` (default `'off'`), a fail-closed structural
 * gate, instance-scoped per-call cadence limits, and Pro Voice Clone tag safety.
 *
 * Zero module-level mutable state; zero PII logged.
 *
 * @module speech/tts-gateway/mid-thought-pivot
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { voiceHonorsProsodyTags } from '../../config/voice-capabilities.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'MidThoughtPivot' });

const MIN_INSIGHT_CONFIDENCE = 0.82;
const CUT_PAUSE_MS = 180;
const PIVOT_SPEED_RATIO = 1.07;
const PIVOT_PREFIX = 'Wait—actually, ';
const D4_CLEAN_PIVOT_PREFIX = 'Wait, actually, ';
const AHA_DURATION_MS = 120;
const AHA_LEAD_MS = 150;
const MAX_PIVOTS_PER_CALL = 2;
const MIN_TURNS_BETWEEN_PIVOTS = 4;

const ALLOWED_PLAYFULNESS = new Set<string>(['subtle', 'lively', 'unfiltered']);
const EXISTING_PIVOT_PREFIX = /^wait[\s,—–-]+actually[\s,—–-]+/i;
const ANY_TAG = /<[^>]*>/g;

/**
 * Pure structural gate input compatible with session state snapshots without
 * importing any higher-layer or safety-lane module. Missing or non-baseline
 * state always fails closed.
 */
export interface MidThoughtGateSnapshot {
  readonly state?: string;
  readonly suppressPlayfulSounds?: boolean;
  readonly suppressCelebrations?: boolean;
  readonly heavyCallSticky?: boolean;
  readonly sessionPlayfulness?: string;
}

/** Genuine late-arriving Loop-2 / ego_v2 insight envelope. */
export interface MidThoughtInsight {
  readonly insightId: string;
  readonly pivotText: string;
  readonly confidence: number;
  readonly arrivedAt: number;
}

/** Pre-speech visual cue emitted ahead of push 2 only when a pivot is approved. */
export interface AhaMicroLiftCue {
  readonly kind: 'aha_micro_lift';
  readonly durationMs: 120;
  readonly leadMs: number;
}

type RejectionReason =
  | 'disabled'
  | 'gate_blocked'
  | 'budget_blocked'
  | 'invalid_insight'
  | 'low_confidence'
  | 'before_push1'
  | 'after_push2'
  | 'call_cap'
  | 'turn_gap';

export type MidThoughtPivotDecision =
  | {
      readonly approved: true;
      readonly insightId: string;
      readonly cutPauseMs: 180;
      readonly speedRatio: number | null;
      readonly ttsText: string;
      readonly plainText: string;
      readonly visualCue: AhaMicroLiftCue;
    }
  | { readonly approved: false; readonly reason: RejectionReason };

export interface MidThoughtPivotEvaluationInput {
  readonly insight: MidThoughtInsight | null | undefined;
  readonly gate: MidThoughtGateSnapshot | null | undefined;
  readonly push1StartedAt: number | null;
  readonly push2Flushed: boolean;
  readonly push2FlushedAt?: number | null;
  readonly turnIndex: number;
  readonly tracker?: MidThoughtPivotTracker;
  readonly budgetCheck?: () => boolean;
  readonly isProVoiceClone?: boolean;
  readonly voiceId?: string;
  readonly personaId?: string;
  readonly sessionKey?: object | string;
  /** Optional L4-injected spontaneous pivot resolver (keeps L1 decoupled from L3). */
  readonly resolvePivotPrefix?: (personaId?: string, sessionKey?: object | string) => string | null;
  readonly env?: Env;
}

/** Options passed into continuation-tts.ts for optional mid-thought pivoting. */
export interface MidThoughtPivotOptions {
  readonly getInsight: () => MidThoughtInsight | null | undefined;
  readonly gate:
    MidThoughtGateSnapshot | (() => MidThoughtGateSnapshot | null | undefined) | null | undefined;
  readonly turnIndex: number;
  readonly tracker?: MidThoughtPivotTracker;
  readonly budgetCheck?: () => boolean;
  readonly isProVoiceClone?: boolean;
  readonly voiceId?: string;
  readonly personaId?: string;
  readonly sessionKey?: object | string;
  readonly resolvePivotPrefix?: (personaId?: string, sessionKey?: object | string) => string | null;
  readonly onVisualCue?: (cue: AhaMicroLiftCue) => void;
  readonly now?: () => number;
  readonly env?: Env;
}

/** Returns true only when MID_THOUGHT_PIVOTS is explicitly enabled. */
export function midThoughtPivotsEnabled(env: Env = process.env): boolean {
  return flagOn('MID_THOUGHT_PIVOTS', env);
}

/**
 * Fail-closed local gate predicate. Returns `false` if `snapshot` is missing,
 * `state !== 'none'`, any playful/celebration suppression or sticky heavy-call
 * flag is set, or `sessionPlayfulness` is `'quiet'` (or unrecognized).
 */
export function isMidThoughtGateOpen(snapshot: MidThoughtGateSnapshot | null | undefined): boolean {
  if (!snapshot) return false;
  if (snapshot.state !== 'none') return false;
  if (snapshot.suppressPlayfulSounds === true) return false;
  if (snapshot.suppressCelebrations === true) return false;
  if (snapshot.heavyCallSticky === true) return false;
  if (
    snapshot.sessionPlayfulness !== undefined &&
    !ALLOWED_PLAYFULNESS.has(snapshot.sessionPlayfulness)
  ) {
    return false;
  }
  return true;
}

/**
 * Instance-scoped per-call cadence tracker (max 2 pivots/call, >= 4 turns apart).
 * Create one instance per call; holds zero caller text or module-level state.
 */
export class MidThoughtPivotTracker {
  private pivotsThisCall = 0;
  private lastPivotTurn: number | null = null;

  canPivot(turnIndex: number): 'ok' | 'call_cap' | 'turn_gap' {
    if (this.pivotsThisCall >= MAX_PIVOTS_PER_CALL) return 'call_cap';
    if (!Number.isFinite(turnIndex)) return 'turn_gap';
    if (this.lastPivotTurn !== null && turnIndex - this.lastPivotTurn < MIN_TURNS_BETWEEN_PIVOTS) {
      return 'turn_gap';
    }
    return 'ok';
  }

  recordPivot(turnIndex: number): void {
    this.pivotsThisCall += 1;
    this.lastPivotTurn = turnIndex;
  }

  getCount(): number {
    return this.pivotsThisCall;
  }
  getLastTurn(): number | null {
    return this.lastPivotTurn;
  }
}

export function createMidThoughtPivotTracker(): MidThoughtPivotTracker {
  return new MidThoughtPivotTracker();
}

function sanitizePivotText(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(ANY_TAG, ' ').replace(/\s+/g, ' ').trim() : '';
}

function resolvePivotPrefixText(input: MidThoughtPivotEvaluationInput): string {
  if (!flagOn('HUMAN_SPONTANEOUS_SPEECH', input.env ?? process.env)) {
    return PIVOT_PREFIX;
  }
  const injected = input.resolvePivotPrefix?.(input.personaId, input.sessionKey);
  if (typeof injected === 'string' && injected.trim().length > 0) {
    return injected;
  }
  return D4_CLEAN_PIVOT_PREFIX;
}

function formatPivotPlainText(cleanText: string, prefix: string): string {
  const withoutPrefix = cleanText.replace(EXISTING_PIVOT_PREFIX, '').trim();
  return `${prefix}${withoutPrefix.length > 0 ? withoutPrefix : cleanText}`;
}

function resolveProsodySupport(
  isProVoiceClone: boolean | undefined,
  voiceId: string | undefined
): boolean {
  if (isProVoiceClone !== undefined) return !isProVoiceClone;
  return voiceId !== undefined ? voiceHonorsProsodyTags(voiceId) : true;
}

function reject(reason: RejectionReason): MidThoughtPivotDecision {
  if (reason !== 'disabled') log.debug({ approved: false, reason }, 'MID_THOUGHT_PIVOT_DEFERRED');
  return { approved: false, reason };
}

interface ValidatedInsight {
  readonly insightId: string;
  readonly cleanBody: string;
  readonly confidence: number;
  readonly arrivedAt: number;
}

function validateInsight(
  insight: MidThoughtInsight | null | undefined
): ValidatedInsight | RejectionReason {
  if (!insight) return 'invalid_insight';
  const insightId = typeof insight.insightId === 'string' ? insight.insightId.trim() : '';
  const cleanBody = sanitizePivotText(insight.pivotText);
  if (!insightId || !cleanBody) return 'invalid_insight';
  if (!Number.isFinite(insight.confidence) || insight.confidence < MIN_INSIGHT_CONFIDENCE) {
    return 'low_confidence';
  }
  return { insightId, cleanBody, confidence: insight.confidence, arrivedAt: insight.arrivedAt };
}

function validateTiming(
  arrivedAt: number,
  push1StartedAt: number | null,
  push2Flushed: boolean,
  push2FlushedAt: number | null | undefined
): RejectionReason | null {
  if (push2Flushed) return 'after_push2';
  if (push1StartedAt === null || !Number.isFinite(push1StartedAt)) return 'before_push1';
  if (!Number.isFinite(arrivedAt) || arrivedAt < push1StartedAt) return 'before_push1';
  if (
    push2FlushedAt !== undefined &&
    push2FlushedAt !== null &&
    Number.isFinite(push2FlushedAt) &&
    arrivedAt >= push2FlushedAt
  ) {
    return 'after_push2';
  }
  return null;
}

function buildApprovedDecision(
  validated: ValidatedInsight,
  input: MidThoughtPivotEvaluationInput
): MidThoughtPivotDecision {
  const honorsProsodyTags = resolveProsodySupport(input.isProVoiceClone, input.voiceId);
  const plainText = formatPivotPlainText(validated.cleanBody, resolvePivotPrefixText(input));
  const speedRatio = honorsProsodyTags ? PIVOT_SPEED_RATIO : null;
  const ttsText = honorsProsodyTags
    ? `<break time="${CUT_PAUSE_MS}ms"/><speed ratio="${PIVOT_SPEED_RATIO}"/>${plainText}`
    : `<break time="${CUT_PAUSE_MS}ms"/>${plainText}`;
  const visualCue: AhaMicroLiftCue = {
    kind: 'aha_micro_lift',
    durationMs: AHA_DURATION_MS,
    leadMs: AHA_LEAD_MS,
  };
  input.tracker?.recordPivot(input.turnIndex);
  log.info(
    {
      insightId: validated.insightId,
      confidence: validated.confidence,
      cutPauseMs: CUT_PAUSE_MS,
      honorsProsodyTags,
      turnIndex: input.turnIndex,
      pivotsThisCall: input.tracker?.getCount() ?? 1,
    },
    'MID_THOUGHT_PIVOT_APPROVED'
  );
  return {
    approved: true,
    insightId: validated.insightId,
    cutPauseMs: CUT_PAUSE_MS,
    speedRatio,
    ttsText,
    plainText,
    visualCue,
  };
}

/**
 * Evaluates whether a late-arriving insight may trigger a mid-thought self-interrupt
 * between push 1 and push 2. Records cadence on `input.tracker` only when approved.
 */
export function evaluateMidThoughtPivot(
  input: MidThoughtPivotEvaluationInput
): MidThoughtPivotDecision {
  if (!midThoughtPivotsEnabled(input.env ?? process.env)) return reject('disabled');
  if (!isMidThoughtGateOpen(input.gate)) return reject('gate_blocked');

  const validated = validateInsight(input.insight);
  if (typeof validated === 'string') return reject(validated);

  const timingErr = validateTiming(
    validated.arrivedAt,
    input.push1StartedAt,
    input.push2Flushed,
    input.push2FlushedAt
  );
  if (timingErr !== null) return reject(timingErr);

  const cadence = input.tracker?.canPivot(input.turnIndex) ?? 'ok';
  if (cadence !== 'ok') return reject(cadence);
  if (input.budgetCheck && !input.budgetCheck()) return reject('budget_blocked');

  return buildApprovedDecision(validated, input);
}
