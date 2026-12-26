/**
 * Neuro-Symbolic Capability & Affordance Graph (Tool Ontology Phase 1)
 *
 * Projects ToolDefinitions + CapabilityContracts against a caller's live
 * world state (active ontology entities, available services, linked OAuth
 * providers, caller verification, crisis hold, risk ceiling) to prune
 * impossible tools and rank valid affordances before LLM invocation.
 *
 * Pure L3 module (zero I/O, zero vendor SDKs).
 *
 * @module tools/registry/capability-graph
 */

import type { CoreEntityType, OntologyDomain } from '../../memory/index.js';
import type { ActionTier } from '../../services/actions/action-tiers.js';
import {
  isSpeculativelySafe,
  resolveCapabilityContract,
  type ResolvedCapabilityContract,
  type VoiceFloorContract,
} from './capability-contract.js';
import type { ToolDefinition } from './types.js';

export interface AffordanceWorldState {
  readonly activeEntityTypes?: readonly CoreEntityType[];
  readonly activeDomains?: readonly OntologyDomain[];
  readonly availableServices?: ReadonlySet<string>;
  readonly linkedOAuthProviders?: ReadonlySet<string>;
  readonly callerVerified?: boolean;
  readonly inCrisisHold?: boolean;
  readonly maxRiskTier?: ActionTier;
  readonly speculativeOnly?: boolean;
  readonly limit?: number;
}

interface AffordanceMatch {
  readonly toolId: string;
  readonly contract: ResolvedCapabilityContract;
  readonly score: number;
  readonly matchedReasons: readonly string[];
}

export interface AffordanceSelectionResult {
  readonly eligible: readonly AffordanceMatch[];
  readonly pruned: ReadonlyArray<{ readonly toolId: string; readonly reason: string }>;
}

export interface CompensationStep {
  readonly originalToolId: string;
  readonly compensationToolId: string;
}

export interface ContractCoverageReport {
  readonly total: number;
  readonly declared: number;
  readonly inferred: number;
  readonly declaredRatio: number;
  readonly speculativelySafeCount: number;
  readonly ontologyBoundCount: number;
  readonly byRiskTier: Readonly<Record<ActionTier, number>>;
  readonly byVoiceFloor: Readonly<Record<VoiceFloorContract, number>>;
}

const RISK_TIER_RANK: Readonly<Record<ActionTier, number>> = {
  T0_READ_ONLY: 0,
  T1_REVERSIBLE_LOCAL: 1,
  T2_EXTERNAL_COMM_OR_WRITE: 2,
  T3_IRREVERSIBLE_OR_FINANCIAL: 3,
};

function checkPreconditions(
  contract: ResolvedCapabilityContract,
  world: AffordanceWorldState
): string | null {
  if (world.speculativeOnly && !isSpeculativelySafe(contract)) {
    return 'not_speculatively_safe';
  }

  if (
    world.maxRiskTier !== undefined &&
    RISK_TIER_RANK[contract.riskTier] > RISK_TIER_RANK[world.maxRiskTier]
  ) {
    return `risk_tier_exceeds_${world.maxRiskTier}`;
  }

  const req = contract.requires;
  if (!req) return null;

  if (world.inCrisisHold && req.blockedDuringCrisisHold) {
    return 'blocked_during_crisis_hold';
  }

  if (req.requiresVerifiedCaller && world.callerVerified === false) {
    return 'caller_unverified';
  }

  if (world.availableServices && req.services) {
    for (const service of req.services) {
      if (!world.availableServices.has(service)) {
        return `missing_service:${service}`;
      }
    }
  }

  if (world.linkedOAuthProviders && req.oauthProviders) {
    for (const provider of req.oauthProviders) {
      if (!world.linkedOAuthProviders.has(provider)) {
        return `missing_oauth:${provider}`;
      }
    }
  }

  return null;
}

