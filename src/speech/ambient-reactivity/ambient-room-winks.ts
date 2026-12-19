/**
 * Ephemeral single-turn ambient room-awareness winks.
 *
 * Maps quantized non-speech acoustic scene cues (`dog_bark`, `steady_rain`,
 * `doorbell`, `espresso_kettle`, `caller_yawn`) into a transient 1-turn hint
 * held strictly in memory with zero audio/scene persistence and zero PII logs.
 *
 * Fail-closed: missing or non-baseline gate snapshots, suppression flags,
 * heavy-call sticky state, `'quiet'` playfulness, or flag-off always yield
 * `null` and clear any pending hint.
 *
 * @module ambient-reactivity/ambient-room-winks
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'AmbientRoomWinks' });

export const DOORBELL_HOLD_MS = 25_000;
const AMBIENT_HINT_TTL_MS = 30_000;
const YAWN_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1_000;
const MIN_CUE_CONFIDENCE = 0.65;
const MAX_PET_NAME_LENGTH = 32;

const YAWN_HOURS = { morningStart: 5, morningEnd: 9, nightStart: 22, nightEnd: 2 } as const;

type AmbientRoomCueKind =
  'dog_bark' | 'steady_rain' | 'doorbell' | 'espresso_kettle' | 'caller_yawn';

/** Pure structural gate input matching `PlayfulGateSnapshot` (fails closed). */
interface AmbientRoomGateSnapshot {
  readonly state?: string;
  readonly suppressPlayfulSounds?: boolean;
  readonly suppressCelebrations?: boolean;
  readonly heavyCallSticky?: boolean;
  readonly sessionPlayfulness?: 'quiet' | 'subtle' | 'lively' | 'unfiltered';
  readonly audienceScope?: string;
}

export interface AmbientRoomCueInput {
  readonly kind: AmbientRoomCueKind;
  /** Optional classifier confidence (0..1); defaults to 1.0 when pre-thresholded. */
  readonly confidence?: number;
  /** Optional remembered pet name (sanitized in RAM, never persisted or logged). */
  readonly petName?: string;
  /** Caller local hour (0..23.99), required for `caller_yawn`. */
  readonly localHour?: number;
}

export interface AmbientRoomCueOptions {
  /** Current timestamp in milliseconds. */
  readonly now?: number;
  /** Monotonic turn index `T` on which the cue arrived (expires on `T + 1`). */
  readonly turn?: number;
  /** Structural fail-closed gate snapshot. */
  readonly gate: AmbientRoomGateSnapshot | null | undefined;
  /** Optional prior yawn timestamp (ms) from session/user seed for 7-day cap. */
  readonly lastYawnAt?: number | null;
  readonly env?: Env;
}

export interface AmbientRoomConsumeOptions {
  readonly now?: number;
  readonly turn?: number;
  readonly gate: AmbientRoomGateSnapshot | null | undefined;
  readonly env?: Env;
}

export interface AmbientRoomHint {
  readonly kind: AmbientRoomCueKind;
  readonly promptLine: string;
  readonly createdAt: number;
  readonly turn: number;
  readonly isDoorbellHold: boolean;
  readonly holdMs: number;
}

const VALID_PLAYFULNESS = new Set<string>(['quiet', 'subtle', 'lively', 'unfiltered']);

export function ambientRoomWinksEnabled(env: Env = process.env): boolean {
  return flagOn('AMBIENT_ROOM_WINKS', env);
}

function gateAllowsRoomWink(gate: AmbientRoomGateSnapshot | null | undefined): boolean {
  if (!gate) return false;
  if (gate.state !== 'none') return false;
  if (gate.suppressPlayfulSounds === true) return false;
  if (gate.suppressCelebrations === true) return false;
  if (gate.heavyCallSticky === true) return false;
  if (gate.sessionPlayfulness !== undefined) {
    if (!VALID_PLAYFULNESS.has(gate.sessionPlayfulness)) return false;
    if (gate.sessionPlayfulness === 'quiet') return false;
  }
  return true;
}

