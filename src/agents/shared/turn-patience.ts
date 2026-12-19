/**
 * How long Ferni waits after the caller stops before taking the turn.
 *
 * LiveKit waits the minimum after the caller's last speech. Human gaps after a
 * finished turn are ~200 ms, but thinking pauses inside a turn run well past a
 * second; the old 150/450 ms cap made Ferni answer into those pauses ("it
 * overlaps with the dialogue"). The minimum stays short: gaps of 700 ms or
 * more read as hesitation (Kendrick & Torreira 2015) and reply latency already
 * adds 2+ s.
 *
 * The maximum applies only with LiveKit's end-of-turn model on (TURN_DETECTOR
 * below): @livekit/agents 1.9.3 waits the minimum when the model says the turn
 * is likely over and the maximum when it says unlikely, nothing in between.
 * Without the model (stt or vad turn detection) every turn waits the minimum.
 * In the default stt mode ink-2 decides when the caller has finished; tune
 * pauses there with CASCADE_TURN_END (cartesia-cascade.ts). Env overrides allow
 * tuning by ear on dev.
 */

import { InferenceRunner, inference } from '@livekit/agents';
import { flagOn } from '../../config/env-flag.js';
import {
  sanitizeEndpointingPolicy,
  type EndpointingPolicy,
  type PauseHoldPolicy,
} from '../../intelligence/adaptation/index.js';
import { livekitEotV11On } from '../../speech/turn-taking/index.js';
import {
  ambientRoomWinksEnabled,
  DOORBELL_HOLD_MS,
  type AmbientRoomHint,
} from '../../speech/ambient-reactivity/index.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';
import { quirksAllowed, type PlayfulGateSnapshot } from '../../utils/playful-gate.js';

const log = createLogger({ module: 'turn-patience' });

export const DEFAULT_MIN_ENDPOINTING_MS = 300;
export const DEFAULT_MAX_ENDPOINTING_MS = 2500;
const DOORBELL_HOLD_MAX_MS = DOORBELL_HOLD_MS;

export interface DoorbellHoldState {
  readonly active: boolean;
  readonly holdMs: number;
  readonly remainingMs: number;
  readonly reason: 'active' | 'inactive' | 'disabled' | 'gate_blocked' | 'expired';
}

export interface DoorbellHoldActivateInput {
  readonly now: number;
  readonly gate: PlayfulGateSnapshot | null | undefined;
  readonly durationMs?: number;
  readonly env?: Record<string, string | undefined>;
}

export interface DoorbellHoldEndpointingInput {
  readonly controller: DoorbellHoldController;
  readonly now?: number;
  readonly gate: PlayfulGateSnapshot | null | undefined;
}

/**
 * Instance-scoped 25s endpointing hold for a transient doorbell cue.
 * Holds zero module-level mutable state and fails closed on any non-baseline,
 * suppressed, heavy, quiet, or missing gate snapshot.
 */
export class DoorbellHoldController {
  private active = false;
  private startedAt = 0;
  private expiresAt = 0;

  /** Start or refresh a bounded doorbell hold up to `DOORBELL_HOLD_MAX_MS` (25s). */
  activate(input: DoorbellHoldActivateInput): DoorbellHoldState {
    const env = input.env ?? process.env;
    if (!ambientRoomWinksEnabled(env)) {
      this.cancel();
      return { active: false, holdMs: 0, remainingMs: 0, reason: 'disabled' };
    }
    if (!quirksAllowed(input.gate)) {
      this.cancel();
      log.debug({ reason: 'gate_blocked' }, 'DOORBELL_HOLD_BLOCKED');
      return { active: false, holdMs: 0, remainingMs: 0, reason: 'gate_blocked' };
    }
    if (!Number.isFinite(input.now)) {
      this.cancel();
      return { active: false, holdMs: 0, remainingMs: 0, reason: 'inactive' };
    }
    const requested = input.durationMs ?? DOORBELL_HOLD_MAX_MS;
    const holdMs = Number.isFinite(requested)
      ? Math.min(Math.max(Math.round(requested), 0), DOORBELL_HOLD_MAX_MS)
      : DOORBELL_HOLD_MAX_MS;
    if (holdMs <= 0) {
      this.cancel();
      return { active: false, holdMs: 0, remainingMs: 0, reason: 'inactive' };
    }
    this.active = true;
    this.startedAt = input.now;
    this.expiresAt = input.now + holdMs;
    log.info({ holdMs }, 'DOORBELL_HOLD_ACTIVATED');
    return { active: true, holdMs, remainingMs: holdMs, reason: 'active' };
  }

