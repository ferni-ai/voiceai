/**
 * Dual-Loop Memory Policy Credit Assignment (MCCL) + Joint Associative Memory (JAM)
 *
 * Outer loop updates per-channel retrieval weights via multiplicative-weights
 * mirror descent using delayed 24h/72h coaching uplift minus barge-in and
 * distraction penalties. When KL surprise spikes, JAM elevates exact verbatim
 * episode needles so key user quotes are never flattened by over-summarization.
 *
 * @module services/mccl-agency/memory-policy-optimizer
 */

export const MEMORY_CHANNELS = [
  'playbooks',
  'prospective_intentions',
  'decision_rules',
  'verbatim_episodes',
] as const;

type MemoryChannel = (typeof MEMORY_CHANNELS)[number];

export interface MemoryPolicyWeights {
  playbooks: number;
  prospective_intentions: number;
  decision_rules: number;
  verbatim_episodes: number;
}

export interface MemoryTurnOutcome {
  channel: MemoryChannel;
  /** Observed 24-hour coaching uplift in [-1, 1]. */
  uplift24h: number;
  /** Observed 72-hour durable coaching uplift in [-1, 1]. */
  uplift72h: number;
  /** Penalty for causing user interruption or barge-in in [0, 1]. */
  bargeInPenalty: number;
  /** Penalty for off-topic or distracting memory recall in [0, 1]. */
  distractionPenalty: number;
  /** Optional KL surprise score for the turn in [0, 1]. */
  surpriseScore?: number;
}

export interface VerbatimNeedleCandidate {
  id: string;
  snippet: string;
  domain: string;
  semanticMatch: number;
  exactQuoteSalience: number;
  ageDays: number;
}

export interface MemoryPolicyUpdateInput {
  priorWeights?: Partial<MemoryPolicyWeights>;
  outcomes: MemoryTurnOutcome[];
  learningRate?: number;
  surpriseSpike?: number;
  verbatimCandidates?: VerbatimNeedleCandidate[];
  topKNeedles?: number;
}

interface RankedNeedle {
  id: string;
  snippet: string;
  domain: string;
  jamScore: number;
  verbatimBoostApplied: boolean;
}

export interface MemoryPolicyUpdateResult {
  updatedWeights: MemoryPolicyWeights;
  channelCredit: MemoryPolicyWeights;
  effectiveSurpriseBoost: number;
  topNeedles: RankedNeedle[];
  dominantChannel: MemoryChannel;
}

const MIN_CHANNEL_WEIGHT = 0.05;
const DEFAULT_LEARNING_RATE = 0.65;
const DEFAULT_TOP_K = 3;

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function round4(val: number): number {
  return Math.round(val * 10000) / 10000;
}

function normalizeWeights(raw: Record<MemoryChannel, number>): MemoryPolicyWeights {
  const clamped: Record<MemoryChannel, number> = {
    playbooks: Math.max(0, Number.isFinite(raw.playbooks) ? raw.playbooks : 0),
    prospective_intentions: Math.max(
      0,
      Number.isFinite(raw.prospective_intentions) ? raw.prospective_intentions : 0
    ),
    decision_rules: Math.max(0, Number.isFinite(raw.decision_rules) ? raw.decision_rules : 0),
    verbatim_episodes: Math.max(
      0,
      Number.isFinite(raw.verbatim_episodes) ? raw.verbatim_episodes : 0
    ),
  };

  let sum =
    clamped.playbooks +
    clamped.prospective_intentions +
    clamped.decision_rules +
    clamped.verbatim_episodes;

  if (sum <= 1e-12) {
    return {
      playbooks: 0.25,
      prospective_intentions: 0.25,
      decision_rules: 0.25,
      verbatim_episodes: 0.25,
    };
  }

  // Normalize, apply exploration floor, then renormalize strictly to 1.0
  const floored: Record<MemoryChannel, number> = {
    playbooks: Math.max(MIN_CHANNEL_WEIGHT, clamped.playbooks / sum),
    prospective_intentions: Math.max(MIN_CHANNEL_WEIGHT, clamped.prospective_intentions / sum),
    decision_rules: Math.max(MIN_CHANNEL_WEIGHT, clamped.decision_rules / sum),
    verbatim_episodes: Math.max(MIN_CHANNEL_WEIGHT, clamped.verbatim_episodes / sum),
  };

  sum =
    floored.playbooks +
    floored.prospective_intentions +
    floored.decision_rules +
    floored.verbatim_episodes;

  return {
    playbooks: floored.playbooks / sum,
    prospective_intentions: floored.prospective_intentions / sum,
    decision_rules: floored.decision_rules / sum,
    verbatim_episodes: floored.verbatim_episodes / sum,
  };
}

function resolvePriorWeights(prior?: Partial<MemoryPolicyWeights>): MemoryPolicyWeights {
  return normalizeWeights({
    playbooks: prior?.playbooks ?? 0.25,
    prospective_intentions: prior?.prospective_intentions ?? 0.25,
    decision_rules: prior?.decision_rules ?? 0.25,
    verbatim_episodes: prior?.verbatim_episodes ?? 0.25,
  });
}

