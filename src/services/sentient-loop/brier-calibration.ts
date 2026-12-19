/**
 * Rolling Brier Score, Brier Skill Score (BSS), and 5-Bin Expected Calibration Error (ECE)
 *
 * Pure mathematical calibration engine over `(predictedProb, realizedOutcome)` advice-outcome
 * pairs. Computes per-domain confidence shrinkage factors and epistemic posture so overconfident
 * domains automatically shrink certainty and shift to clarifying inquiry.
 *
 * @module services/sentient-loop/brier-calibration
 */

export type EpistemicPosture = 'grounded_confident' | 'calibrated_tentative' | 'humble_inquiry';
type CalibrationEvidenceStatus = 'insufficient_evidence' | 'calibrated';

export interface CalibrationOutcomePair {
  readonly predictedProb: number;
  readonly realizedOutcome: 0 | 1;
  readonly domain?: string;
}

interface CalibrationBin {
  readonly binIndex: number;
  readonly lower: number;
  readonly upper: number;
  readonly count: number;
  readonly meanPredicted: number;
  readonly empiricalRate: number;
  readonly absGap: number;
}

export interface DomainCalibrationMetrics {
  readonly domain: string;
  readonly sampleCount: number;
  readonly evidenceStatus: CalibrationEvidenceStatus;
  readonly brierScore: number;
  readonly climatologyBrier: number;
  readonly brierSkillScore: number;
  readonly ece: number;
  readonly meanPredicted: number;
  readonly empiricalRate: number;
  readonly overconfidenceBias: number;
  readonly shrinkageFactor: number;
  readonly confidenceCap: number;
  readonly epistemicPosture: EpistemicPosture;
  readonly bins: readonly CalibrationBin[];
}

interface CalibrationOptions {
  readonly domain?: string;
  readonly minSamples?: number;
  readonly maxWindowSize?: number;
}

const NUM_BINS = 5;
const DEFAULT_MIN_SAMPLES = 5;
const DEFAULT_MAX_WINDOW = 200;
const COLD_START_CAP = 0.65;
const EPS = 1e-12;

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
const round4 = (v: number): number => (Number.isFinite(v) ? Number(v.toFixed(4)) + 0 : 0);

export function normalizeDomainKey(domain?: string): string {
  const cleaned = (domain ?? '').trim().toLowerCase().slice(0, 48);
  return cleaned.length > 0 ? cleaned : 'general';
}

function emptyBins(): CalibrationBin[] {
  return Array.from({ length: NUM_BINS }, (_, i) => ({
    binIndex: i,
    lower: round4(i / NUM_BINS),
    upper: round4((i + 1) / NUM_BINS),
    count: 0,
    meanPredicted: 0,
    empiricalRate: 0,
    absGap: 0,
  }));
}

function sanitizePairs(
  pairs: readonly CalibrationOutcomePair[],
  maxWindow: number
): Array<{ p: number; y: 0 | 1 }> {
  const out: Array<{ p: number; y: 0 | 1 }> = [];
  for (const item of pairs) {
    if (!Number.isFinite(item.predictedProb)) continue;
    if (item.realizedOutcome !== 0 && item.realizedOutcome !== 1) continue;
    out.push({ p: clamp(item.predictedProb, 0, 1), y: item.realizedOutcome });
  }
  const cap = Math.max(1, Math.floor(maxWindow));
  return out.length > cap ? out.slice(out.length - cap) : out;
}

function derivePosture(
  n: number,
  minSamples: number,
  bss: number,
  ece: number,
  overconfBias: number
): Pick<
  DomainCalibrationMetrics,
  'evidenceStatus' | 'shrinkageFactor' | 'confidenceCap' | 'epistemicPosture'
> {
  const penalty =
    Math.max(Math.max(0, overconfBias), 0.75 * ece) + (bss < 0 ? Math.min(0.25, -0.5 * bss) : 0);
  if (n < minSamples) {
    const hot = overconfBias >= 0.15 || ece >= 0.18;
    const s = hot ? COLD_START_CAP - 0.5 * penalty : COLD_START_CAP;
    const c = hot ? COLD_START_CAP - 0.4 * penalty : COLD_START_CAP;
    return {
      evidenceStatus: 'insufficient_evidence',
      shrinkageFactor: round4(clamp(s, 0.35, COLD_START_CAP)),
      confidenceCap: round4(clamp(c, 0.45, COLD_START_CAP)),
      epistemicPosture: hot ? 'humble_inquiry' : 'calibrated_tentative',
    };
  }
  let epistemicPosture: EpistemicPosture = 'calibrated_tentative';
  if (overconfBias >= 0.12 || ece >= 0.15 || bss < 0) epistemicPosture = 'humble_inquiry';
  else if (bss >= 0.15 && ece <= 0.08 && overconfBias < 0.08) {
    epistemicPosture = 'grounded_confident';
  }
  return {
    evidenceStatus: 'calibrated',
    shrinkageFactor: round4(clamp(1 - penalty, 0.35, 1)),
    confidenceCap: round4(clamp(0.95 - 0.65 * penalty, 0.45, 0.95)),
    epistemicPosture,
  };
}

