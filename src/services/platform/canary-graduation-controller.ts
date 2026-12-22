/**
 * Automated Canary-Graduation & Auto-Rollback Controller (`AUTO_CANARY_GRADUATION`).
 *
 * Closes the ship -> measure -> graduate/rollback loop by pairing:
 * - Firestore `feature_rollouts` ring configs (`off` -> `owner` -> `5%` -> `25%` -> `100%`),
 * - `bq-eval-drift.ts` (live 7-day rolling drift across `ferni_events.eval_results`), and
 * - `webrtc-quality-store.ts` (live perceptual MOS audio health).
 *
 * Off by default unless `AUTO_CANARY_GRADUATION=on`. Fail-safe: rolls back immediately on
 * eval drift or degraded perceptual MOS; never promotes without positive drift-free signal
 * and a full per-ring soak window. Zero PII in logs or Firestore writes.
 *
 * @module services/platform/canary-graduation-controller
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { FLAG_MANIFEST, type FlagName } from '../../config/flag-manifest.js';
import { createLogger } from '../../utils/safe-logger.js';
import { readEvalDriftFromBq, type EvalDriftSummary } from '../analytics/bq-eval-drift.js';
import {
  getWebRtcQualitySummary,
  type WebRtcQualitySummary,
} from '../analytics/webrtc-quality-store.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { safeSet } from '../../utils/safe-firestore.js';

const log = createLogger({ module: 'CanaryGraduationController' });

const ROLLOUT_COLLECTION = 'feature_rollouts';
const GLOBAL_KILL_DOC = '_global_kill_switch';
const ROLLOUT_RINGS = ['off', 'owner', '5%', '25%', '100%'] as const;
const DEFAULT_SOAK_MS = 24 * 60 * 60 * 1000; // 24h soak per ring
const DEFAULT_MIN_MOS = 3.5;
const DEFAULT_MIN_MOS_SAMPLES = 5;

type RolloutRing = (typeof ROLLOUT_RINGS)[number];
type GraduationAction = 'promote' | 'rollback' | 'hold';

interface CanaryFlagConfig {
  readonly flagName: FlagName;
  readonly ring: RolloutRing;
  readonly ownerUserIds: readonly string[];
  readonly killed: boolean;
  readonly updatedAtMs: number;
  readonly version: number;
  readonly reason?: string;
}

interface CanaryRolloutStore {
  getFlagConfig(flagName: FlagName): Promise<CanaryFlagConfig | null>;
  setFlagConfig(config: CanaryFlagConfig): Promise<void>;
  isGlobalKillSwitchActive(): Promise<boolean>;
}

interface CanaryFlagDecision {
  readonly flagName: FlagName;
  readonly action: GraduationAction;
  readonly fromRing: RolloutRing;
  readonly toRing: RolloutRing;
  readonly reason: string;
}

interface CanaryGraduationCycleResult {
  readonly skipped: boolean;
  readonly reason?: string;
  readonly decisions: readonly CanaryFlagDecision[];
}

interface CanaryGraduationDeps {
  readonly store?: CanaryRolloutStore;
  readonly readEvalDrift?: () => Promise<EvalDriftSummary | null>;
  readonly getWebRtcSummary?: (nowMs?: number) => WebRtcQualitySummary;
  readonly nowMs?: () => number;
  readonly soakWindowMs?: number;
  readonly minMos?: number;
  readonly minMosSamples?: number;
  readonly env?: Env;
}

const isValidRing = (v: unknown): v is RolloutRing =>
  typeof v === 'string' && (ROLLOUT_RINGS as readonly string[]).includes(v);

function nextRingOf(ring: RolloutRing): RolloutRing | null {
  const idx = ROLLOUT_RINGS.indexOf(ring);
  return idx >= 0 && idx < ROLLOUT_RINGS.length - 1 ? ROLLOUT_RINGS[idx + 1]! : null;
}

function previousRingOf(ring: RolloutRing): RolloutRing {
  const idx = ROLLOUT_RINGS.indexOf(ring);
  return idx > 0 ? ROLLOUT_RINGS[idx - 1]! : 'off';
}

function createFirestoreCanaryStore(): CanaryRolloutStore {
  const requireDb = (): NonNullable<ReturnType<typeof getFirestoreDb>> => {
    const db = getFirestoreDb();
    if (!db) throw new Error('firestore_unavailable');
    return db;
  };
  return {
    async getFlagConfig(flagName: FlagName): Promise<CanaryFlagConfig | null> {
      const snap = await requireDb().collection(ROLLOUT_COLLECTION).doc(flagName).get();
      if (!snap.exists) return null;
      const d = snap.data() as Record<string, unknown> | undefined;
      if (!d || !isValidRing(d.ring)) return null;
      return {
        flagName,
        ring: d.ring,
        ownerUserIds: Array.isArray(d.ownerUserIds)
          ? d.ownerUserIds.filter((x): x is string => typeof x === 'string')
          : [],
        killed: d.killed === true,
        updatedAtMs: typeof d.updatedAtMs === 'number' ? d.updatedAtMs : 0,
        version: typeof d.version === 'number' ? d.version : 1,
        reason: typeof d.reason === 'string' ? d.reason : undefined,
      };
    },
    async setFlagConfig(config: CanaryFlagConfig): Promise<void> {
      await safeSet(requireDb().collection(ROLLOUT_COLLECTION).doc(config.flagName), {
        ...config,
        ownerUserIds: [...config.ownerUserIds],
        reason: config.reason ?? '',
      });
    },
    async isGlobalKillSwitchActive(): Promise<boolean> {
      const snap = await requireDb().collection(ROLLOUT_COLLECTION).doc(GLOBAL_KILL_DOC).get();
      return snap.exists && snap.data()?.active === true;
    },
  };
}

function parseManagedFlags(env: Env): FlagName[] {
  const raw = env.AUTO_CANARY_FLAGS?.trim();
  if (!raw) return [];
  const out: FlagName[] = [];
  for (const part of raw.split(',')) {
    const name = part.trim();
    if (name && Object.hasOwn(FLAG_MANIFEST, name)) {
      out.push(name as FlagName);
    }
  }
  return out;
}

function detectDegradationReason(
  drift: EvalDriftSummary | null,
  webrtc: WebRtcQualitySummary,
  minMos: number,
  minMosSamples: number
): string | null {
  if (drift && drift.driftedCount > 0) return 'auto_rollback_eval_drift';
  if (
    webrtc.sampleCount >= minMosSamples &&
    webrtc.avgEstimatedMos !== null &&
    webrtc.avgEstimatedMos < minMos
  ) {
    return 'auto_rollback_mos_degraded';
  }
  return null;
}

async function evaluateOneFlag(
  flagName: FlagName,
  store: CanaryRolloutStore,
  drift: EvalDriftSummary | null,
  degradationReason: string | null,
  nowMs: number,
  soakWindowMs: number
): Promise<CanaryFlagDecision | null> {
  const config = await store.getFlagConfig(flagName);
  if (!config || config.killed || config.ring === 'off') return null;

  if (degradationReason) {
    const prevRing = previousRingOf(config.ring);
    await store.setFlagConfig({
      ...config,
      ring: prevRing,
      updatedAtMs: nowMs,
      version: config.version + 1,
      reason: degradationReason,
    });
    log.warn(
      { flagName, fromRing: config.ring, toRing: prevRing, reason: degradationReason },
      'Canary flag rolled back automatically'
    );
    return {
      flagName,
      action: 'rollback',
      fromRing: config.ring,
      toRing: prevRing,
      reason: degradationReason,
    };
  }

  const nextRing = nextRingOf(config.ring);
  if (!nextRing) {
    return {
      flagName,
      action: 'hold',
      fromRing: config.ring,
      toRing: config.ring,
      reason: 'already_full_rollout',
    };
  }
  if (!drift) {
    return {
      flagName,
      action: 'hold',
      fromRing: config.ring,
      toRing: config.ring,
      reason: 'awaiting_eval_signal',
    };
  }
  if (nowMs - config.updatedAtMs < soakWindowMs) {
    return {
      flagName,
      action: 'hold',
      fromRing: config.ring,
      toRing: config.ring,
      reason: 'soak_window_active',
    };
  }

  const promoted: CanaryFlagConfig = {
    ...config,
    ring: nextRing,
    updatedAtMs: nowMs,
    version: config.version + 1,
    reason: 'auto_promote_healthy_canary',
  };
  await store.setFlagConfig(promoted);
  log.info(
    { flagName, fromRing: config.ring, toRing: nextRing, version: promoted.version },
    'Canary flag promoted automatically'
  );
  return {
    flagName,
    action: 'promote',
    fromRing: config.ring,
    toRing: nextRing,
    reason: 'auto_promote_healthy_canary',
  };
}

/**
 * Runs one automated canary-graduation & auto-rollback evaluation cycle.
 * Off by default unless `AUTO_CANARY_GRADUATION=on`. Never throws.
 */
