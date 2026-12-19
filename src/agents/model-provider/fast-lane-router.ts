/**
 * Pure <10ms feature-extracted linear/logistic fast-lane router.
 *
 * Replaces brittle monolithic regex heuristics with a single-pass token/bigram
 * feature extractor + calibrated logistic scorer (with optional ONNX/custom
 * scorer injection). Separates simple phatic/conversational turns (eligible for
 * the fast-lane model behind CASCADE_FAST_LANE) from tool-needing, high-stakes,
 * acute-distress, multi-entity, or complex reasoning turns, failing closed to
 * the primary model on any elevated signal or scoring error.
 *
 * @module agents/model-provider/fast-lane-router
 */

import * as lex from './fast-lane-lexicon.js';

const FAST_LANE_FEATURE_ORDER = [
  'tokenCountNorm',
  'clauseCountNorm',
  'phaticRatio',
  'isAboutFerni',
  'externalQuestion',
  'toolImperative',
  'toolDomainNoun',
  'memoryDirective',
  'imperativeLead',
  'acuteDistress',
  'highStakesDomain',
  'emotionalIntensity',
  'complexReasoning',
  'multiEntity',
  'correctionSignal',
  'numericQuantity',
] as const;

type FastLaneFeatureKey = (typeof FAST_LANE_FEATURE_ORDER)[number];
type FastLaneFeatures = Record<FastLaneFeatureKey, number>;

interface FastLaneWeights {
  readonly version: string;
  readonly bias: number;
  readonly threshold: number;
  readonly weights: Readonly<Record<FastLaneFeatureKey, number>>;
}

export type FastLaneScorerConfig =
  | { readonly kind: 'linear'; readonly weights?: Partial<FastLaneWeights> }
  | {
      readonly kind: 'onnx';
      readonly runModel: (input: Float32Array) => number;
      readonly id?: string;
    };

export interface FastLaneScorer {
  readonly id: string;
  readonly threshold?: number;
  score(features: FastLaneFeatures, text: string): number;
}

export type ScoredLaneReason = 'request' | 'question' | 'high_stakes' | 'complex' | 'chat';

interface FastLaneDecision {
  readonly lane: 'fast' | 'main';
  readonly reason: ScoredLaneReason;
  readonly score: number;
  readonly scorerId: string;
  readonly features: FastLaneFeatures;
}

const CALIBRATED_FAST_LANE_WEIGHTS: FastLaneWeights = {
  version: 'linear-logistic-v1',
  bias: -1.65,
  threshold: 0.5,
  weights: {
    tokenCountNorm: 1.8,
    clauseCountNorm: 1.5,
    phaticRatio: -1.4,
    isAboutFerni: -2.0,
    externalQuestion: 2.8,
    toolImperative: 3.2,
    toolDomainNoun: 3.4,
    memoryDirective: 3.2,
    imperativeLead: 1.6,
    acuteDistress: 6.0,
    highStakesDomain: 4.5,
    emotionalIntensity: 3.0,
    complexReasoning: 3.4,
    multiEntity: 2.6,
    correctionSignal: 2.4,
    numericQuantity: 1.2,
  },
};

function isNegated(tokens: readonly string[], startIndex: number): boolean {
  const from = Math.max(0, startIndex - 3);
  for (let i = from; i < startIndex; i++) {
    if (lex.NEGATION_WORDS.has(tokens[i])) return true;
  }
  return false;
}

export interface FastLaneContextSignals {
  /** Pre-computed safety-kernel flag from the caller (crisis gate owns crisis detection). */
  readonly crisisFlagged?: boolean;
}