function isYawnHourAllowed(localHour: number | undefined): boolean {
  if (typeof localHour !== 'number' || !Number.isFinite(localHour)) return false;
  if (localHour < 0 || localHour >= 24) return false;
  return (
    (localHour >= YAWN_HOURS.morningStart && localHour < YAWN_HOURS.morningEnd) ||
    localHour >= YAWN_HOURS.nightStart ||
    localHour < YAWN_HOURS.nightEnd
  );
}

function sanitizePetName(
  raw: string | undefined,
  audienceScope: string | undefined
): string | null {
  if (!raw) return null;
  if (audienceScope !== 'solo_verified_owner') return null;
  const cleaned = raw
    .replace(/[\r\n\t[\]{}<>`"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length > MAX_PET_NAME_LENGTH) return null;
  if (!/^[A-Za-z][A-Za-z0-9' -]*$/.test(cleaned)) return null;
  return cleaned;
}

function buildPromptLine(kind: AmbientRoomCueKind, pet: string | null): string {
  switch (kind) {
    case 'dog_bark':
      if (pet) {
        return `Ambient room cue (this turn only): you faintly heard a dog bark in the background (their dog is ${pet}). If it fits naturally, one warm, brief wink—like saying hi to ${pet}—then carry on.`;
      }
      return 'Ambient room cue (this turn only): you faintly heard a dog bark in the background. If it fits naturally, one warm, brief wink about their furry friend—then carry on.';
    case 'steady_rain':
      return "Ambient room cue (this turn only): you hear steady rain in the background. If it fits naturally, one cozy one-liner—like asking if it's pouring there—then carry on.";
    case 'doorbell':
      return 'Ambient room cue (this turn only): you heard a doorbell ring in the background. Offer warmly to wait—like "Go grab the door, I\'ll wait"—and pause patiently while they answer it.';
    case 'espresso_kettle':
      return 'Ambient room cue (this turn only): you heard a kettle whistling or espresso machine steaming in the background. If it fits naturally, one warm, brief wink about coffee or tea—then carry on.';
    case 'caller_yawn':
      return 'Ambient room cue (this turn only): the caller just let out a yawn. If it fits naturally, one brief, amused wink—like "Okay, you just made me yawn"—without making it awkward.';
  }
}

interface PendingRoomHint {
  readonly hint: AmbientRoomHint;
  readonly petName: string | null;
}

/**
 * Instance-scoped, 100% ephemeral single-turn buffer for ambient room winks.
 * Holds at most one transient hint in RAM, never persists audio or scene tags,
 * and logs zero PII (never logs pet names, utterances, or prompt text).
 */
export class AmbientRoomWinkBuffer {
  private pending: PendingRoomHint | null = null;
  private currentTurn = 0;
  private lastYawnAt: number | null = null;

  private checkYawnGate(
    localHour: number | undefined,
    lastYawnAt: number | null | undefined,
    now: number
  ): boolean {
    if (!isYawnHourAllowed(localHour)) {
      log.debug({ cueKind: 'caller_yawn', reason: 'outside_hours' }, 'AMBIENT_ROOM_WINK_SKIPPED');
      return false;
    }
    const priorYawnAt =
      lastYawnAt !== undefined && lastYawnAt !== null
        ? this.lastYawnAt !== null
          ? Math.max(this.lastYawnAt, lastYawnAt)
          : lastYawnAt
        : this.lastYawnAt;
    if (priorYawnAt !== null && now - priorYawnAt < YAWN_COOLDOWN_MS) {
      log.debug({ cueKind: 'caller_yawn', reason: 'yawn_cooldown' }, 'AMBIENT_ROOM_WINK_SKIPPED');
      return false;
    }
    this.lastYawnAt = now;
    return true;
  }

  /**
   * Record a quantized non-speech room cue as a single-turn transient hint.
   * Returns the created hint when allowed, or `null` when gated/suppressed/off.
   */
  recordCue(cue: AmbientRoomCueInput, options: AmbientRoomCueOptions): AmbientRoomHint | null {
    const env = options.env ?? process.env;
    if (!ambientRoomWinksEnabled(env)) {
      this.pending = null;
      return null;
    }

    if (!gateAllowsRoomWink(options.gate)) {
      this.pending = null;
      log.debug({ cueKind: cue.kind, reason: 'gate_blocked' }, 'AMBIENT_ROOM_WINK_SKIPPED');
      return null;
    }

    const confidence = cue.confidence ?? 1.0;
    if (!Number.isFinite(confidence) || confidence < MIN_CUE_CONFIDENCE) {
      log.debug({ cueKind: cue.kind, reason: 'low_confidence' }, 'AMBIENT_ROOM_WINK_SKIPPED');
      return null;
    }

    const now = options.now ?? Date.now();
    if (!Number.isFinite(now)) return null;

    if (cue.kind === 'caller_yawn' && !this.checkYawnGate(cue.localHour, options.lastYawnAt, now)) {
      return null;
    }

    const turn = options.turn ?? this.currentTurn;
    this.currentTurn = Math.max(this.currentTurn, turn);

    const isDoorbell = cue.kind === 'doorbell';
    const petName =
      cue.kind === 'dog_bark' ? sanitizePetName(cue.petName, options.gate?.audienceScope) : null;
    const hint: AmbientRoomHint = {
      kind: cue.kind,
      promptLine: buildPromptLine(cue.kind, petName),
      createdAt: now,
      turn,
      isDoorbellHold: isDoorbell,
      holdMs: isDoorbell ? DOORBELL_HOLD_MS : 0,
    };

    this.pending = { hint, petName };
    log.info({ cueKind: cue.kind, hasHold: isDoorbell, turn }, 'AMBIENT_ROOM_WINK_QUEUED');
    return hint;
  }

  /**
   * Consume the pending hint if it belongs to the active turn and has not
   * expired. Always clears the pending slot on consume, expiry, or gate block.
   */
  consumeHint(options: AmbientRoomConsumeOptions): AmbientRoomHint | null {
    const env = options.env ?? process.env;
    if (!ambientRoomWinksEnabled(env)) {
      this.pending = null;
      return null;
    }

    if (!gateAllowsRoomWink(options.gate)) {
      this.pending = null;
      return null;
    }

    const entry = this.pending;
    this.pending = null;
    if (!entry) return null;

    const { hint, petName } = entry;
    const now = options.now ?? Date.now();
    if (
      !Number.isFinite(now) ||
      now < hint.createdAt ||
      now - hint.createdAt > AMBIENT_HINT_TTL_MS
    ) {
      log.debug({ cueKind: hint.kind, reason: 'ttl_expired' }, 'AMBIENT_ROOM_WINK_EXPIRED');
      return null;
    }

    if (options.turn !== undefined && options.turn !== hint.turn) {
      log.debug({ cueKind: hint.kind, reason: 'turn_expired' }, 'AMBIENT_ROOM_WINK_EXPIRED');
      return null;
    }

    const resolvedHint: AmbientRoomHint =
      hint.kind === 'dog_bark' && petName && options.gate?.audienceScope !== 'solo_verified_owner'
        ? { ...hint, promptLine: buildPromptLine('dog_bark', null) }
        : hint;

    log.info({ cueKind: resolvedHint.kind, turn: resolvedHint.turn }, 'AMBIENT_ROOM_WINK_CONSUMED');
    return resolvedHint;
  }

  /** Advance the turn cursor, expiring any unconsumed hint from earlier turns. */
  advanceTurn(nextTurn?: number): void {
    const target = nextTurn !== undefined ? nextTurn : this.currentTurn + 1;
    this.currentTurn = Math.max(this.currentTurn, target);
    if (this.pending && this.pending.hint.turn < this.currentTurn) {
      this.pending = null;
    }
  }

  /** Immediately clear any pending ephemeral hint. */
  clear(): void {
    this.pending = null;
  }

  /** Reset all transient session state. */
  reset(): void {
    this.pending = null;
    this.currentTurn = 0;
    this.lastYawnAt = null;
  }
}