export async function runCanaryGraduationCycle(
  deps: CanaryGraduationDeps = {}
): Promise<CanaryGraduationCycleResult> {
  const env = deps.env ?? process.env;
  if (!flagOn('AUTO_CANARY_GRADUATION', env)) {
    return { skipped: true, reason: 'flag_off', decisions: [] };
  }

  const managedFlags = parseManagedFlags(env);
  if (managedFlags.length === 0) {
    return { skipped: true, reason: 'no_managed_flags', decisions: [] };
  }

  try {
    const store = deps.store ?? createFirestoreCanaryStore();
    if (await store.isGlobalKillSwitchActive()) {
      log.warn('Global rollout kill switch active; skipping canary graduation cycle');
      return { skipped: true, reason: 'global_kill_switch', decisions: [] };
    }

    const nowMs = (deps.nowMs ?? Date.now)();
    const soakWindowMs = deps.soakWindowMs ?? DEFAULT_SOAK_MS;
    const minMos = deps.minMos ?? DEFAULT_MIN_MOS;
    const minMosSamples = deps.minMosSamples ?? DEFAULT_MIN_MOS_SAMPLES;

    const drift = await (deps.readEvalDrift ?? readEvalDriftFromBq)();
    const webrtc = (deps.getWebRtcSummary ?? getWebRtcQualitySummary)(nowMs);
    const degradationReason = detectDegradationReason(drift, webrtc, minMos, minMosSamples);

    const decisions: CanaryFlagDecision[] = [];
    for (const flagName of managedFlags) {
      const decision = await evaluateOneFlag(
        flagName,
        store,
        drift,
        degradationReason,
        nowMs,
        soakWindowMs
      );
      if (decision) decisions.push(decision);
    }

    return { skipped: false, decisions };
  } catch (error) {
    log.warn(
      { errorName: error instanceof Error ? error.name : 'unknown' },
      'Canary graduation cycle failed cleanly'
    );
    return { skipped: true, reason: 'cycle_error', decisions: [] };
  }
}
