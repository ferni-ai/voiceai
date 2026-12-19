/**
 * Automated rollout SLO monitor: reads BigQuery live SLO metrics to
 * auto-advance eligible non-crisis batches and auto-revert in <60s on SLO burn.
 *
 * Strictly refuses auto-promoting crisis-lane flags without explicit
 * crisisOwnerApproved: true. Off by default via COHORT_ROLLOUT_ENGINE.
 *
 * @module services/platform/rollout-slo-monitor
 */
import { flagOn } from '../../config/env-flag.js';
import type { FlagName } from '../../config/flag-manifest.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  buildRolloutRoomAttributes,
  nextRolloutRing,
  type FlagRolloutConfig,
  type LiveKitRoomAttributeSink,
  type RolloutConfigStore,
  type RolloutDecision,
  type RolloutRing,
} from './cohort-rollout-engine.js';
import {
  DEFAULT_SLO_THRESHOLDS,
  evaluateSloHealth,
  type LiveSloSnapshot,
  type SloDataProvider,
  type SloThresholds,
} from './rollout-slo-bigquery.js';

type RolloutAutonomyLane = 'none' | 'privacy' | 'evaluator' | 'crisis';

export const SLO_REVERT_BUDGET_MS = 60_000;

interface RolloutBatchItem {
  readonly flagName: FlagName;
  readonly lane: RolloutAutonomyLane;
  readonly crisisOwnerApproved?: boolean;
  readonly ownerUserIds?: readonly string[];
  readonly soakElapsedMs: number;
  readonly minSoakMs: number;
}

export interface RolloutBatchSpec {
  readonly batchId: string;
  readonly flags: readonly RolloutBatchItem[];
  readonly windowMinutes?: number;
}

type FlagEvaluationActionKind =
  | 'advanced'
  | 'reverted'
  | 'refused_crisis_approval_required'
  | 'held_killed'
  | 'soak_pending'
  | 'already_full';

interface FlagEvaluationAction {
  readonly flagName: FlagName;
  readonly action: FlagEvaluationActionKind;
  readonly fromRing: RolloutRing;
  readonly toRing: RolloutRing;
  readonly reason: string;
}

interface BatchEvaluationReport {
  readonly batchId: string;
  readonly status: 'flag_off' | 'healthy' | 'slo_burn_reverted' | 'provider_error_reverted';
  readonly breaches: readonly string[];
  readonly actions: readonly FlagEvaluationAction[];
  readonly elapsedMs: number;
  readonly withinSloRevertBudget: boolean;
}

export interface RolloutSloMonitorOptions {
  readonly store: RolloutConfigStore;
  readonly sloProvider: SloDataProvider;
  readonly thresholds?: SloThresholds;
  readonly roomSink?: LiveKitRoomAttributeSink;
  readonly nowMs?: () => number;
}

interface RolloutSloMonitor {
  evaluateBatch: (
    batch: RolloutBatchSpec,
    env?: NodeJS.ProcessEnv
  ) => Promise<BatchEvaluationReport>;
}

const DEFAULT_WINDOW_MINUTES = 15;
const log = createLogger({ module: 'rollout-slo-monitor' });

async function revertBatchFlags(
  store: RolloutConfigStore,
  batch: RolloutBatchSpec,
  reason: string,
  timestampMs: number,
  roomSink?: LiveKitRoomAttributeSink
): Promise<FlagEvaluationAction[]> {
  const actions = await Promise.all(
    batch.flags.map(async (item): Promise<FlagEvaluationAction> => {
      const existing = await store.getFlagConfig(item.flagName);
      const fromRing = existing?.ring ?? 'off';
      const nextConfig: FlagRolloutConfig = {
        flagName: item.flagName,
        ring: 'off',
        killed: true,
        ownerUserIds: existing?.ownerUserIds ?? item.ownerUserIds ?? [],
        updatedAtMs: timestampMs,
        version: (existing?.version ?? 0) + 1,
        reason,
      };
      await store.setFlagConfig(nextConfig);
      return { flagName: item.flagName, action: 'reverted', fromRing, toRing: 'off', reason };
    })
  );

  if (roomSink) {
    const decisions: RolloutDecision[] = actions.map((a) => ({
      flagName: a.flagName,
      enabled: false,
      ring: 'off',
      bucket: 0,
      source: 'kill_switch',
      reason,
    }));
    await roomSink.setAttributes(buildRolloutRoomAttributes(decisions, timestampMs));
  }
  return actions;
}