  /** Cancel an active hold immediately when the caller starts speaking again. */
  onCallerSpeech(now: number): boolean {
    if (!this.active) return false;
    const elapsedMs = Number.isFinite(now) ? Math.max(0, Math.round(now - this.startedAt)) : 0;
    this.cancel();
    log.info({ elapsedMs }, 'DOORBELL_HOLD_CANCELLED_BY_SPEECH');
    return true;
  }

  /** Preempt an active hold immediately whenever the fail-closed gate blocks playfulness. */
  syncGate(gate: PlayfulGateSnapshot | null | undefined, now: number): boolean {
    if (!this.active || quirksAllowed(gate)) return false;
    const elapsedMs = Number.isFinite(now) ? Math.max(0, Math.round(now - this.startedAt)) : 0;
    this.cancel();
    log.info({ elapsedMs, reason: 'gate_blocked' }, 'DOORBELL_HOLD_PREEMPTED');
    return true;
  }

  /** Current status at `now`, failing closed on flag-off, gate block, or expiry. */
  getStatus(
    now: number,
    gate: PlayfulGateSnapshot | null | undefined,
    env: Record<string, string | undefined> = process.env
  ): DoorbellHoldState {
    if (!ambientRoomWinksEnabled(env)) {
      this.cancel();
      return { active: false, holdMs: 0, remainingMs: 0, reason: 'disabled' };
    }
    if (!quirksAllowed(gate)) {
      this.syncGate(gate, now);
      return { active: false, holdMs: 0, remainingMs: 0, reason: 'gate_blocked' };
    }
    if (!this.active) {
      return { active: false, holdMs: 0, remainingMs: 0, reason: 'inactive' };
    }
    if (!Number.isFinite(now) || now < this.startedAt || now >= this.expiresAt) {
      this.cancel();
      return { active: false, holdMs: 0, remainingMs: 0, reason: 'expired' };
    }
    const holdMs = this.expiresAt - this.startedAt;
    const remainingMs = this.expiresAt - now;
    return { active: true, holdMs, remainingMs, reason: 'active' };
  }

  /** Synchronize a doorbell hold controller from a turn's transient ambient hint and speech state. */
  static syncFromTurn(
    controller: DoorbellHoldController | undefined,
    input: {
      readonly hint: AmbientRoomHint | null;
      readonly callerSpoke: boolean;
      readonly gate: PlayfulGateSnapshot | null | undefined;
      readonly now: number;
      readonly env?: Record<string, string | undefined>;
    }
  ): DoorbellHoldState | null {
    if (!controller) return null;
    const env = input.env ?? process.env;
    if (!ambientRoomWinksEnabled(env)) {
      controller.cancel();
      return controller.getStatus(input.now, input.gate, env);
    }
    if (!quirksAllowed(input.gate)) {
      controller.syncGate(input.gate, input.now);
      return controller.getStatus(input.now, input.gate, env);
    }
    if (input.hint?.isDoorbellHold) {
      return controller.activate({
        now: input.now,
        gate: input.gate,
        durationMs: input.hint.holdMs,
        env,
      });
    }
    if (input.callerSpoke) {
      controller.onCallerSpeech(input.now);
    }
    return controller.getStatus(input.now, input.gate, env);
  }

  cancel(): void {
    this.active = false;
    this.startedAt = 0;
    this.expiresAt = 0;
  }
}

function readMs(raw: string | undefined, fallback: number, lo: number, hi: number): number {
  const ms = raw === undefined || raw === '' ? NaN : Number(raw);
  return Number.isFinite(ms) ? Math.min(Math.max(Math.round(ms), lo), hi) : fallback;
}

