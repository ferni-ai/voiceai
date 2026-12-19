/**
 * Closed-Loop Outcome-to-Memory Attribution Engine.
 *
 * Connects real behavioral outcomes (micro-check-ins, life-outcome-ledger
 * observations, retractions) back to the episodic/semantic memory IDs surfaced
 * during the originating turn using bounded Bayesian Beta posteriors with
 * exponential recency decay and fail-safe contradiction/retraction penalties.
 *
 * @module services/outcomes/memory-attribution
 */

export type OutcomeValence = 'helpful' | 'neutral' | 'unhelpful' | 'retracted';

export interface OutcomeAttributionEvent {
  readonly outcomeId: string;
  readonly memoryIds: readonly string[];
  readonly valence: OutcomeValence;
  /** Confidence in the outcome signal in [0, 1]. Defaults to 1. */
  readonly signalStrength?: number;
  readonly observedAtMs?: number;
}

interface MemoryProvenanceState {
  readonly memoryId: string;
  readonly alpha: number;
  readonly beta: number;
  readonly observations: number;
  readonly retractions: number;
  readonly lastObservedMs: number;
  readonly weight: number;
}

interface AttributionRerankCandidate {
  readonly memoryId: string;
  readonly baseScore: number;
}

interface RerankedMemoryCandidate extends AttributionRerankCandidate {
  readonly provenanceWeight: number;
  readonly adjustedScore: number;
}

interface OutcomeAttributionSummary {
  readonly trackedMemories: number;
  readonly totalEvents: number;
  readonly helpfulCount: number;
  readonly unhelpfulCount: number;
  readonly retractedCount: number;
  readonly avgWeight: number;
}

const PRIOR_ALPHA = 2.0;
const PRIOR_BETA = 2.0;
const MIN_WEIGHT = 0.15;
const MAX_WEIGHT = 1.6;
const HALF_LIFE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_TRACKED_MEMORIES = 2048;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function round4(v: number): number {
  return Math.round(v * 10_000) / 10_000;
}

function computeWeight(alpha: number, beta: number, retractions: number, ageMs: number): number {
  const posteriorMean = alpha / Math.max(1e-6, alpha + beta);
  const decay = ageMs <= 0 ? 1 : Math.pow(0.5, ageMs / HALF_LIFE_MS);
  // Pull decayed posterior smoothly back toward neutral 0.5
  const decayedMean = 0.5 + (posteriorMean - 0.5) * decay;
  // Map [0, 1] mean -> [0.4, 1.6] multiplier, then apply retraction dampening
  const rawMultiplier = 0.4 + decayedMean * 1.2;
  const retractionPenalty = Math.pow(0.65, Math.min(5, retractions));
  return round4(clamp(rawMultiplier * retractionPenalty, MIN_WEIGHT, MAX_WEIGHT));
}

function deltaForValence(
  valence: OutcomeValence,
  strength: number
): { dAlpha: number; dBeta: number; dRetract: number } {
  switch (valence) {
    case 'helpful':
      return { dAlpha: 1.5 * strength, dBeta: 0, dRetract: 0 };
    case 'neutral':
      return { dAlpha: 0.25 * strength, dBeta: 0.25 * strength, dRetract: 0 };
    case 'unhelpful':
      return { dAlpha: 0, dBeta: 1.5 * strength, dRetract: 0 };
    case 'retracted':
      return { dAlpha: 0, dBeta: 2.5 * strength, dRetract: 1 };
  }
}

class OutcomeMemoryAttributionEngine {
  private readonly states = new Map<string, MemoryProvenanceState>();
  private totalEvents = 0;
  private helpfulCount = 0;
  private unhelpfulCount = 0;
  private retractedCount = 0;

  recordOutcome(event: OutcomeAttributionEvent): MemoryProvenanceState[] {
    const nowMs = event.observedAtMs ?? Date.now();
    const strength = clamp(event.signalStrength ?? 1.0, 0.1, 1.0);
    const { dAlpha, dBeta, dRetract } = deltaForValence(event.valence, strength);

    this.totalEvents++;
    if (event.valence === 'helpful') this.helpfulCount++;
    else if (event.valence === 'unhelpful') this.unhelpfulCount++;
    else if (event.valence === 'retracted') this.retractedCount++;

    const uniqueIds = [...new Set(event.memoryIds.map((id) => id.trim()).filter(Boolean))];
    const updated: MemoryProvenanceState[] = [];

    for (const memoryId of uniqueIds) {
      const prev = this.states.get(memoryId);
      const alpha = round4((prev?.alpha ?? PRIOR_ALPHA) + dAlpha);
      const beta = round4((prev?.beta ?? PRIOR_BETA) + dBeta);
      const retractions = (prev?.retractions ?? 0) + dRetract;
      const next: MemoryProvenanceState = {
        memoryId,
        alpha,
        beta,
        observations: (prev?.observations ?? 0) + 1,
        retractions,
        lastObservedMs: nowMs,
        weight: computeWeight(alpha, beta, retractions, 0),
      };
      this.states.set(memoryId, next);
      updated.push(next);
    }

    this.evictIfOversized();
    return updated;
  }

  getWeight(memoryId: string, nowMs = Date.now()): number {
    const st = this.states.get(memoryId);
    if (!st) return 1.0;
    const ageMs = Math.max(0, nowMs - st.lastObservedMs);
    return computeWeight(st.alpha, st.beta, st.retractions, ageMs);
  }

  rerankMemories(
    candidates: readonly AttributionRerankCandidate[],
    nowMs = Date.now()
  ): RerankedMemoryCandidate[] {
    return candidates
      .map((c) => {
        const provenanceWeight = this.getWeight(c.memoryId, nowMs);
        return {
          ...c,
          provenanceWeight,
          adjustedScore: round4(c.baseScore * provenanceWeight),
        };
      })
      .sort((a, b) => b.adjustedScore - a.adjustedScore);
  }

  getSummary(nowMs = Date.now()): OutcomeAttributionSummary {
    const count = this.states.size;
    if (count === 0) {
      return {
        trackedMemories: 0,
        totalEvents: this.totalEvents,
        helpfulCount: this.helpfulCount,
        unhelpfulCount: this.unhelpfulCount,
        retractedCount: this.retractedCount,
        avgWeight: 1.0,
      };
    }
    let sumWeight = 0;
    for (const st of this.states.values()) {
      sumWeight += computeWeight(
        st.alpha,
        st.beta,
        st.retractions,
        Math.max(0, nowMs - st.lastObservedMs)
      );
    }
    return {
      trackedMemories: count,
      totalEvents: this.totalEvents,
      helpfulCount: this.helpfulCount,
      unhelpfulCount: this.unhelpfulCount,
      retractedCount: this.retractedCount,
      avgWeight: round4(sumWeight / count),
    };
  }

  reset(): void {
    this.states.clear();
    this.totalEvents = 0;
    this.helpfulCount = 0;
    this.unhelpfulCount = 0;
    this.retractedCount = 0;
  }

  private evictIfOversized(): void {
    if (this.states.size <= MAX_TRACKED_MEMORIES) return;
    const oldestKey = this.states.keys().next().value;
    if (oldestKey !== undefined) {
      this.states.delete(oldestKey);
    }
  }
}

const defaultEngine = new OutcomeMemoryAttributionEngine();

export function getOutcomeMemoryAttributionEngine(): OutcomeMemoryAttributionEngine {
  return defaultEngine;
}