/** Extract bounded [0, 1] features in a single O(n) pass over the utterance. */
export function extractFastLaneFeatures(
  text: string,
  signals?: FastLaneContextSignals
): FastLaneFeatures {
  const trimmed = text.trim();
  if (!trimmed) {
    return Object.fromEntries(FAST_LANE_FEATURE_ORDER.map((k) => [k, 0])) as FastLaneFeatures;
  }
  const rawTokens = trimmed.split(/\s+/);
  const tokens = rawTokens
    .map((t) => t.replace(/^[^a-zA-Z0-9']+|[^a-zA-Z0-9']+$/g, '').toLowerCase())
    .filter(Boolean);
  const n = tokens.length;

  let phatic = 0;
  let aboutFerni = 0;
  let toolImp = 0;
  let toolNoun = 0;
  let memory = 0;
  let distress = 0;
  let highStakes = 0;
  let hardEmotional = 0;
  let softEmotional = 0;
  let joyfulContext = 0;
  let reasoning = 0;
  let correction = 0;
  const entities = new Set<string>();

  for (let i = 0; i < n; i++) {
    const w = tokens[i];
    if (lex.PHATIC_WORDS.has(w)) phatic++;
    if (lex.ABOUT_FERNI_WORDS.has(w)) aboutFerni++;
    if (lex.TOOL_IMPERATIVES.has(w)) toolImp++;
    if (lex.TOOL_DOMAIN_NOUNS.has(w)) toolNoun++;
    if (lex.MEMORY_WORDS.has(w)) memory++;
    if (lex.DISTRESS_WORDS.has(w) && !isNegated(tokens, i)) distress++;
    if (lex.HIGH_STAKES_WORDS.has(w)) highStakes++;
    if (lex.JOYFUL_CONTEXT_WORDS.has(w) && !isNegated(tokens, i)) joyfulContext++;
    if (lex.SOFT_EMOTIONAL_WORDS.has(w)) softEmotional++;
    else if (lex.EMOTIONAL_WORDS.has(w)) hardEmotional++;
    if (lex.REASONING_WORDS.has(w)) reasoning++;

    if (i > 0) {
      const bi = `${tokens[i - 1]} ${w}`;
      if (lex.TOOL_BIGRAMS.has(bi)) toolImp++;
      if (lex.TOOL_DOMAIN_BIGRAMS.has(bi)) toolNoun++;
      if (lex.MEMORY_BIGRAMS.has(bi)) memory++;
      if (lex.DISTRESS_BIGRAMS.has(bi) && !isNegated(tokens, i - 1)) distress++;
      if (lex.EMOTIONAL_BIGRAMS.has(bi)) hardEmotional++;
      if (lex.REASONING_BIGRAMS.has(bi)) reasoning++;
      if (lex.CORRECTION_BIGRAMS.has(bi)) correction++;
    }
    if (i > 1) {
      const tri = `${tokens[i - 2]} ${tokens[i - 1]} ${w}`;
      if (lex.TOOL_TRIGRAMS.has(tri)) toolImp++;
      if (lex.REASONING_TRIGRAMS.has(tri)) reasoning++;
      if (lex.CORRECTION_TRIGRAMS.has(tri)) correction++;
    }
  }

  // Crisis detection is owned by the safety kernel / crisis gate (lane-request.ts).
  // Callers that already hold a safety-kernel signal may pass it via signals.crisisFlagged.
  if (signals?.crisisFlagged) {
    distress++;
  }

  for (let i = 1; i < rawTokens.length; i++) {
    if (/[.!?]$/.test(rawTokens[i - 1])) continue;
    const cleaned = rawTokens[i].replace(/^[^a-zA-Z']+|[^a-zA-Z']+$/g, '');
    if (cleaned.length >= 2 && /^[A-Z][a-z]/.test(cleaned) && !lex.NON_ENTITY_CAPS.has(cleaned)) {
      entities.add(cleaned.toLowerCase());
    }
  }

  const leadBi = n >= 2 ? `${tokens[0]} ${tokens[1]}` : '';
  const imperativeLead = lex.IMPERATIVE_LEADS.has(leadBi) || tokens[0] === 'please' ? 1 : 0;
  const hasQuestionMark = trimmed.includes('?');
  const hasRichSignal =
    toolImp > 0 || toolNoun > 0 || memory > 0 || distress > 0 || highStakes > 0 || reasoning > 0;
  const isAboutFerni = hasQuestionMark && aboutFerni > 0 && !hasRichSignal ? 1 : 0;
  const externalQuestion = hasQuestionMark && isAboutFerni === 0 ? 1 : 0;
  const clauses = trimmed
    .split(/[,;:.!?]+|\b(?:and|but|because|however|although|while)\b/i)
    .filter((s) => s.trim().length > 0).length;

  const joyfulSoftCry =
    softEmotional > 0 &&
    hardEmotional === 0 &&
    distress === 0 &&
    highStakes === 0 &&
    joyfulContext > 0;
  const emotional = hardEmotional + (joyfulSoftCry ? 0 : softEmotional);

  return {
    tokenCountNorm: Math.min(n, 48) / 48,
    clauseCountNorm: Math.min(clauses, 6) / 6,
    phaticRatio: n > 0 ? Math.min(1, phatic / n) : 0,
    isAboutFerni,
    externalQuestion,
    toolImperative: Math.min(1, toolImp / 2),
    toolDomainNoun: Math.min(1, toolNoun / 2),
    memoryDirective: Math.min(1, memory),
    imperativeLead,
    acuteDistress: Math.min(1, distress),
    highStakesDomain: Math.min(1, highStakes),
    emotionalIntensity: Math.min(1, emotional / 2),
    complexReasoning: Math.min(1, reasoning / 2),
    multiEntity: entities.size >= 2 ? Math.min(1, entities.size / 3) : 0,
    correctionSignal: Math.min(1, correction),
    numericQuantity: /\d|[$%]/.test(trimmed) ? 1 : 0,
  };
}