/** Endpointing delays for the agent session (CASCADE_MIN/MAX_ENDPOINTING_MS + optional doorbell hold). */
export function endpointingDelays(
  env: Record<string, string | undefined> = process.env,
  doorbell?: DoorbellHoldEndpointingInput
): {
  minEndpointingDelay: number;
  maxEndpointingDelay: number;
} {
  const min = readMs(env.CASCADE_MIN_ENDPOINTING_MS, DEFAULT_MIN_ENDPOINTING_MS, 100, 2000);
  const max = readMs(env.CASCADE_MAX_ENDPOINTING_MS, DEFAULT_MAX_ENDPOINTING_MS, 300, 6000);
  const cap =
    turnDetectorMode(env) !== 'off' || livekitEotV11On(env)
      ? DETECTOR_MAX_ENDPOINTING_MS
      : Infinity;
  const baseMax = Math.max(Math.min(max, cap), min);
  if (!doorbell || !ambientRoomWinksEnabled(env)) {
    return { minEndpointingDelay: min, maxEndpointingDelay: baseMax };
  }
  const status = doorbell.controller.getStatus(doorbell.now ?? Date.now(), doorbell.gate, env);
  if (!status.active || status.remainingMs <= 0) {
    return { minEndpointingDelay: min, maxEndpointingDelay: baseMax };
  }
  const extendedMax = Math.min(DOORBELL_HOLD_MAX_MS, Math.round(status.remainingMs));
  return { minEndpointingDelay: min, maxEndpointingDelay: Math.max(baseMax, extendedMax) };
}

/**
 * TURN_DETECTOR=cloud|local: LiveKit's audio end-of-turn model decides when the
 * caller has finished. cloud is turn-detector-v1 on LiveKit Inference (the
 * agent's LIVEKIT_API_KEY/SECRET, or LIVEKIT_INFERENCE_*); local is
 * turn-detector-v1-mini, native in @livekit/local-inference. Default off; dev
 * A/B decides.
 *
 * What it changes, read from @livekit/agents 1.9.3:
 * - LiveKit ignores ink-2's own start and end of speech (they only count in
 *   stt mode) and ends the turn from Silero's end of speech plus the model.
 * - ink-2 still transcribes, and it sends its final only when it ends the turn
 *   itself (turn.end). LiveKit never commits a turn without a final, so ink's
 *   end threshold stays a floor: the model can wait longer than ink, never
 *   answer sooner. For the model to decide, let ink end early
 *   (CASCADE_TURN_END=0.5).
 * - A cloud model that fails or takes over 1 s on a prediction falls back to
 *   v1-mini for the rest of the session; detector.model then says so, and the
 *   TURN_RECEIPT's eot.model with it.
 * - Our own end-of-turn holds still run unless TURN_DETECTOR_SOLE=on
 *   (turn-detector-sole.ts).
 *
 * The local model runs through the job's inference executor
 * (core/inference-executor.ts). LiveKit registers the runner only in its own
 * Worker class, which our worker doesn't use, so it is registered here.
 */
export type TurnDetectorMode = 'cloud' | 'local' | 'off';

export function turnDetectorMode(
  env: Record<string, string | undefined> = process.env
): TurnDetectorMode {
  return env.TURN_DETECTOR === 'cloud' ? 'cloud' : env.TURN_DETECTOR === 'local' ? 'local' : 'off';
}

const EOT_METHOD = 'lk_eot_audio';
/**
 * The wait when the model says the caller isn't done. Kept under the turn
 * keeper's 2.5 s grace (turn-keeper.ts) so the keeper never answers first.
 */
export const DETECTOR_MAX_ENDPOINTING_MS = 2000;

export function registerLocalEotRunner(
  resolve: (spec: string) => string = (spec) => import.meta.resolve(spec)
): boolean {
  if (InferenceRunner.registeredRunners[EOT_METHOD]) return true;
  try {
    const runner = new URL('./inference/eot/runner.js', resolve('@livekit/agents')).toString();
    InferenceRunner.registerRunner(EOT_METHOD, runner);
    return true;
  } catch (error) {
    log.warn(
      { error: String(error) },
      'Local end-of-turn model unavailable; keeping default turn detection'
    );
    return false;
  }
}

/**
 * The session's turn detection: LiveKit's audio model when TURN_DETECTOR is on,
 * else `fallback`. The model needs VAD: without it LiveKit drops the detector
 * and, with it, the stt mode, so ink's turn end would be ignored too.
 */