function rankVerbatimNeedles(
  candidates: VerbatimNeedleCandidate[],
  effectiveSurpriseBoost: number,
  topK: number
): RankedNeedle[] {
  const boostApplied = effectiveSurpriseBoost > 0;
  const quoteWeight = 0.35 + 0.35 * effectiveSurpriseBoost;
  const semanticWeight = 0.45 - 0.2 * effectiveSurpriseBoost;
  const recencyWeight = 1 - quoteWeight - semanticWeight;

  const scored = candidates.map((c) => {
    const sem = clamp(c.semanticMatch, 0, 1);
    const quote = clamp(c.exactQuoteSalience, 0, 1);
    const recency = 1 / (1 + Math.max(0, Number.isFinite(c.ageDays) ? c.ageDays : 0) / 45);
    const jamScore = semanticWeight * sem + quoteWeight * quote + recencyWeight * recency;
    return {
      id: c.id,
      snippet: c.snippet,
      domain: c.domain,
      jamScore: round4(clamp(jamScore, 0, 1)),
      verbatimBoostApplied: boostApplied,
    };
  });

  scored.sort((a, b) => b.jamScore - a.jamScore || a.id.localeCompare(b.id));
  return scored.slice(0, topK);
}

/**
 * Updates outer-loop memory retrieval weights via MCCL credit assignment
 * and ranks JAM verbatim episode needles under KL surprise spikes.
 */
export function optimizeMemoryPolicy(input: MemoryPolicyUpdateInput): MemoryPolicyUpdateResult {
  const prior = resolvePriorWeights(input.priorWeights);
  const eta = clamp(input.learningRate ?? DEFAULT_LEARNING_RATE, 0.05, 1.5);

  const creditSum: Record<MemoryChannel, number> = {
    playbooks: 0,
    prospective_intentions: 0,
    decision_rules: 0,
    verbatim_episodes: 0,
  };
  const creditCount: Record<MemoryChannel, number> = {
    playbooks: 0,
    prospective_intentions: 0,
    decision_rules: 0,
    verbatim_episodes: 0,
  };

  let maxOutcomeSurprise = 0;
  for (const outcome of input.outcomes) {
    const u24 = clamp(outcome.uplift24h, -1, 1);
    const u72 = clamp(outcome.uplift72h, -1, 1);
    const bargeIn = clamp(outcome.bargeInPenalty, 0, 1);
    const distraction = clamp(outcome.distractionPenalty, 0, 1);
    const netCredit = 0.45 * u24 + 0.55 * u72 - 0.65 * bargeIn - 0.5 * distraction;

    creditSum[outcome.channel] += netCredit;
    creditCount[outcome.channel] += 1;
    if (outcome.surpriseScore !== undefined) {
      maxOutcomeSurprise = Math.max(maxOutcomeSurprise, clamp(outcome.surpriseScore, 0, 1));
    }
  }

  const channelCredit: MemoryPolicyWeights = {
    playbooks: creditCount.playbooks > 0 ? round4(creditSum.playbooks / creditCount.playbooks) : 0,
    prospective_intentions:
      creditCount.prospective_intentions > 0
        ? round4(creditSum.prospective_intentions / creditCount.prospective_intentions)
        : 0,
    decision_rules:
      creditCount.decision_rules > 0
        ? round4(creditSum.decision_rules / creditCount.decision_rules)
        : 0,
    verbatim_episodes:
      creditCount.verbatim_episodes > 0
        ? round4(creditSum.verbatim_episodes / creditCount.verbatim_episodes)
        : 0,
  };

  const surpriseLevel = clamp(input.surpriseSpike ?? maxOutcomeSurprise, 0, 1);
  const effectiveSurpriseBoost = surpriseLevel > 0.5 ? round4((surpriseLevel - 0.5) * 2) : 0;

  const rawUpdated: Record<MemoryChannel, number> = {
    playbooks: prior.playbooks * Math.exp(eta * channelCredit.playbooks),
    prospective_intentions:
      prior.prospective_intentions * Math.exp(eta * channelCredit.prospective_intentions),
    decision_rules: prior.decision_rules * Math.exp(eta * channelCredit.decision_rules),
    verbatim_episodes:
      prior.verbatim_episodes *
      Math.exp(eta * (channelCredit.verbatim_episodes + 0.35 * effectiveSurpriseBoost)),
  };

  const normalized = normalizeWeights(rawUpdated);
  const updatedWeights: MemoryPolicyWeights = {
    playbooks: round4(normalized.playbooks),
    prospective_intentions: round4(normalized.prospective_intentions),
    decision_rules: round4(normalized.decision_rules),
    verbatim_episodes: round4(
      1 -
        round4(normalized.playbooks) -
        round4(normalized.prospective_intentions) -
        round4(normalized.decision_rules)
    ),
  };

  let dominantChannel: MemoryChannel = 'playbooks';
  for (const ch of MEMORY_CHANNELS) {
    if (updatedWeights[ch] > updatedWeights[dominantChannel]) {
      dominantChannel = ch;
    }
  }

  const topK = Math.round(clamp(input.topKNeedles ?? DEFAULT_TOP_K, 1, 8));
  const topNeedles = rankVerbatimNeedles(
    input.verbatimCandidates ?? [],
    effectiveSurpriseBoost,
    topK
  );

  return {
    updatedWeights,
    channelCredit,
    effectiveSurpriseBoost,
    topNeedles,
    dominantChannel,
  };
}