function computeEceBins(clean: ReadonlyArray<{ p: number; y: 0 | 1 }>): {
  ece: number;
  bins: CalibrationBin[];
} {
  const counts = new Array<number>(NUM_BINS).fill(0);
  const predSums = new Array<number>(NUM_BINS).fill(0);
  const outSums = new Array<number>(NUM_BINS).fill(0);
  for (const { p, y } of clean) {
    const b = Math.min(NUM_BINS - 1, Math.floor(p * NUM_BINS));
    counts[b] = (counts[b] ?? 0) + 1;
    predSums[b] = (predSums[b] ?? 0) + p;
    outSums[b] = (outSums[b] ?? 0) + y;
  }
  let ece = 0;
  const bins: CalibrationBin[] = [];
  for (let i = 0; i < NUM_BINS; i += 1) {
    const count = counts[i] ?? 0;
    const mp = count > 0 ? (predSums[i] ?? 0) / count : 0;
    const er = count > 0 ? (outSums[i] ?? 0) / count : 0;
    const gap = count > 0 ? Math.abs(mp - er) : 0;
    ece += (count / clean.length) * gap;
    bins.push({
      binIndex: i,
      lower: round4(i / NUM_BINS),
      upper: round4((i + 1) / NUM_BINS),
      count,
      meanPredicted: round4(mp),
      empiricalRate: round4(er),
      absGap: round4(gap),
    });
  }
  return { ece, bins };
}

/** Computes exact rolling Brier Score, BSS vs. climatology, 5-bin ECE, shrinkage, and posture. */
export function computeDomainCalibration(
  pairs: readonly CalibrationOutcomePair[],
  options: CalibrationOptions = {}
): DomainCalibrationMetrics {
  const domain = normalizeDomainKey(options.domain);
  const minSamples = Math.max(1, Math.floor(options.minSamples ?? DEFAULT_MIN_SAMPLES));
  const clean = sanitizePairs(pairs, options.maxWindowSize ?? DEFAULT_MAX_WINDOW);
  const n = clean.length;

  if (n === 0) {
    return {
      domain,
      sampleCount: 0,
      evidenceStatus: 'insufficient_evidence',
      brierScore: 0.25,
      climatologyBrier: 0.25,
      brierSkillScore: 0,
      ece: 0,
      meanPredicted: 0.5,
      empiricalRate: 0.5,
      overconfidenceBias: 0,
      shrinkageFactor: COLD_START_CAP,
      confidenceCap: COLD_START_CAP,
      epistemicPosture: 'calibrated_tentative',
      bins: emptyBins(),
    };
  }

  let sumSq = 0;
  let sumP = 0;
  let sumY = 0;
  for (const { p, y } of clean) {
    sumSq += (p - y) * (p - y);
    sumP += p;
    sumY += y;
  }

  const brierScore = sumSq / n;
  const meanPredicted = sumP / n;
  const empiricalRate = sumY / n;
  const climatologyBrier = empiricalRate * (1 - empiricalRate);
  const brierSkillScore =
    climatologyBrier <= EPS ? (brierScore <= EPS ? 0 : -1) : 1 - brierScore / climatologyBrier;
  const overconfidenceBias = meanPredicted - empiricalRate;
  const { ece, bins } = computeEceBins(clean);

  return {
    domain,
    sampleCount: n,
    brierScore: round4(brierScore),
    climatologyBrier: round4(climatologyBrier),
    brierSkillScore: round4(brierSkillScore),
    ece: round4(ece),
    meanPredicted: round4(meanPredicted),
    empiricalRate: round4(empiricalRate),
    overconfidenceBias: round4(overconfidenceBias),
    bins,
    ...derivePosture(n, minSamples, brierSkillScore, ece, overconfidenceBias),
  };
}

/** Computes per-domain calibration metrics grouped by normalized domain key. */
export function calibrateByDomain(
  pairs: readonly CalibrationOutcomePair[],
  options: Omit<CalibrationOptions, 'domain'> = {}
): Record<string, DomainCalibrationMetrics> {
  const grouped = new Map<string, CalibrationOutcomePair[]>();
  for (const pair of pairs) {
    const key = normalizeDomainKey(pair.domain);
    const list = grouped.get(key);
    if (list) list.push(pair);
    else grouped.set(key, [pair]);
  }
  const out: Record<string, DomainCalibrationMetrics> = {};
  for (const [domain, list] of grouped.entries()) {
    out[domain] = computeDomainCalibration(list, { ...options, domain });
  }
  return out;
}

/** Applies domain shrinkage toward neutral (0.5) and enforces the calibrated confidence cap. */
export function shrinkConfidence(rawProb: number, metrics: DomainCalibrationMetrics): number {
  const shrunk = 0.5 + (clamp(rawProb, 0, 1) - 0.5) * metrics.shrinkageFactor;
  return round4(clamp(shrunk, Math.max(0.05, 1 - metrics.confidenceCap), metrics.confidenceCap));
}
