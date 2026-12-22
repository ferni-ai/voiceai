/**
 * Closed-Loop Nightly Sentient Calibration -> Live Coaching Runtime (`SENTIENT_CALIBRATION_RUNTIME`).
 * Performs a bounded, non-blocking, fail-open read of `bogle_users/{uid}/sentient_calibration/latest`
 * at call start and maps Brier/ECE overconfidence clamping, HumanAgencyIndex autonomy guardrails,
 * and outcome-calibrated `styleArmWeights` into a compact owner-only live turn cue.
 * @module agents/multi-agent/sentient-calibration-runtime
 */
import { flagOn, type Env } from '../../config/env-flag.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { COACHING_ARMS, type CoachingArm } from '../../services/cognitive/index.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';
import { hasActiveGroupGuest } from '../group-conversation/group-hearing.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';
import { isVoiceprintNonOwnerActive } from './room-voiceprint-tracker.js';

const log = createLogger({ module: 'SentientCalibrationRuntime' });
const [LOAD_TIMEOUT_MS, MAX_AGE_MS, MIN_SAMPLES, TOP_ARM_MIN, MAX_SESSIONS] = [
  600,
  14 * 24 * 60 * 60 * 1000,
  3,
  0.26,
  256,
];
const UID_RE = /^[\w:.@+-]{1,200}$/;
const EMAIL_RE = /\S+@\S+\.\S+/;
const PHONE_RE = /(?:^|\D)(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})?[-.\s]?\d{3}[-.\s]\d{4}(?:\D|$)/;

interface ValidatedCalibration {
  readonly sampleCount: number;
  readonly overconfidenceClamped: boolean;
  readonly autonomyGuardrailActive: boolean;
  readonly maxDirectiveness: number;
  readonly styleArmWeights: Readonly<Record<CoachingArm, number>>;
}
interface SessionCalibrationState {
  cue: string | null;
  active: boolean;
}
interface CalibrationRuntimeDeps {
  readonly readSnapshot?: (userId: string) => Promise<unknown>;
  readonly nowMs?: () => number;
  readonly timeoutMs?: number;
}

const ARM_DIRECTIVES: Readonly<Record<CoachingArm, string>> = {
  socratic_question:
    'Prefer open Socratic questions that help the caller surface their own clarity.',
  warm_reflection: 'Lead with warm, unhurried reflection before offering suggestions.',
  micro_step: 'When invited to help, offer one small, concrete next step rather than a broad plan.',
  direct_challenge:
    'This caller responds well to candid, affectionate pushback when they ask for perspective.',
  intentional_silence:
    'Leave generous breathing room and keep turns concise so the caller has space to think.',
};
const sessionsById = new Map<string, SessionCalibrationState>();

const isPlainRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const unitNum = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 ? v : null;

function isValidUserId(userId: string | undefined): userId is string {
  if (!userId) return false;
  const t = userId.trim();
  return Boolean(
    t &&
    t === userId &&
    t !== '.' &&
    !t.includes('..') &&
    UID_RE.test(t) &&
    !EMAIL_RE.test(t) &&
    !PHONE_RE.test(t)
  );
}

function parseStyleArmWeights(raw: unknown): Readonly<Record<CoachingArm, number>> | null {
  if (!isPlainRecord(raw)) return null;
  const socratic = unitNum(raw.socratic_question);
  const challenge = unitNum(raw.direct_challenge);
  const warm = unitNum(raw.warm_reflection);
  const step = unitNum(raw.micro_step);
  const silence = unitNum(raw.intentional_silence);
  if (socratic === null || challenge === null || warm === null || step === null || silence === null)
    return null;
  const sum = socratic + challenge + warm + step + silence;
  if (sum <= 0.5 || sum > 1.5) return null;
  return {
    socratic_question: socratic,
    direct_challenge: challenge,
    warm_reflection: warm,
    micro_step: step,
    intentional_silence: silence,
  };
}

function parseValidatedSnapshot(raw: unknown, nowMs: number): ValidatedCalibration | null {
  if (!isPlainRecord(raw) || raw.schemaVersion !== 1 || typeof raw.evaluatedAt !== 'string')
    return null;
  const evalMs = Date.parse(raw.evaluatedAt);
  if (!Number.isFinite(evalMs) || evalMs > nowMs + 60_000 || nowMs - evalMs > MAX_AGE_MS)
    return null;
  if (!isPlainRecord(raw.overall) || !isPlainRecord(raw.agencyGuardrail)) return null;

  const { sampleCount, overconfidenceClamped } = raw.overall;
  if (typeof sampleCount !== 'number' || !Number.isFinite(sampleCount) || sampleCount < MIN_SAMPLES)
    return null;
  const { maxDirectiveness: rawDir, autonomyGuardrailActive } = raw.agencyGuardrail;
  const maxDirectiveness = unitNum(rawDir);
  const styleArmWeights = parseStyleArmWeights(raw.styleArmWeights);
  if (maxDirectiveness === null || !styleArmWeights) return null;
  return {
    sampleCount,
    overconfidenceClamped: overconfidenceClamped === true,
    autonomyGuardrailActive: autonomyGuardrailActive === true,
    maxDirectiveness,
    styleArmWeights,
  };
}