/** Convert extracted features into a fixed-order Float32Array for ONNX or vectorized models. */
function featuresToVector(features: FastLaneFeatures): Float32Array {
  const vec = new Float32Array(FAST_LANE_FEATURE_ORDER.length);
  for (let i = 0; i < FAST_LANE_FEATURE_ORDER.length; i++) {
    vec[i] = features[FAST_LANE_FEATURE_ORDER[i]];
  }
  return vec;
}

/** Build a deterministic linear/logistic or injected ONNX scorer with fail-closed error handling. */
export function createFastLaneScorer(
  config: FastLaneScorerConfig = { kind: 'linear' }
): FastLaneScorer {
  if (config.kind === 'onnx') {
    const id = config.id ?? 'onnx-custom';
    return {
      id,
      score(features: FastLaneFeatures): number {
        try {
          const prob = config.runModel(featuresToVector(features));
          return Number.isFinite(prob) && prob >= 0 && prob <= 1 ? prob : 1;
        } catch {
          return 1;
        }
      },
    };
  }
  const merged: FastLaneWeights = {
    version: config.weights?.version ?? CALIBRATED_FAST_LANE_WEIGHTS.version,
    bias: config.weights?.bias ?? CALIBRATED_FAST_LANE_WEIGHTS.bias,
    threshold: config.weights?.threshold ?? CALIBRATED_FAST_LANE_WEIGHTS.threshold,
    weights: { ...CALIBRATED_FAST_LANE_WEIGHTS.weights, ...config.weights?.weights },
  };
  return {
    id: merged.version,
    threshold: merged.threshold,
    score(features: FastLaneFeatures): number {
      let z = merged.bias;
      for (const key of FAST_LANE_FEATURE_ORDER) z += merged.weights[key] * features[key];
      return 1 / (1 + Math.exp(-z));
    },
  };
}

const DEFAULT_SCORER = createFastLaneScorer();

/** Score an utterance for fast-lane eligibility. Always fails closed to 'main' on risk or error. */
export function scoreFastLane(
  text: string,
  scorer: FastLaneScorer = DEFAULT_SCORER,
  threshold = scorer.threshold ?? CALIBRATED_FAST_LANE_WEIGHTS.threshold,
  signals?: FastLaneContextSignals
): FastLaneDecision {
  const features = extractFastLaneFeatures(text, signals);
  let prob: number;
  try {
    const raw = scorer.score(features, text);
    prob = Number.isFinite(raw) && raw >= 0 && raw <= 1 ? raw : 1;
  } catch {
    prob = 1;
  }

  const main = (reason: ScoredLaneReason, floor: number): FastLaneDecision => ({
    lane: 'main',
    reason,
    score: Math.max(prob, floor),
    scorerId: scorer.id,
    features,
  });

  if (features.acuteDistress > 0 || features.highStakesDomain > 0) return main('high_stakes', 0.99);
  if (features.toolImperative > 0 || features.toolDomainNoun > 0 || features.memoryDirective > 0) {
    return main('request', 0.9);
  }
  if (features.externalQuestion > 0) return main('question', 0.85);
  if (
    features.complexReasoning > 0 ||
    features.emotionalIntensity >= 0.5 ||
    features.multiEntity >= 0.5 ||
    features.correctionSignal > 0 ||
    prob >= threshold
  ) {
    return main('complex', prob >= threshold ? prob : 0.85);
  }
  return { lane: 'fast', reason: 'chat', score: prob, scorerId: scorer.id, features };
}
