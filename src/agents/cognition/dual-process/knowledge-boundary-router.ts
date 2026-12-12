/**
 * Cost-aware knowledge-boundary router (<15ms) for Loop 1 delegation.
 *
 * Grounded in SALMONN-duo: decides in <15ms whether Loop 1 can answer
 * directly, reuse EOT-validated speculative hits, emit a natural bridge while
 * running a read-only lookup, or delegate deeper reflection to Loop 3.
 *
 * @module agents/cognition/dual-process/knowledge-boundary-router
 */
import type { SinglePassTurnClassification } from '../../../understanding/index.js';
import { createLogger } from '../../../utils/safe-logger.js';
import type { ValidatedSpeculativeHit } from './turn-preparation-ledger.js';

const log = createLogger({ module: 'KnowledgeBoundaryRouter' });

type RouteDecisionKind =
  'loop1_direct' | 'loop1_with_speculative' | 'loop2_bridge_lookup' | 'loop3_async_deliberation';

export interface KnowledgeBoundaryDecision {
  readonly route: RouteDecisionKind;
  readonly shouldEmitBridge: boolean;
  readonly reusableHitIds: readonly string[];
  readonly delegateToDeliberator: boolean;
  readonly estimatedBudgetMs: number;
  readonly latencyMs: number;
  readonly reason: string;
}

/**
 * Computes Loop-1 delegation synchronously in <15ms from Turn N classification
 * and EOT-validated speculative hits. Never logs caller words or PII.
 */
export function routeKnowledgeBoundary(
  classification: SinglePassTurnClassification,
  validatedHits: readonly ValidatedSpeculativeHit[],
  clock: () => number = () => performance.now()
): KnowledgeBoundaryDecision {
  const started = clock();
  let route: RouteDecisionKind = 'loop1_direct';
  let shouldEmitBridge = false;
  let delegateToDeliberator = false;
  let estimatedBudgetMs = 220;
  let reason = 'direct_reflex';
  const reusableHitIds = validatedHits.map((h) => h.id);

  if (classification.requiresReadOnlyLookup) {
    if (validatedHits.length > 0) {
      route = 'loop1_with_speculative';
      shouldEmitBridge = false;
      estimatedBudgetMs = 240;
      reason = 'speculative_hit_reused';
    } else {
      route = 'loop2_bridge_lookup';
      shouldEmitBridge = true;
      estimatedBudgetMs = 380;
      reason = 'lookup_needed_no_hit';
    }
  } else if (classification.knowledgeBoundary === 'deep_deliberation') {
    route = 'loop3_async_deliberation';
    shouldEmitBridge = false;
    delegateToDeliberator = true;
    estimatedBudgetMs = 250;
    reason = 'deep_system2_offpath';
  }

  const latencyMs = Math.max(0, Math.round((clock() - started) * 100) / 100);
  const decision: KnowledgeBoundaryDecision = {
    route,
    shouldEmitBridge,
    reusableHitIds,
    delegateToDeliberator,
    estimatedBudgetMs,
    latencyMs,
    reason,
  };

  log.info(
    {
      turnNumber: classification.turnNumber,
      route: decision.route,
      reusableCount: reusableHitIds.length,
      delegateToDeliberator: decision.delegateToDeliberator,
      latencyMs: decision.latencyMs,
    },
    'KNOWLEDGE_BOUNDARY_ROUTED'
  );
  return decision;
}
