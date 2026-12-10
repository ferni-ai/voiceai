/**
 * Deterministic in-memory 5-view MAGMA intent router (PR 4.1, Wave 4).
 *
 * Classifies live voice/text queries into normalized weights across all 5 retrieval
 * views: `entity`, `causal`, `temporal`, `semantic`, and `cue` (< 1ms, zero I/O).
 *
 * Pure domain/retrieval module: zero Firestore or vendor SDK imports.
 *
 * @module memory/ontology/retrieval/intent-router
 */

export const RETRIEVAL_VIEWS = ['entity', 'causal', 'temporal', 'semantic', 'cue'] as const;
export type RetrievalView = (typeof RETRIEVAL_VIEWS)[number];

export interface RetrievalViewWeights {
  readonly entity: number;
  readonly causal: number;
  readonly temporal: number;
  readonly semantic: number;
  readonly cue: number;
}

export interface RouteIntentOptions {
  readonly mode?: 'default' | 'cue_prefetch';
  readonly hasSeedEntities?: boolean;
  readonly overrideWeights?: Partial<RetrievalViewWeights>;
}

export interface RoutedIntent {
  readonly primaryView: RetrievalView;
  readonly weights: RetrievalViewWeights;
  readonly asksAboutPast: boolean;
  readonly isCuePrefetch: boolean;
}

const CAUSAL_RE =
  /\b(why|because|cause[ds]?|causing|trigger(?:s|ed|ing)?|lead(?:s|ing)?\s+to|effect|impact|reason|keeps?\s+happening|whenever|makes?\s+me|worsen(?:s|ed)?|mitigate[ds]?|blocks?|result(?:s|ed)?\s+(?:in|from))\b/i;

const TEMPORAL_RE =
  /\b(when|yesterday|today|tomorrow|last\s+(?:week|month|year|night|time)|next\s+(?:week|month)|before|after|used\s+to|earlier|recently|history|timeline|ago|upcoming|schedule[ds]?|january|february|march|april|may|june|july|august|september|october|november|december)\b/i;

const PAST_TENSE_RE =
  /\b(yesterday|last\s+(?:week|month|year|night|time)|used\s+to|earlier|before|ago|back\s+in|previously|was|were|did)\b/i;

const CUE_RE =
  /\b(remind(?:er|s|ed)?|next\s+time|don'?t\s+forget|promised?|check\s+in|follow\s+up|pre-?call|prepare\s+for|coming\s+up|due\s+soon|mention\s+next)\b/i;

const ENTITY_RE =
  /\b(who|whose|tell\s+me\s+about|how\s+is|how'?s|relationship|sister|brother|mom|mother|dad|father|partner|wife|husband|friend|boss|colleague|coworker|doctor|dog|cat|pet)\b/i;

const SEMANTIC_RE =
  /\b(feel(?:s|ing)?|pattern|theme|value[ds]?|goal[s]?|stress(?:ed)?|balance|meaning|overwhelmed|habit[s]?|routine[s]?|mindset|analog(?:y|ous))\b/i;

const DEFAULT_BASE_WEIGHTS: RetrievalViewWeights = {
  entity: 0.24,
  causal: 0.2,
  temporal: 0.18,
  semantic: 0.22,
  cue: 0.16,
};

function sanitizeWeight(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value) || value < 0) return fallback;
  return value;
}

/** Normalizes partial or full 5-view weights so they are non-negative and sum to 1.0. */
export function normalizeViewWeights(
  weights: Partial<RetrievalViewWeights>,
  fallback: RetrievalViewWeights = DEFAULT_BASE_WEIGHTS
): RetrievalViewWeights {
  const raw = {
    entity: sanitizeWeight(weights.entity, fallback.entity),
    causal: sanitizeWeight(weights.causal, fallback.causal),
    temporal: sanitizeWeight(weights.temporal, fallback.temporal),
    semantic: sanitizeWeight(weights.semantic, fallback.semantic),
    cue: sanitizeWeight(weights.cue, fallback.cue),
  };
  const total = raw.entity + raw.causal + raw.temporal + raw.semantic + raw.cue;
  if (total <= 0) return DEFAULT_BASE_WEIGHTS;
  return {
    entity: raw.entity / total,
    causal: raw.causal / total,
    temporal: raw.temporal / total,
    semantic: raw.semantic / total,
    cue: raw.cue / total,
  };
}

function pickPrimaryView(weights: RetrievalViewWeights): RetrievalView {
  let best: RetrievalView = 'entity';
  let bestVal = weights.entity;
  for (const view of RETRIEVAL_VIEWS) {
    if (weights[view] > bestVal) {
      bestVal = weights[view];
      best = view;
    }
  }
  return best;
}

/**
 * Routes a query across the 5 MAGMA retrieval views (`entity`, `causal`, `temporal`,
 * `semantic`, `cue`) deterministically with optional caller weight overrides.
 */
export function routeRetrievalIntent(query: string, opts: RouteIntentOptions = {}): RoutedIntent {
  const trimmed = query.trim();
  const isCuePrefetch = opts.mode === 'cue_prefetch';
  const asksAboutPast = PAST_TENSE_RE.test(trimmed);

  const scores = {
    entity: DEFAULT_BASE_WEIGHTS.entity,
    causal: DEFAULT_BASE_WEIGHTS.causal,
    temporal: DEFAULT_BASE_WEIGHTS.temporal,
    semantic: DEFAULT_BASE_WEIGHTS.semantic,
    cue: DEFAULT_BASE_WEIGHTS.cue,
  };

  if (CAUSAL_RE.test(trimmed)) scores.causal += 0.55;
  if (TEMPORAL_RE.test(trimmed)) scores.temporal += 0.55;
  if (CUE_RE.test(trimmed)) scores.cue += 0.55;
  if (ENTITY_RE.test(trimmed)) scores.entity += 0.4;
  if (SEMANTIC_RE.test(trimmed)) scores.semantic += 0.35;
  if (opts.hasSeedEntities) scores.entity += 0.2;
  if (isCuePrefetch) scores.cue += 0.7;

  const merged: Partial<RetrievalViewWeights> = opts.overrideWeights
    ? { ...scores, ...opts.overrideWeights }
    : scores;
  const weights = normalizeViewWeights(merged);

  return {
    primaryView: pickPrimaryView(weights),
    weights,
    asksAboutPast,
    isCuePrefetch,
  };
}