function scoreAffordance(
  contract: ResolvedCapabilityContract,
  activeEntities: ReadonlySet<CoreEntityType>,
  activeDomains: ReadonlySet<OntologyDomain>
): { score: number; reasons: string[] } {
  let score = 0;
  const reasons: string[] = [];

  if (activeDomains.has(contract.ontologyDomain)) {
    score += 3;
    reasons.push(`domain:${contract.ontologyDomain}`);
  }

  const boundEntityTypes = new Set<CoreEntityType>(contract.entityTypes ?? []);
  if (contract.ontologyBinding) {
    boundEntityTypes.add(contract.ontologyBinding.entityType);
  }
  for (const entityType of boundEntityTypes) {
    if (activeEntities.has(entityType)) {
      score += 4;
      reasons.push(`entity:${entityType}`);
    }
  }

  if (contract.source === 'declared') {
    score += 1;
    reasons.push('declared_contract');
  }

  if (isSpeculativelySafe(contract)) {
    score += 0.5;
    reasons.push('speculative_safe');
  }

  return { score, reasons };
}

/**
 * Filter and rank legal tool affordances for a caller's live world state.
 * Deterministic tie-breaking by toolId preserves prefix-stable ordering.
 */
export function selectAffordances(
  definitions: Iterable<
    Pick<ToolDefinition, 'id' | 'domain' | 'tags' | 'requiredServices' | 'contract'>
  >,
  world: AffordanceWorldState
): AffordanceSelectionResult {
  const activeEntities = new Set<CoreEntityType>(world.activeEntityTypes ?? []);
  const activeDomains = new Set<OntologyDomain>(world.activeDomains ?? []);
  const eligible: AffordanceMatch[] = [];
  const pruned: Array<{ toolId: string; reason: string }> = [];

  for (const def of definitions) {
    const contract = resolveCapabilityContract(def);
    const failureReason = checkPreconditions(contract, world);
    if (failureReason) {
      pruned.push({ toolId: def.id, reason: failureReason });
      continue;
    }

    const { score, reasons } = scoreAffordance(contract, activeEntities, activeDomains);
    eligible.push({
      toolId: def.id,
      contract,
      score,
      matchedReasons: reasons,
    });
  }

  eligible.sort((a, b) => b.score - a.score || a.toolId.localeCompare(b.toolId));

  return {
    eligible: world.limit !== undefined ? eligible.slice(0, world.limit) : eligible,
    pruned,
  };
}

/**
 * Build a reverse-order compensation (rollback) plan for a sequence of executed
 * tools using each capability's declared `compensationToolId`.
 */
export function buildCompensationPlan(
  executedToolIds: readonly string[],
  definitions: ReadonlyMap<
    string,
    Pick<ToolDefinition, 'id' | 'domain' | 'tags' | 'requiredServices' | 'contract'>
  >
): CompensationStep[] {
  const plan: CompensationStep[] = [];
  for (let i = executedToolIds.length - 1; i >= 0; i--) {
    const toolId = executedToolIds[i];
    const def = definitions.get(toolId);
    if (!def) continue;
    const contract = resolveCapabilityContract(def);
    if (contract.compensationToolId) {
      plan.push({ originalToolId: toolId, compensationToolId: contract.compensationToolId });
    }
  }
  return plan;
}

/** Compute ontology/contract coverage metrics across all registered tools. */
export function auditContractCoverage(
  definitions: Iterable<
    Pick<ToolDefinition, 'id' | 'domain' | 'tags' | 'requiredServices' | 'contract'>
  >
): ContractCoverageReport {
  const byRiskTier: Record<ActionTier, number> = {
    T0_READ_ONLY: 0,
    T1_REVERSIBLE_LOCAL: 0,
    T2_EXTERNAL_COMM_OR_WRITE: 0,
    T3_IRREVERSIBLE_OR_FINANCIAL: 0,
  };
  const byVoiceFloor: Record<VoiceFloorContract, number> = {
    silent_sidecar: 0,
    inline_read: 0,
    prosody_bridge: 0,
    durable_errand: 0,
  };

  let total = 0;
  let declared = 0;
  let speculativelySafeCount = 0;
  let ontologyBoundCount = 0;

  for (const def of definitions) {
    const contract = resolveCapabilityContract(def);
    total++;
    if (contract.source === 'declared') declared++;
    if (isSpeculativelySafe(contract)) speculativelySafeCount++;
    if (contract.ontologyBinding) ontologyBoundCount++;
    byRiskTier[contract.riskTier]++;
    byVoiceFloor[contract.voiceFloor]++;
  }

  return {
    total,
    declared,
    inferred: total - declared,
    declaredRatio: total === 0 ? 1 : Number((declared / total).toFixed(4)),
    speculativelySafeCount,
    ontologyBoundCount,
    byRiskTier,
    byVoiceFloor,
  };
}