export function sessionTurnDetection<T>(
  fallback: T,
  env: Record<string, string | undefined> = process.env,
  hasVad = true
): T | inference.TurnDetector {
  const mode = turnDetectorMode(env);
  if (mode !== 'off' && !hasVad) {
    log.warn({ mode }, 'TURN_DETECTOR needs VAD; keeping default turn detection');
    return fallback;
  }
  // The local runner is cloud's fallback too, so it is registered either way.
  if (mode === 'off' || !registerLocalEotRunner()) return fallback;
  if (mode === 'cloud') {
    try {
      const detector = new inference.TurnDetector({ version: 'v1' });
      log.info({ model: detector.model }, 'TURN_DETECTOR cloud');
      return detector;
    } catch (error) {
      // An explicit v1 throws when the LiveKit credentials are missing.
      log.warn({ error: String(error) }, 'TURN_DETECTOR cloud unavailable; using the local model');
    }
  }
  log.info({ model: 'turn-detector-v1-mini' }, 'TURN_DETECTOR local');
  return new inference.TurnDetector({ version: 'v1-mini' });
}

/** The parts of LiveKit's live AgentActivity (session._activity) that say how turns end. */
interface ActivityTurnView {
  _activity?: { _resolvedTurnDetection?: unknown; turnDetectionMode?: string };
}

/**
 * What decides the end of the caller's turn on this session now, for the
 * TURN_RECEIPT: the LiveKit model in use ('turn-detector-v1', or
 * 'turn-detector-v1-mini' once cloud has fallen back to local), 'stt' (ink-2's
 * own turn end in the cascade), 'vad', 'default' when LiveKit dropped the
 * setting, or 'unknown' with no activity running.
 */
export function turnDetectionInUse(session: unknown): string {
  const activity = (session as ActivityTurnView | undefined)?._activity;
  if (!activity) return 'unknown';
  const model = (activity._resolvedTurnDetection as { model?: unknown } | undefined)?.model;
  if (typeof model === 'string') return model;
  return activity.turnDetectionMode ?? 'default';
}

export function isPerCallerEndpointingOn(
  env: Record<string, string | undefined> = process.env
): boolean {
  return flagOn('PER_CALLER_ENDPOINTING', env);
}

export interface CallerEndpointingOverrides {
  readonly endThreshold: number;
  readonly pauseHold: PauseHoldPolicy;
  readonly personalized: boolean;
}

/**
 * Resolves per-caller endpointing patience (`endThreshold`, `pauseHold`).
 * Byte-identical to the global defaults whenever PER_CALLER_ENDPOINTING is off
 * or no learned policy exists.
 */
export function resolveCallerEndpointing(
  baseEndThreshold: number,
  basePauseHold: PauseHoldPolicy,
  learnedPolicy: EndpointingPolicy | null | undefined,
  env: Record<string, string | undefined> = process.env
): CallerEndpointingOverrides {
  if (!isPerCallerEndpointingOn(env) || !learnedPolicy) {
    return {
      endThreshold: baseEndThreshold,
      pauseHold: basePauseHold,
      personalized: false,
    };
  }
  const clean = sanitizeEndpointingPolicy(learnedPolicy);
  log.info(
    {
      endThreshold: clean.endThreshold,
      pauseSilenceMs: clean.pauseHold.silenceMs,
      converged: clean.converged,
    },
    'Applied per-caller endpointing policy'
  );
  return {
    endThreshold: clean.endThreshold,
    pauseHold: clean.pauseHold,
    personalized: true,
  };
}

/**
 * Loads the caller's learned endpointing policy from `bogle_users/{uid}/style_profile/endpointing`.
 * Returns `null` immediately without reading Firestore when PER_CALLER_ENDPOINTING is off.
 */
export async function loadCallerEndpointingPolicy(
  userId: string,
  env: Record<string, string | undefined> = process.env,
  firestore?: FirebaseFirestore.Firestore | null
): Promise<EndpointingPolicy | null> {
  if (!isPerCallerEndpointingOn(env) || !userId) return null;
  const db = firestore ?? getFirestoreDb();
  if (!db) return null;
  try {
    const col = db.collection('bogle_users').doc(userId).collection('style_profile');
    const endpointSnap = await col.doc('endpointing').get();
    if (endpointSnap.exists) {
      return sanitizeEndpointingPolicy(endpointSnap.data());
    }
    const currentSnap = await col.doc('current').get();
    if (currentSnap.exists) {
      const data = currentSnap.data() as Record<string, unknown> | undefined;
      if (data && typeof data.endpointing === 'object' && data.endpointing !== null) {
        return sanitizeEndpointingPolicy(data.endpointing);
      }
    }
    return null;
  } catch (error: unknown) {
    log.warn({ error: String(error) }, 'Per-caller endpointing policy unreadable; using global');
    return null;
  }
}
