/**
 * Deterministic percentage-ring cohort rollout engine (owner -> 5% -> 25% -> 100%)
 * backed by Firestore remote config and LiveKit room attribute sync so ramps and
 * kill-switches take effect without worker redeploy.
 *
 * Strictly off by default via COHORT_ROLLOUT_ENGINE (byte-identical base env parity).
 *
 * @module services/platform/cohort-rollout-engine
 */
import { createHash } from 'node:crypto';
import { flagOn } from '../../config/env-flag.js';
import type { FlagName } from '../../config/flag-manifest.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { safeSet } from '../../utils/safe-firestore.js';
import { createLogger } from '../../utils/safe-logger.js';

export type RolloutRing = 'off' | 'owner' | '5%' | '25%' | '100%';

export const ROLLOUT_RINGS: readonly RolloutRing[] = ['off', 'owner', '5%', '25%', '100%'];

export const RING_PERCENT: Readonly<Record<RolloutRing, number>> = {
  off: 0,
  owner: 0,
  '5%': 5,
  '25%': 25,
  '100%': 100,
};

export interface FlagRolloutConfig {
  readonly flagName: FlagName;
  readonly ring: RolloutRing;
  readonly killed: boolean;
  readonly ownerUserIds: readonly string[];
  readonly updatedAtMs: number;
  readonly version: number;
  readonly reason?: string;
}

export interface RolloutConfigStore {
  getFlagConfig: (flagName: FlagName) => Promise<FlagRolloutConfig | null>;
  setFlagConfig: (config: FlagRolloutConfig) => Promise<void>;
  isGlobalKillSwitchActive: () => Promise<boolean>;
  setGlobalKillSwitch: (active: boolean, reason: string, updatedAtMs: number) => Promise<void>;
}

export interface LiveKitRoomAttributeSink {
  setAttributes: (attributes: Record<string, string>) => Promise<void>;
}

type RolloutDecisionSource = 'flag_off' | 'base_env' | 'rollout_ring' | 'kill_switch';

export interface RolloutDecision {
  readonly flagName: FlagName;
  readonly enabled: boolean;
  readonly ring: RolloutRing;
  readonly bucket: number;
  readonly source: RolloutDecisionSource;
  readonly reason: string;
}

export interface CohortRolloutEngine {
  evaluateFlag: (
    userId: string,
    flagName: FlagName,
    env?: NodeJS.ProcessEnv
  ) => Promise<RolloutDecision>;
  applyRolloutToEnv: (
    userId: string,
    flagNames: readonly FlagName[],
    baseEnv?: NodeJS.ProcessEnv
  ) => Promise<NodeJS.ProcessEnv>;
  syncRoomAttributes: (
    sink: LiveKitRoomAttributeSink,
    decisions: readonly RolloutDecision[],
    version: number,
    env?: NodeJS.ProcessEnv
  ) => Promise<boolean>;
}

const ROLLOUT_COLLECTION = 'cohort_rollout_configs';
const GLOBAL_KILL_DOC = '__global_kill_switch__';
const log = createLogger({ module: 'cohort-rollout-engine' });

/** Deterministic bucket in [0, 100) derived from sha256(userId + flagName). */
export function computeUserBucket(userId: string, flagName: string): number {
  const digest = createHash('sha256')
    .update(userId + flagName, 'utf8')
    .digest();
  return (digest.readUInt32BE(0) % 10_000) / 100;
}

function userHashPrefix(userId: string): string {
  return createHash('sha256').update(userId, 'utf8').digest('hex').slice(0, 8);
}

/** Monotonic ring predicate across off -> owner -> 5% -> 25% -> 100%. */
export function isUserInRing(
  userId: string,
  flagName: string,
  ring: RolloutRing,
  ownerUserIds: readonly string[]
): boolean {
  if (ring === 'off') return false;
  if (ring === '100%') return true;
  if (ownerUserIds.includes(userId)) return true;
  if (ring === 'owner') return false;
  return computeUserBucket(userId, flagName) < RING_PERCENT[ring];
}

export function nextRolloutRing(ring: RolloutRing): RolloutRing | null {
  const idx = ROLLOUT_RINGS.indexOf(ring);
  return idx >= 0 && idx < ROLLOUT_RINGS.length - 1 ? ROLLOUT_RINGS[idx + 1] : null;
}

export function previousRolloutRing(ring: RolloutRing): RolloutRing {
  const idx = ROLLOUT_RINGS.indexOf(ring);
  return idx <= 0 ? 'off' : ROLLOUT_RINGS[idx - 1];
}

function isRolloutRing(value: unknown): value is RolloutRing {
  return (
    value === 'off' || value === 'owner' || value === '5%' || value === '25%' || value === '100%'
  );
}

function parseFlagConfigDoc(
  flagName: FlagName,
  data: Record<string, unknown> | undefined
): FlagRolloutConfig | null {
  if (!data || !isRolloutRing(data.ring)) return null;
  const rawOwners = Array.isArray(data.ownerUserIds) ? data.ownerUserIds : [];
  return {
    flagName,
    ring: data.ring,
    killed: data.killed === true,
    ownerUserIds: rawOwners.filter((item): item is string => typeof item === 'string'),
    updatedAtMs: typeof data.updatedAtMs === 'number' ? data.updatedAtMs : 0,
    version: typeof data.version === 'number' ? data.version : 1,
    reason: typeof data.reason === 'string' ? data.reason : undefined,
  };
}

