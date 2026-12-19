/**
 * TurnBench / Service-Duplex-Bench Temporal Humanness Physics Scorer.
 *
 * Evaluates full-duplex conversational physics rather than text-only WER/TTFT:
 *  1. Turn-transition offset distribution (human sweet spot: 100-350 ms; penalizes
 *     premature cut-offs <0 ms and robotic hesitation gaps >700 ms)
 *  2. Barge-in yield latency (<150 ms to -20 dB drop) & backchannel survival rate (>=95%)
 *  3. Unheard-word hallucination rate (0% target via DeliveredBoundaryLedger truncation)
 *  4. Acoustic entrainment correlation (Pearson r between caller & agent pace/loudness)
 *
 * Importable as a module by `scripts/voice-eval/` scenarios and unit-tested directly.
 */

function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function pearsonCorrelation(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += xs[i];
    my += ys[i];
  }
  mx /= n;
  my /= n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const denom = Math.sqrt(dx * dy);
  return denom > 1e-9 ? Math.max(-1, Math.min(1, num / denom)) : 0;
}

const round2 = (v) => (v === null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);

/**
 * Score a call's temporal human-physics telemetry.
 *
 * @param {object} trace
 * @param {number[]} [trace.turnTransitionGapsMs] - Agent onset minus caller end (negative = cut-off)
 * @param {number[]} [trace.bargeInYieldLatenciesMs] - Time from genuine interrupt onset to -20 dB yield
 * @param {Array<{ survived: boolean }>} [trace.backchannelOverlaps] - Brief "mm-hmm" overlaps during agent speech
 * @param {Array<{ unspokenTailReferenced: boolean }>} [trace.interruptedReplies] - Cut replies checked for unheard-word hallucination
 * @param {Array<{ callerPace: number, agentPace: number, callerEnergyDb?: number, agentGainDb?: number }>} [trace.entrainmentSamples]
 */
export function scoreTemporalPhysics(trace = {}) {
  const gaps = (trace.turnTransitionGapsMs ?? []).filter(Number.isFinite);
  const sortedGaps = [...gaps].sort((a, b) => a - b);
  const medianGapMs = percentile(sortedGaps, 50);
  const p90GapMs = percentile(sortedGaps, 90);
  const sweetSpotRate =
    gaps.length > 0 ? gaps.filter((g) => g >= 80 && g <= 380).length / gaps.length : null;
  const prematureCutoffRate =
    gaps.length > 0 ? gaps.filter((g) => g < 0).length / gaps.length : null;
  const awkwardPauseRate =
    gaps.length > 0 ? gaps.filter((g) => g > 700).length / gaps.length : null;

  const yields = (trace.bargeInYieldLatenciesMs ?? []).filter(Number.isFinite);
  const sortedYields = [...yields].sort((a, b) => a - b);
  const medianYieldMs = percentile(sortedYields, 50);
  const p90YieldMs = percentile(sortedYields, 90);

  const bcs = trace.backchannelOverlaps ?? [];
  const backchannelSurvivalRate =
    bcs.length > 0 ? bcs.filter((b) => b.survived).length / bcs.length : null;

  const cuts = trace.interruptedReplies ?? [];
  const unheardHallucinationRate =
    cuts.length > 0 ? cuts.filter((c) => c.unspokenTailReferenced).length / cuts.length : null;

  const ent = trace.entrainmentSamples ?? [];
  const paceCorrelation = pearsonCorrelation(
    ent.map((e) => e.callerPace),
    ent.map((e) => e.agentPace)
  );
  const loudnessPairs = ent.filter(
    (e) => Number.isFinite(e.callerEnergyDb) && Number.isFinite(e.agentGainDb)
  );
  const loudnessCorrelation = pearsonCorrelation(
    loudnessPairs.map((e) => e.callerEnergyDb),
    loudnessPairs.map((e) => e.agentGainDb)
  );

  // Compute composite 0-100 Human Physics Score from whichever dimensions were observed
  const components = [];
  if (medianGapMs !== null) {
    // Peak score around 200 ms median gap; penalize premature cut-offs & >700 ms hesitation
    const distPenalty = Math.min(55, Math.abs(medianGapMs - 200) * 0.08);
    const cutoffPenalty = (prematureCutoffRate ?? 0) * 45;
    const pausePenalty = (awkwardPauseRate ?? 0) * 35;
    components.push(Math.max(0, 100 - distPenalty - cutoffPenalty - pausePenalty));
  }
  if (medianYieldMs !== null) {
    // Target <= 150 ms yield latency
    const yieldScore = medianYieldMs <= 150 ? 100 : Math.max(0, 100 - (medianYieldMs - 150) * 0.22);
    components.push(yieldScore);
  }
  if (backchannelSurvivalRate !== null) {
    components.push(backchannelSurvivalRate * 100);
  }
  if (unheardHallucinationRate !== null) {
    components.push((1 - unheardHallucinationRate) * 100);
  }
  if (paceCorrelation !== null) {
    // Map correlation [-0.2, 0.85] -> [0, 100] (gentle positive entrainment is ideal)
    const entScore = Math.max(0, Math.min(100, ((paceCorrelation + 0.2) / 0.95) * 100));
    components.push(entScore);
  }
  if (loudnessCorrelation !== null) {
    // Include loudness entrainment honestly so inverted loudness (-0.83) is penalized, not hidden.
    const loudScore = Math.max(0, Math.min(100, ((loudnessCorrelation + 0.2) / 0.95) * 100));
    components.push(loudScore);
  }

  const compositeScore =
    components.length > 0
      ? Math.round(components.reduce((acc, s) => acc + s, 0) / components.length)
      : null;

  return {
    compositeScore,
    turnTiming: {
      count: gaps.length,
      medianGapMs: round2(medianGapMs),
      p90GapMs: round2(p90GapMs),
      sweetSpotRate: round2(sweetSpotRate),
      prematureCutoffRate: round2(prematureCutoffRate),
      awkwardPauseRate: round2(awkwardPauseRate),
    },
    duplexBargeIn: {
      yieldCount: yields.length,
      medianYieldMs: round2(medianYieldMs),
      p90YieldMs: round2(p90YieldMs),
      backchannelCount: bcs.length,
      backchannelSurvivalRate: round2(backchannelSurvivalRate),
    },
    boundaryTruthfulness: {
      interruptedReplyCount: cuts.length,
      unheardHallucinationRate: round2(unheardHallucinationRate),
    },
    entrainment: {
      sampleCount: ent.length,
      paceCorrelation: round2(paceCorrelation),
      loudnessCorrelation: round2(loudnessCorrelation),
    },
  };
}
