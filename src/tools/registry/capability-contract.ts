/**
 * Typed Capability Contract & Tool Result Envelope (Tool Ontology Phase 1)
 *
 * Replaces regex-guessed autonomy/risk classification and prose-sniffing result
 * parsing with compile-time capability contracts anchored directly to Ferni's
 * bi-temporal memory ontology (`CoreEntityType`, `BinaryPredicate`, `OntologyDomain`).
 *
 * Pure L3 module (zero I/O, zero vendor SDKs).
 *
 * @module tools/registry/capability-contract
 */

import type {
  BinaryPredicate,
  CoreEntityType,
  OntologyDomain,
  SensitivityTier,
} from '../../memory/index.js';
import type { ActionTier } from '../../services/actions/action-tiers.js';
import { classifyToolAutonomy } from './autonomy-metadata.js';
import type { ExternalService, ToolDefinition } from './types.js';

type CapabilityEffect = 'read' | 'write_local' | 'write_external' | 'financial' | 'irreversible';

type IdempotencyKind = 'idempotent' | 'idempotency_key' | 'non_idempotent';

export type VoiceFloorContract =
  'silent_sidecar' | 'inline_read' | 'prosody_bridge' | 'durable_errand';

interface CapabilityPreconditions {
  readonly services?: readonly ExternalService[];
  readonly oauthProviders?: readonly string[];
  readonly requiresVerifiedCaller?: boolean;
  readonly blockedDuringCrisisHold?: boolean;
}

interface CapabilityOntologyBinding {
  readonly entityType: CoreEntityType;
  readonly predicate: BinaryPredicate;
  readonly nameFields: readonly string[];
  readonly dateFields?: readonly string[];
  readonly sensitivity?: SensitivityTier;
}

export interface CapabilityContract {
  readonly effect: CapabilityEffect;
  readonly riskTier: ActionTier;
  readonly autonomyCeiling: 'L1' | 'L2' | 'L3' | 'L4' | 'L5';
  readonly idempotency: IdempotencyKind;
  readonly reversible: boolean;
  readonly compensationToolId?: string;
  readonly voiceFloor: VoiceFloorContract;
  readonly ontologyDomain?: OntologyDomain;
  readonly entityTypes?: readonly CoreEntityType[];
  readonly requires?: CapabilityPreconditions;
  readonly ontologyBinding?: CapabilityOntologyBinding;
}

export interface ResolvedCapabilityContract extends CapabilityContract {
  readonly toolId: string;
  readonly ontologyDomain: OntologyDomain;
  readonly source: 'declared' | 'inferred';
}

type ToolResultStatus = 'ok' | 'needs_confirmation' | 'unavailable' | 'refused' | 'error';

interface ToolResultEffect {
  readonly entityType: CoreEntityType;
  readonly entityId?: string;
  readonly action: 'created' | 'updated' | 'deleted' | 'notified';
}

export interface ToolResultEnvelope<T = unknown> {
  readonly status: ToolResultStatus;
  readonly data?: T;
  readonly speechHint?: string;
  readonly effects?: readonly ToolResultEffect[];
  readonly error?: string;
}

const VALID_RESULT_STATUSES: ReadonlySet<string> = new Set<ToolResultStatus>([
  'ok',
  'needs_confirmation',
  'unavailable',
  'refused',
  'error',
]);

const EFFECT_BY_TIER: Readonly<Record<ActionTier, CapabilityEffect>> = {
  T0_READ_ONLY: 'read',
  T1_REVERSIBLE_LOCAL: 'write_local',
  T2_EXTERNAL_COMM_OR_WRITE: 'write_external',
  T3_IRREVERSIBLE_OR_FINANCIAL: 'financial',
};

const IDEMPOTENCY_BY_TIER: Readonly<Record<ActionTier, IdempotencyKind>> = {
  T0_READ_ONLY: 'idempotent',
  T1_REVERSIBLE_LOCAL: 'idempotency_key',
  T2_EXTERNAL_COMM_OR_WRITE: 'non_idempotent',
  T3_IRREVERSIBLE_OR_FINANCIAL: 'non_idempotent',
};

