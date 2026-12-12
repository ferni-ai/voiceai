/**
 * Instance-scoped circuit state runtime and transitions for Multi-Provider Failover.
 *
 * Pure helpers operating on an instance-owned runtime record (zero module-level state).
 *
 * @module agents/model-provider/provider-failover-circuit
 */

import type { Env } from '../../config/env-flag.js';
import { createLogger, type FallbackLogger } from '../../utils/safe-logger.js';
import {
  DEFAULT_FAILOVER_PROVIDERS,
  type CircuitState,
  type FailoverReason,
  type ModalityCircuitStatus,
  type ModalityProviderPair,
  type ProviderFailoverConfig,
  type ProviderModality,
} from './provider-failover-types.js';

interface MutableCircuitRecord {
  state: CircuitState;
  consecutiveFailures: number;
  halfOpenSuccesses: number;
  totalFailovers: number;
  openedAtMs: number | null;
}

export interface ResolvedFailoverRuntime {
  readonly env: Env;
  readonly now: () => number;
  readonly log: FallbackLogger;
  readonly deadlineMs: number;
  readonly failureThreshold: number;
  readonly openCooldownMs: number;
  readonly probeTimeoutMs: number;
  readonly halfOpenTarget: number;
  readonly pairs: Record<ProviderModality, ModalityProviderPair>;
  readonly circuits: Record<ProviderModality, MutableCircuitRecord>;
}

const DEFAULT_FAILOVER_DEADLINE_MS = 350;
const DEFAULT_FAILURE_THRESHOLD = 2;
const DEFAULT_OPEN_COOLDOWN_MS = 30_000;
const DEFAULT_PROBE_TIMEOUT_MS = 250;
const DEFAULT_HALF_OPEN_SUCCESS_THRESHOLD = 1;

function createInitialCircuit(): MutableCircuitRecord {
  return {
    state: 'closed',
    consecutiveFailures: 0,
    halfOpenSuccesses: 0,
    totalFailovers: 0,
    openedAtMs: null,
  };
}

/** Construct a fresh per-controller runtime with isolated circuit maps. */
export function buildFailoverRuntime(config: ProviderFailoverConfig): ResolvedFailoverRuntime {
  return {
    env: config.env ?? process.env,
    now: config.now ?? ((): number => Date.now()),
    log: config.logger ?? createLogger({ module: 'ProviderFailover' }),
    deadlineMs: config.failoverDeadlineMs ?? DEFAULT_FAILOVER_DEADLINE_MS,
    failureThreshold: Math.max(1, config.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD),
    openCooldownMs: Math.max(1, config.openCooldownMs ?? DEFAULT_OPEN_COOLDOWN_MS),
    probeTimeoutMs: Math.max(10, config.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS),
    halfOpenTarget: Math.max(
      1,
      config.halfOpenSuccessThreshold ?? DEFAULT_HALF_OPEN_SUCCESS_THRESHOLD
    ),
    pairs: {
      stt: config.providers?.stt ?? DEFAULT_FAILOVER_PROVIDERS.stt,
      llm: config.providers?.llm ?? DEFAULT_FAILOVER_PROVIDERS.llm,
      tts: config.providers?.tts ?? DEFAULT_FAILOVER_PROVIDERS.tts,
    },
    circuits: {
      stt: createInitialCircuit(),
      llm: createInitialCircuit(),
      tts: createInitialCircuit(),
    },
  };
}

/** Return an immutable status snapshot for one modality circuit. */
export function snapshotCircuit(
  runtime: ResolvedFailoverRuntime,
  modality: ProviderModality
): ModalityCircuitStatus {
  const circuit = runtime.circuits[modality];
  const pair = runtime.pairs[modality];
  return {
    modality,
    primaryId: pair.primary.id,
    secondaryId: pair.secondary.id,
    state: circuit.state,
    consecutiveFailures: circuit.consecutiveFailures,
    halfOpenSuccesses: circuit.halfOpenSuccesses,
    totalFailovers: circuit.totalFailovers,
    openedAtMs: circuit.openedAtMs,
  };
}

/** Advance a circuit after a successful primary call or synthetic health probe. */
export function recordPrimarySuccess(
  runtime: ResolvedFailoverRuntime,
  modality: ProviderModality
): void {
  const circuit = runtime.circuits[modality];
  circuit.consecutiveFailures = 0;
  if (circuit.state !== 'half_open') return;
  circuit.halfOpenSuccesses += 1;
  if (circuit.halfOpenSuccesses >= runtime.halfOpenTarget) {
    circuit.state = 'closed';
    circuit.halfOpenSuccesses = 0;
    circuit.openedAtMs = null;
    runtime.log.info(
      { modality, providerId: runtime.pairs[modality].primary.id, circuitState: 'closed' },
      'Primary provider recovered'
    );
  }
}

/** Record a primary failure and open the circuit when the trip threshold is met. */
export function recordPrimaryFailure(
  runtime: ResolvedFailoverRuntime,
  modality: ProviderModality,
  reason: FailoverReason
): void {
  const circuit = runtime.circuits[modality];
  circuit.consecutiveFailures += 1;
  circuit.halfOpenSuccesses = 0;
  circuit.totalFailovers += 1;
  if (circuit.state === 'half_open' || circuit.consecutiveFailures >= runtime.failureThreshold) {
    circuit.state = 'open';
    circuit.openedAtMs = runtime.now();
  }
  runtime.log.warn(
    {
      modality,
      primaryId: runtime.pairs[modality].primary.id,
      secondaryId: runtime.pairs[modality].secondary.id,
      reason,
      circuitState: circuit.state,
      consecutiveFailures: circuit.consecutiveFailures,
    },
    'Primary provider failover triggered'
  );
}