/** Firestore-backed remote config store (no worker redeploy needed for ramp or kill). */
export function createFirestoreRolloutConfigStore(
  collectionName = ROLLOUT_COLLECTION
): RolloutConfigStore {
  const requireDb = (): NonNullable<ReturnType<typeof getFirestoreDb>> => {
    const db = getFirestoreDb();
    if (!db) throw new Error('firestore_unavailable');
    return db;
  };
  return {
    async getFlagConfig(flagName: FlagName): Promise<FlagRolloutConfig | null> {
      const snap = await requireDb().collection(collectionName).doc(flagName).get();
      return snap.exists ? parseFlagConfigDoc(flagName, snap.data()) : null;
    },
    async setFlagConfig(config: FlagRolloutConfig): Promise<void> {
      await safeSet(requireDb().collection(collectionName).doc(config.flagName), {
        ...config,
        ownerUserIds: [...config.ownerUserIds],
        reason: config.reason ?? '',
      });
    },
    async isGlobalKillSwitchActive(): Promise<boolean> {
      const snap = await requireDb().collection(collectionName).doc(GLOBAL_KILL_DOC).get();
      return snap.exists && snap.data()?.active === true;
    },
    async setGlobalKillSwitch(active: boolean, reason: string, updatedAtMs: number): Promise<void> {
      await safeSet(requireDb().collection(collectionName).doc(GLOBAL_KILL_DOC), {
        active,
        reason,
        updatedAtMs,
      });
    },
  };
}

/** Build LiveKit room attribute payload for dynamic rollout sync (zero PII). */
export function buildRolloutRoomAttributes(
  decisions: readonly RolloutDecision[],
  version: number
): Record<string, string> {
  const sorted = [...decisions].sort((a, b) => a.flagName.localeCompare(b.flagName));
  const flags: Record<string, 'on' | 'off'> = {};
  let anyKilled = false;
  for (const d of sorted) {
    flags[d.flagName] = d.enabled ? 'on' : 'off';
    if (d.source === 'kill_switch') anyKilled = true;
  }
  return {
    'ferni.rollout.v': String(version),
    'ferni.rollout.flags': JSON.stringify(flags),
    'ferni.rollout.killed': anyKilled ? 'true' : 'false',
  };
}

const failClosed = (flagName: FlagName, bucket: number, reason: string): RolloutDecision => ({
  flagName,
  enabled: false,
  ring: 'off',
  bucket,
  source: 'kill_switch',
  reason,
});

async function evaluateWithStore(
  store: RolloutConfigStore,
  userId: string,
  flagName: FlagName,
  env: NodeJS.ProcessEnv
): Promise<RolloutDecision> {
  const bucket = computeUserBucket(userId, flagName);
  if (!flagOn('COHORT_ROLLOUT_ENGINE', env)) {
    const enabled = flagOn(flagName, env);
    return { flagName, enabled, ring: 'off', bucket, source: 'flag_off', reason: 'engine_off' };
  }

  const token = userHashPrefix(userId);
  try {
    if (await store.isGlobalKillSwitchActive()) {
      log.warn({ flagName, userHashPrefix: token, reason: 'global_kill_switch' }, 'Rollout killed');
      return failClosed(flagName, bucket, 'global_kill_switch');
    }

    const config = await store.getFlagConfig(flagName);
    if (!config) {
      const enabled = flagOn(flagName, env);
      return { flagName, enabled, ring: 'off', bucket, source: 'base_env', reason: 'unmanaged' };
    }

    if (config.killed) {
      const reason = config.reason ?? 'flag_kill_switch';
      log.warn({ flagName, userHashPrefix: token, reason }, 'Rollout flag killed');
      return failClosed(flagName, bucket, reason);
    }

    const enabled = isUserInRing(userId, flagName, config.ring, config.ownerUserIds);
    log.info(
      { flagName, ring: config.ring, enabled, userHashPrefix: token, version: config.version },
      'Cohort rollout ring evaluated'
    );
    return { flagName, enabled, ring: config.ring, bucket, source: 'rollout_ring', reason: 'ok' };
  } catch (err) {
    log.error(
      { flagName, userHashPrefix: token, errorName: err instanceof Error ? err.name : 'unknown' },
      'Cohort rollout store failed; failing closed'
    );
    return failClosed(flagName, bucket, 'store_error_fail_closed');
  }
}

export function createCohortRolloutEngine(store: RolloutConfigStore): CohortRolloutEngine {
  return {
    async evaluateFlag(
      userId: string,
      flagName: FlagName,
      env: NodeJS.ProcessEnv = process.env
    ): Promise<RolloutDecision> {
      return evaluateWithStore(store, userId, flagName, env);
    },

    async applyRolloutToEnv(
      userId: string,
      flagNames: readonly FlagName[],
      baseEnv: NodeJS.ProcessEnv = process.env
    ): Promise<NodeJS.ProcessEnv> {
      if (!flagOn('COHORT_ROLLOUT_ENGINE', baseEnv)) return { ...baseEnv };
      const nextEnv: NodeJS.ProcessEnv = { ...baseEnv };
      const decisions = await Promise.all(
        flagNames.map(async (name) => evaluateWithStore(store, userId, name, baseEnv))
      );
      for (const d of decisions) {
        if (d.source === 'rollout_ring' || d.source === 'kill_switch') {
          nextEnv[d.flagName] = d.enabled ? 'on' : 'off';
        }
      }
      return nextEnv;
    },

    async syncRoomAttributes(
      sink: LiveKitRoomAttributeSink,
      decisions: readonly RolloutDecision[],
      version: number,
      env: NodeJS.ProcessEnv = process.env
    ): Promise<boolean> {
      if (!flagOn('COHORT_ROLLOUT_ENGINE', env)) return false;
      const attrs = buildRolloutRoomAttributes(decisions, version);
      await sink.setAttributes(attrs);
      log.info(
        { version, flagCount: decisions.length, killed: attrs['ferni.rollout.killed'] },
        'Cohort rollout attributes synced to room'
      );
      return true;
    },
  };
}