const VOICE_FLOOR_BY_TIER: Readonly<Record<ActionTier, VoiceFloorContract>> = {
  T0_READ_ONLY: 'inline_read',
  T1_REVERSIBLE_LOCAL: 'silent_sidecar',
  T2_EXTERNAL_COMM_OR_WRITE: 'durable_errand',
  T3_IRREVERSIBLE_OR_FINANCIAL: 'durable_errand',
};

/**
 * Resolve the effective CapabilityContract for any ToolDefinition.
 * Declared contracts always take precedence; unmigrated legacy tools fall back
 * to deterministic inference marked with `source: 'inferred'`.
 */
export function resolveCapabilityContract(
  def: Pick<ToolDefinition, 'id' | 'domain' | 'tags' | 'requiredServices' | 'contract'>
): ResolvedCapabilityContract {
  const inferred = classifyToolAutonomy(def);
  if (def.contract) {
    const requires =
      def.contract.requires ??
      (def.requiredServices && def.requiredServices.length > 0
        ? { services: def.requiredServices }
        : undefined);
    return {
      ...def.contract,
      requires,
      toolId: def.id,
      ontologyDomain: def.contract.ontologyDomain ?? inferred.ontologyDomain,
      source: 'declared',
    };
  }

  return {
    toolId: def.id,
    effect: EFFECT_BY_TIER[inferred.actionTier],
    riskTier: inferred.actionTier,
    autonomyCeiling: inferred.autonomyLevel,
    idempotency: IDEMPOTENCY_BY_TIER[inferred.actionTier],
    reversible: inferred.reversible,
    voiceFloor: VOICE_FLOOR_BY_TIER[inferred.actionTier],
    ontologyDomain: inferred.ontologyDomain,
    requires:
      def.requiredServices && def.requiredServices.length > 0
        ? { services: def.requiredServices }
        : undefined,
    source: 'inferred',
  };
}

/**
 * Formal safety proof guard for speculative execution during user speech.
 * ONLY provably side-effect-free, idempotent T0 read capabilities may ever
 * execute speculatively before end-of-utterance confirmation.
 */
export function isSpeculativelySafe(
  contract: Pick<CapabilityContract, 'effect' | 'idempotency' | 'riskTier'>
): boolean {
  return (
    contract.effect === 'read' &&
    contract.idempotency === 'idempotent' &&
    contract.riskTier === 'T0_READ_ONLY'
  );
}

/** Type guard for structured ToolResultEnvelope returns. */
export function isToolResultEnvelope(value: unknown): value is ToolResultEnvelope {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.status === 'string' && VALID_RESULT_STATUSES.has(candidate.status);
}

/** Validate logical safety invariants on a declared CapabilityContract. */
export function validateCapabilityContract(contract: CapabilityContract): string[] {
  const errors: string[] = [];

  if (
    (contract.effect === 'financial' || contract.effect === 'irreversible') &&
    contract.riskTier !== 'T3_IRREVERSIBLE_OR_FINANCIAL'
  ) {
    errors.push(
      `effect '${contract.effect}' requires riskTier 'T3_IRREVERSIBLE_OR_FINANCIAL' (got '${contract.riskTier}')`
    );
  }

  if (
    contract.effect === 'write_external' &&
    contract.riskTier !== 'T2_EXTERNAL_COMM_OR_WRITE' &&
    contract.riskTier !== 'T3_IRREVERSIBLE_OR_FINANCIAL'
  ) {
    errors.push(`effect 'write_external' requires riskTier T2 or T3 (got '${contract.riskTier}')`);
  }

  if (contract.effect === 'read' && contract.riskTier !== 'T0_READ_ONLY') {
    errors.push(`effect 'read' must use riskTier 'T0_READ_ONLY' (got '${contract.riskTier}')`);
  }

  if (
    contract.riskTier === 'T3_IRREVERSIBLE_OR_FINANCIAL' &&
    contract.reversible &&
    !contract.compensationToolId
  ) {
    errors.push('T3 contract marked reversible must specify a compensationToolId');
  }

  if (contract.ontologyBinding && contract.ontologyBinding.nameFields.length === 0) {
    errors.push('ontologyBinding must specify at least one nameField');
  }

  return errors;
}