async function evaluateHealthyItem(
  store: RolloutConfigStore,
  item: RolloutBatchItem,
  timestampMs: number
): Promise<FlagEvaluationAction> {
  const existing = await store.getFlagConfig(item.flagName);
  const currentRing = existing?.ring ?? 'off';
  if (existing?.killed) {
    return {
      flagName: item.flagName,
      action: 'held_killed',
      fromRing: currentRing,
      toRing: currentRing,
      reason: 'kill_switch_active',
    };
  }
  if (item.lane === 'crisis' && item.crisisOwnerApproved !== true) {
    return {
      flagName: item.flagName,
      action: 'refused_crisis_approval_required',
      fromRing: currentRing,
      toRing: currentRing,
      reason: 'crisis_owner_approval_required',
    };
  }
  if (item.soakElapsedMs < item.minSoakMs) {
    return {
      flagName: item.flagName,
      action: 'soak_pending',
      fromRing: currentRing,
      toRing: currentRing,
      reason: 'soak_window_incomplete',
    };
  }
  const targetRing = nextRolloutRing(currentRing);
  if (!targetRing) {
    return {
      flagName: item.flagName,
      action: 'already_full',
      fromRing: currentRing,
      toRing: currentRing,
      reason: 'at_100_percent',
    };
  }
  await store.setFlagConfig({
    flagName: item.flagName,
    ring: targetRing,
    killed: false,
    ownerUserIds: existing?.ownerUserIds ?? item.ownerUserIds ?? [],
    updatedAtMs: timestampMs,
    version: (existing?.version ?? 0) + 1,
    reason: 'slo_healthy_auto_advance',
  });
  return {
    flagName: item.flagName,
    action: 'advanced',
    fromRing: currentRing,
    toRing: targetRing,
    reason: 'slo_healthy_auto_advance',
  };
}

async function buildRevertReport(
  options: RolloutSloMonitorOptions,
  batch: RolloutBatchSpec,
  status: 'slo_burn_reverted' | 'provider_error_reverted',
  breaches: readonly string[],
  startedAtMs: number
): Promise<BatchEvaluationReport> {
  const nowMs = options.nowMs ?? ((): number => Date.now());
  const reason = `${status}:${breaches.join(',')}`;
  const actions = await revertBatchFlags(options.store, batch, reason, nowMs(), options.roomSink);
  const elapsedMs = Math.max(0, nowMs() - startedAtMs);
  if (status === 'provider_error_reverted') {
    log.error(
      { batchId: batch.batchId, revertedCount: actions.length, elapsedMs },
      'SLO provider error; auto-reverted batch fail-closed'
    );
  } else {
    log.warn(
      { batchId: batch.batchId, breaches, revertedCount: actions.length, elapsedMs },
      'SLO burn detected; auto-reverted rollout batch'
    );
  }
  return {
    batchId: batch.batchId,
    status,
    breaches,
    actions,
    elapsedMs,
    withinSloRevertBudget: elapsedMs < SLO_REVERT_BUDGET_MS,
  };
}

async function runBatchEvaluation(
  options: RolloutSloMonitorOptions,
  batch: RolloutBatchSpec,
  env: NodeJS.ProcessEnv
): Promise<BatchEvaluationReport> {
  if (!flagOn('COHORT_ROLLOUT_ENGINE', env)) {
    return {
      batchId: batch.batchId,
      status: 'flag_off',
      breaches: [],
      actions: [],
      elapsedMs: 0,
      withinSloRevertBudget: true,
    };
  }

  const thresholds = options.thresholds ?? DEFAULT_SLO_THRESHOLDS;
  const nowMs = options.nowMs ?? ((): number => Date.now());
  const startedAtMs = nowMs();

  let snapshot: LiveSloSnapshot;
  try {
    snapshot = await options.sloProvider.fetchLiveSlo(
      batch.batchId,
      batch.windowMinutes ?? DEFAULT_WINDOW_MINUTES
    );
  } catch {
    return buildRevertReport(
      options,
      batch,
      'provider_error_reverted',
      ['slo_provider_unavailable'],
      startedAtMs
    );
  }

  const health = evaluateSloHealth(snapshot, thresholds);
  if (!health.healthy) {
    return buildRevertReport(options, batch, 'slo_burn_reverted', health.breaches, startedAtMs);
  }

  const timestampMs = nowMs();
  const actions = await Promise.all(
    batch.flags.map(async (item) => evaluateHealthyItem(options.store, item, timestampMs))
  );
  const elapsedMs = Math.max(0, nowMs() - startedAtMs);
  log.info(
    {
      batchId: batch.batchId,
      advancedCount: actions.filter((a) => a.action === 'advanced').length,
      refusedCount: actions.filter((a) => a.action === 'refused_crisis_approval_required').length,
      elapsedMs,
    },
    'SLO healthy; rollout batch evaluated'
  );
  return {
    batchId: batch.batchId,
    status: 'healthy',
    breaches: [],
    actions,
    elapsedMs,
    withinSloRevertBudget: elapsedMs < SLO_REVERT_BUDGET_MS,
  };
}

export function createRolloutSloMonitor(options: RolloutSloMonitorOptions): RolloutSloMonitor {
  return {
    async evaluateBatch(
      batch: RolloutBatchSpec,
      env: NodeJS.ProcessEnv = process.env
    ): Promise<BatchEvaluationReport> {
      return runBatchEvaluation(options, batch, env);
    },
  };
}
