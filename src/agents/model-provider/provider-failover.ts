/**
 * Sub-500ms Active-Active Multi-Provider Failover Controller.
 *
 * Provides deterministic circuit-breaker failover across 2 STT, 2 LLM (Vertex primary
 * + secondary ZDR), and 2 TTS providers with configurable latency deadline, consecutive
 * failure / 503 stall trip thresholds, and half-open synthetic health probe recovery.
 *
 * Pure instance-scoped factory (zero module-level per-caller mutable state).
 * Strict flag-off parity: MULTI_PROVIDER_FAILOVER=off routes directly to primary.
 * Zero-PII structured logging (only modality, provider ids, reason codes, and timings).
 *
 * @module agents/model-provider/provider-failover
 */

import { flagOn } from '../../config/env-flag.js';
import {
  buildFailoverRuntime,
  recordPrimaryFailure,
  recordPrimarySuccess,
  snapshotCircuit,
  type ResolvedFailoverRuntime,
} from './provider-failover-circuit.js';
import {
  classifyFailureReason,
  ProviderFailoverExhaustedError,
  runWithDeadline,
  type FailoverExecutionResult,
  type FailoverReason,
  type HealthProbeOutcome,
  type ModalityCircuitStatus,
  type ProviderFailoverConfig,
  type ProviderFailoverController,
  type ProviderFailoverHandlers,
  type ProviderModality,
} from './provider-failover-types.js';

export type {
  ProviderFailoverConfig,
  ProviderFailoverController,
  ProviderModality,
} from './provider-failover-types.js';
export {
  DEFAULT_FAILOVER_PROVIDERS,
  ProviderFailoverExhaustedError,
} from './provider-failover-types.js';

async function runSecondaryFallback<T>(params: {
  readonly runtime: ResolvedFailoverRuntime;
  readonly modality: ProviderModality;
  readonly handlers: ProviderFailoverHandlers<T>;
  readonly primaryReason: FailoverReason;
  readonly startedAtMs: number;
}): Promise<FailoverExecutionResult<T>> {
  const { runtime, modality, handlers, primaryReason, startedAtMs } = params;
  const controller = new AbortController();
  try {
    const value = await handlers.secondary(controller.signal);
    return {
      value,
      modality,
      providerId: runtime.pairs[modality].secondary.id,
      role: 'secondary',
      failedOver: true,
      failoverReason: primaryReason,
      latencyMs: Math.max(0, runtime.now() - startedAtMs),
      circuitState: runtime.circuits[modality].state,
      failoverActive: true,
    };
  } catch (secondaryError) {
    const secondaryReason = classifyFailureReason(secondaryError);
    const latencyMs = Math.max(0, runtime.now() - startedAtMs);
    runtime.log.error(
      {
        modality,
        primaryId: runtime.pairs[modality].primary.id,
        secondaryId: runtime.pairs[modality].secondary.id,
        primaryReason,
        secondaryReason,
        latencyMs,
      },
      'Secondary provider failed after failover'
    );
    throw new ProviderFailoverExhaustedError({
      modality,
      primaryReason,
      secondaryReason,
      latencyMs,
    });
  }
}

async function executeWithCircuit<T>(
  runtime: ResolvedFailoverRuntime,
  modality: ProviderModality,
  handlers: ProviderFailoverHandlers<T>,
  startedAtMs: number
): Promise<FailoverExecutionResult<T>> {
  const circuit = runtime.circuits[modality];
  if (circuit.state === 'open') {
    const elapsed = circuit.openedAtMs === null ? 0 : runtime.now() - circuit.openedAtMs;
    if (elapsed < runtime.openCooldownMs) {
      circuit.totalFailovers += 1;
      return runSecondaryFallback({
        runtime,
        modality,
        handlers,
        primaryReason: 'circuit_open',
        startedAtMs,
      });
    }
    circuit.state = 'half_open';
    circuit.halfOpenSuccesses = 0;
  }

  try {
    const value = await runWithDeadline(handlers.primary, runtime.deadlineMs);
    recordPrimarySuccess(runtime, modality);
    return {
      value,
      modality,
      providerId: runtime.pairs[modality].primary.id,
      role: 'primary',
      failedOver: false,
      latencyMs: Math.max(0, runtime.now() - startedAtMs),
      circuitState: circuit.state,
      failoverActive: true,
    };
  } catch (primaryError) {
    const reason = classifyFailureReason(primaryError);
    recordPrimaryFailure(runtime, modality, reason);
    return runSecondaryFallback({
      runtime,
      modality,
      handlers,
      primaryReason: reason,
      startedAtMs,
    });
  }
}

async function executeHealthProbe(
  runtime: ResolvedFailoverRuntime,
  modality: ProviderModality,
  probe: (signal: AbortSignal) => Promise<boolean>
): Promise<HealthProbeOutcome> {
  const startedAtMs = runtime.now();
  const circuit = runtime.circuits[modality];
  if (circuit.state === 'open') {
    const elapsed = circuit.openedAtMs === null ? 0 : startedAtMs - circuit.openedAtMs;
    if (elapsed >= runtime.openCooldownMs) {
      circuit.state = 'half_open';
      circuit.halfOpenSuccesses = 0;
    }
  }

  let healthy: boolean;
  try {
    healthy = await runWithDeadline(probe, runtime.probeTimeoutMs);
  } catch {
    healthy = false;
  }

  if (healthy) {
    recordPrimarySuccess(runtime, modality);
  } else if (circuit.state === 'half_open' || circuit.state === 'open') {
    circuit.state = 'open';
    circuit.openedAtMs = runtime.now();
    circuit.halfOpenSuccesses = 0;
    runtime.log.warn(
      { modality, providerId: runtime.pairs[modality].primary.id, circuitState: 'open' },
      'Synthetic health probe failed; circuit remains open'
    );
  }

  return {
    modality,
    providerId: runtime.pairs[modality].primary.id,
    healthy,
    latencyMs: Math.max(0, runtime.now() - startedAtMs),
    circuitState: circuit.state,
  };
}

/** Create an instance-scoped multi-provider failover controller (zero module-level state). */
export function createProviderFailoverController(
  config: ProviderFailoverConfig = {}
): ProviderFailoverController {
  const runtime = buildFailoverRuntime(config);
  const isEnabled = (): boolean => flagOn('MULTI_PROVIDER_FAILOVER', runtime.env);

  const execute = async <T>(
    modality: ProviderModality,
    handlers: ProviderFailoverHandlers<T>
  ): Promise<FailoverExecutionResult<T>> => {
    const startedAtMs = runtime.now();
    if (!isEnabled()) {
      const directController = new AbortController();
      const value = await handlers.primary(directController.signal);
      return {
        value,
        modality,
        providerId: runtime.pairs[modality].primary.id,
        role: 'primary',
        failedOver: false,
        latencyMs: Math.max(0, runtime.now() - startedAtMs),
        circuitState: 'closed',
        failoverActive: false,
      };
    }
    return executeWithCircuit(runtime, modality, handlers, startedAtMs);
  };

  return {
    isEnabled,
    execute,
    runHealthProbe: async (modality, probe): Promise<HealthProbeOutcome> =>
      executeHealthProbe(runtime, modality, probe),
    getStatus: (modality: ProviderModality): ModalityCircuitStatus =>
      snapshotCircuit(runtime, modality),
    getAllStatuses: (): Readonly<Record<ProviderModality, ModalityCircuitStatus>> => ({
      stt: snapshotCircuit(runtime, 'stt'),
      llm: snapshotCircuit(runtime, 'llm'),
      tts: snapshotCircuit(runtime, 'tts'),
    }),
  };
}
