/**
 * Types, default provider pairs, error classification, and deadline helper
 * for the sub-500ms Active-Active Multi-Provider Failover Controller.
 *
 * Pure module with zero mutable state.
 *
 * @module agents/model-provider/provider-failover-types
 */

import type { Env } from '../../config/env-flag.js';
import type { FallbackLogger } from '../../utils/safe-logger.js';

export type ProviderModality = 'stt' | 'llm' | 'tts';
type ProviderRole = 'primary' | 'secondary';
export type CircuitState = 'closed' | 'open' | 'half_open';
export type FailoverReason = 'http_503' | 'deadline_exceeded' | 'provider_error' | 'circuit_open';

interface ProviderEndpointSpec {
  readonly id: string;
  readonly role: ProviderRole;
  readonly zeroDataRetention: boolean;
}

export interface ModalityProviderPair {
  readonly primary: ProviderEndpointSpec;
  readonly secondary: ProviderEndpointSpec;
}

export interface ProviderFailoverHandlers<T> {
  readonly primary: (signal: AbortSignal) => Promise<T>;
  readonly secondary: (signal: AbortSignal) => Promise<T>;
}

export interface FailoverExecutionResult<T> {
  readonly value: T;
  readonly modality: ProviderModality;
  readonly providerId: string;
  readonly role: ProviderRole;
  readonly failedOver: boolean;
  readonly failoverReason?: FailoverReason;
  readonly latencyMs: number;
  readonly circuitState: CircuitState;
  readonly failoverActive: boolean;
}

export interface ModalityCircuitStatus {
  readonly modality: ProviderModality;
  readonly primaryId: string;
  readonly secondaryId: string;
  readonly state: CircuitState;
  readonly consecutiveFailures: number;
  readonly halfOpenSuccesses: number;
  readonly totalFailovers: number;
  readonly openedAtMs: number | null;
}

export interface HealthProbeOutcome {
  readonly modality: ProviderModality;
  readonly providerId: string;
  readonly healthy: boolean;
  readonly latencyMs: number;
  readonly circuitState: CircuitState;
}

export interface ProviderFailoverConfig {
  readonly env?: Env;
  readonly now?: () => number;
  readonly logger?: FallbackLogger;
  readonly providers?: Partial<Record<ProviderModality, ModalityProviderPair>>;
  readonly failoverDeadlineMs?: number;
  readonly failureThreshold?: number;
  readonly openCooldownMs?: number;
  readonly probeTimeoutMs?: number;
  readonly halfOpenSuccessThreshold?: number;
}

export interface ProviderFailoverController {
  readonly isEnabled: () => boolean;
  readonly execute: <T>(
    modality: ProviderModality,
    handlers: ProviderFailoverHandlers<T>
  ) => Promise<FailoverExecutionResult<T>>;
  readonly runHealthProbe: (
    modality: ProviderModality,
    probe: (signal: AbortSignal) => Promise<boolean>
  ) => Promise<HealthProbeOutcome>;
  readonly getStatus: (modality: ProviderModality) => ModalityCircuitStatus;
  readonly getAllStatuses: () => Readonly<Record<ProviderModality, ModalityCircuitStatus>>;
}

export class ProviderFailoverExhaustedError extends Error {
  readonly modality: ProviderModality;
  readonly primaryReason: FailoverReason;
  readonly secondaryReason: FailoverReason;
  readonly latencyMs: number;

  constructor(params: {
    readonly modality: ProviderModality;
    readonly primaryReason: FailoverReason;
    readonly secondaryReason: FailoverReason;
    readonly latencyMs: number;
  }) {
    super(`All providers failed for ${params.modality}`);
    this.name = 'ProviderFailoverExhaustedError';
    this.modality = params.modality;
    this.primaryReason = params.primaryReason;
    this.secondaryReason = params.secondaryReason;
    this.latencyMs = params.latencyMs;
  }
}

export const DEFAULT_FAILOVER_PROVIDERS: Readonly<Record<ProviderModality, ModalityProviderPair>> =
  {
    stt: {
      primary: { id: 'cartesia-ink-2', role: 'primary', zeroDataRetention: true },
      secondary: { id: 'deepgram-nova-3-zdr', role: 'secondary', zeroDataRetention: true },
    },
    llm: {
      primary: { id: 'vertex-gemini-3.5-flash', role: 'primary', zeroDataRetention: true },
      secondary: { id: 'secondary-zdr-llm', role: 'secondary', zeroDataRetention: true },
    },
    tts: {
      primary: { id: 'cartesia-sonic-3', role: 'primary', zeroDataRetention: true },
      secondary: { id: 'sonata-tts-secondary', role: 'secondary', zeroDataRetention: true },
    },
  } as const;

class DeadlineExceededError extends Error {
  constructor(deadlineMs: number) {
    super(`Provider exceeded ${deadlineMs}ms deadline`);
    this.name = 'DeadlineExceededError';
  }
}

function extractStatusCode(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const candidate = error as { status?: unknown; statusCode?: unknown; code?: unknown };
  if (typeof candidate.status === 'number') return candidate.status;
  if (typeof candidate.statusCode === 'number') return candidate.statusCode;
  if (candidate.code === 503 || candidate.code === '503') return 503;
  return undefined;
}

/** Classify any upstream provider failure into a fixed, PII-free reason code. */
export function classifyFailureReason(error: unknown): FailoverReason {
  if (error instanceof DeadlineExceededError) return 'deadline_exceeded';
  const status = extractStatusCode(error);
  if (status === 503) return 'http_503';
  if (error instanceof Error && /\b503\b|service unavailable/i.test(error.message)) {
    return 'http_503';
  }
  return 'provider_error';
}

/** Race an abort-aware provider operation against a hard millisecond deadline. */
export async function runWithDeadline<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  deadlineMs: number
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new DeadlineExceededError(deadlineMs));
    }, deadlineMs);
  });
  try {
    return await Promise.race([operation(controller.signal), timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