function selectTopArm(cal: ValidatedCalibration): CoachingArm | null {
  let bestArm: CoachingArm | null = null;
  let bestWeight = TOP_ARM_MIN;
  for (const arm of COACHING_ARMS) {
    if (arm === 'direct_challenge' && (cal.autonomyGuardrailActive || cal.maxDirectiveness < 0.5))
      continue;
    if (cal.styleArmWeights[arm] > bestWeight) {
      bestWeight = cal.styleArmWeights[arm];
      bestArm = arm;
    }
  }
  return bestArm;
}

function buildCalibrationCue(cal: ValidatedCalibration): {
  readonly cue: string | null;
  readonly topArm: CoachingArm | null;
} {
  const parts: string[] = [];
  if (cal.autonomyGuardrailActive) {
    parts.push(
      'Autonomy guardrail active — prioritize open Socratic questions and caller-led choices; avoid directive prescriptions or fostering dependence.'
    );
  }
  if (cal.overconfidenceClamped) {
    parts.push(
      'Epistemic humility — frame predictions and advice tentatively as options and invite the caller to sanity-check.'
    );
  }
  const topArm = selectTopArm(cal);
  if (topArm && parts.length < 2) parts.push(ARM_DIRECTIVES[topArm]);
  return { cue: parts.length > 0 ? parts.join(' ') : null, topArm };
}

async function readLatestCalibrationDoc(userId: string): Promise<unknown> {
  const db = getFirestoreDb();
  if (!db) return null;
  const snap = await db
    .collection('bogle_users')
    .doc(userId)
    .collection('sentient_calibration')
    .doc('latest')
    .get();
  return snap.exists ? snap.data() : null;
}

/** Read the active owner's calibrated coaching cue for this session (suppressed around guests). */
export function getSessionCalibrationCue(sessionId: string): string | null {
  if (hasActiveGroupGuest(sessionId) || isVoiceprintNonOwnerActive(sessionId)) return null;
  return sessionsById.get(sessionId)?.cue ?? null;
}

/** Install non-blocking, fail-open sentient calibration loading at live call start. */
export function installSentientCalibrationRuntime(
  input: LiveCallBehaviorsInput,
  env: Env = process.env,
  deps: CalibrationRuntimeDeps = {}
): (() => void) | null {
  if (!flagOn('SENTIENT_CALIBRATION_RUNTIME', env) || !isValidUserId(input.userId)) return null;
  if (sessionsById.size >= MAX_SESSIONS) {
    const oldest = sessionsById.keys().next().value;
    if (oldest !== undefined) sessionsById.delete(oldest);
  }
  const state: SessionCalibrationState = { cue: null, active: true };
  sessionsById.set(input.sessionId, state);

  const nowMs = (deps.nowMs ?? Date.now)();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), deps.timeoutMs ?? LOAD_TIMEOUT_MS);
    timer.unref?.();
  });

  void Promise.race([(deps.readSnapshot ?? readLatestCalibrationDoc)(input.userId), timeout])
    .then((raw) => {
      if (!state.active || raw === null || raw === undefined) return;
      const validated = parseValidatedSnapshot(raw, nowMs);
      if (!validated) return;
      const { cue, topArm } = buildCalibrationCue(validated);
      state.cue = cue;
      if (cue) {
        log.info(
          {
            sessionId: input.sessionId,
            samples: validated.sampleCount,
            topArm,
            autonomyGuardrailActive: validated.autonomyGuardrailActive,
            overconfidenceClamped: validated.overconfidenceClamped,
          },
          'SENTIENT_CALIBRATION_RUNTIME_LOADED'
        );
      }
    })
    .catch(() => undefined)
    .finally(() => {
      if (timer) clearTimeout(timer);
      timer = null;
    });

  const detach = (): void => {
    state.active = false;
    state.cue = null;
    if (timer) clearTimeout(timer);
    timer = null;
    if (sessionsById.get(input.sessionId) === state) sessionsById.delete(input.sessionId);
  };
  input.cleanupFunctions.push(detach);
  return detach;
}
