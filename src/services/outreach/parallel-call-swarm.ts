/**
 * Parallel "Chief-of-Staff" Outbound Call Swarm (`PARALLEL_CALL_SWARM`, off by default).
 *
 * Fans out up to 4 concurrent outbound outreach calls (e.g., 3 dental clinics for a
 * same-day appointment), races them safely with per-leg `AbortController`s, and the
 * instant any leg achieves the objective:
 * 1. Atomically locks the winning leg (preventing double-booking).
 * 2. Aborts & cancels all remaining in-flight legs immediately.
 * 3. Fires the `onWinner` live callback so Ferni reports the result directly into the
 *    owner's active call via `LIVE_ASSISTANT_UPDATES`.
 *
 * @module services/outreach/parallel-call-swarm
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'ParallelCallSwarm' });

export function parallelCallSwarmOn(env: Env = process.env): boolean {
  return flagOn('PARALLEL_CALL_SWARM', env);
}

const MAX_SWARM_LEGS = 4;

export interface SwarmTarget {
  readonly id: string;
  readonly name: string;
  readonly phone: string;
  readonly notes?: string;
}

export type SwarmLegState = 'pending' | 'dialing' | 'won' | 'cancelled' | 'failed';

export interface SwarmLegOutcome {
  readonly target: SwarmTarget;
  readonly state: SwarmLegState;
  readonly objectiveAchieved: boolean;
  readonly summary: string;
  readonly confirmationCode?: string;
  readonly durationMs: number;
}

export interface SwarmLegExecutor {
  readonly dialLeg: (
    target: SwarmTarget,
    objective: string,
    signal: AbortSignal
  ) => Promise<{
    readonly objectiveAchieved: boolean;
    readonly summary: string;
    readonly confirmationCode?: string;
  }>;
  readonly cancelLeg?: (target: SwarmTarget, reason: string) => Promise<void> | void;
}

export interface CallSwarmRequest {
  readonly swarmId: string;
  readonly userId: string;
  readonly objective: string;
  readonly targets: readonly SwarmTarget[];
  readonly onWinner?: (winner: SwarmLegOutcome) => Promise<void> | void;
}

export interface CallSwarmResult {
  readonly swarmId: string;
  readonly status: 'won' | 'all_failed' | 'disabled' | 'empty';
  readonly winner: SwarmLegOutcome | null;
  readonly legs: readonly SwarmLegOutcome[];
  readonly cancelledCount: number;
  readonly elapsedMs: number;
}

interface SwarmCoordinator {
  winner: SwarmLegOutcome | null;
  cancelledCount: number;
  readonly controllers: Map<string, AbortController>;
  readonly targets: readonly SwarmTarget[];
}

async function cancelLosingLegs(
  coord: SwarmCoordinator,
  winnerId: string,
  executor: SwarmLegExecutor
): Promise<void> {
  const cancelOps: Array<Promise<void>> = [];
  for (const target of coord.targets) {
    if (target.id === winnerId) continue;
    const ac = coord.controllers.get(target.id);
    if (ac && !ac.signal.aborted) {
      ac.abort('swarm_winner_found');
      coord.cancelledCount += 1;
      if (executor.cancelLeg) {
        cancelOps.push(
          Promise.resolve(executor.cancelLeg(target, 'swarm_winner_found')).catch(() => undefined)
        );
      }
    }
  }
  await Promise.all(cancelOps);
}

async function executeSwarmLeg(
  target: SwarmTarget,
  request: CallSwarmRequest,
  executor: SwarmLegExecutor,
  coord: SwarmCoordinator
): Promise<SwarmLegOutcome> {
  const legStart = Date.now();
  const ac = coord.controllers.get(target.id);
  if (!ac) {
    return {
      target,
      state: 'failed',
      objectiveAchieved: false,
      summary: 'Missing abort controller',
      durationMs: 0,
    };
  }
  try {
    const res = await executor.dialLeg(target, request.objective, ac.signal);
    const durationMs = Date.now() - legStart;
    if (ac.signal.aborted) {
      return {
        target,
        state: 'cancelled',
        objectiveAchieved: false,
        summary: 'Cancelled after another call succeeded',
        durationMs,
      };
    }
    if (res.objectiveAchieved && coord.winner === null) {
      const winOutcome: SwarmLegOutcome = {
        target,
        state: 'won',
        objectiveAchieved: true,
        summary: res.summary,
        confirmationCode: res.confirmationCode,
        durationMs,
      };
      coord.winner = winOutcome;
      await cancelLosingLegs(coord, target.id, executor);
      await Promise.resolve(request.onWinner?.(winOutcome)).catch(() => undefined);
      return winOutcome;
    }
    return {
      target,
      state: coord.winner !== null ? 'cancelled' : 'failed',
      objectiveAchieved: false,
      summary: res.summary,
      durationMs,
    };
  } catch (error) {
    return {
      target,
      state: ac.signal.aborted ? 'cancelled' : 'failed',
      objectiveAchieved: false,
      summary: ac.signal.aborted ? 'Cancelled after winner locked' : String(error),
      durationMs: Date.now() - legStart,
    };
  }
}

/**
 * Execute a parallel chief-of-staff call swarm with atomic first-win lock and
 * automatic cancellation of losing/in-flight legs.
 */
export async function runParallelCallSwarm(
  request: CallSwarmRequest,
  executor: SwarmLegExecutor,
  env: Env = process.env
): Promise<CallSwarmResult> {
  const startedAt = Date.now();
  if (!parallelCallSwarmOn(env)) {
    return {
      swarmId: request.swarmId,
      status: 'disabled',
      winner: null,
      legs: [],
      cancelledCount: 0,
      elapsedMs: 0,
    };
  }
  const capped = request.targets.slice(0, MAX_SWARM_LEGS);
  if (capped.length === 0) {
    return {
      swarmId: request.swarmId,
      status: 'empty',
      winner: null,
      legs: [],
      cancelledCount: 0,
      elapsedMs: 0,
    };
  }

  const controllers = new Map<string, AbortController>();
  for (const t of capped) controllers.set(t.id, new AbortController());
  const coord: SwarmCoordinator = { winner: null, cancelledCount: 0, controllers, targets: capped };

  log.info(
    { swarmId: request.swarmId, userId: request.userId, legCount: capped.length },
    'PARALLEL_CALL_SWARM_START'
  );
  const legs = await Promise.all(
    capped.map(async (t) => executeSwarmLeg(t, request, executor, coord))
  );
  const elapsedMs = Date.now() - startedAt;
  log.info(
    {
      swarmId: request.swarmId,
      won: coord.winner !== null,
      cancelledCount: coord.cancelledCount,
      elapsedMs,
    },
    'PARALLEL_CALL_SWARM_COMPLETE'
  );
  return {
    swarmId: request.swarmId,
    status: coord.winner ? 'won' : 'all_failed',
    winner: coord.winner,
    legs,
    cancelledCount: coord.cancelledCount,
    elapsedMs,
  };
}
