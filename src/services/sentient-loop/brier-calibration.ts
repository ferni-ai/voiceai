/**
 * Rolling Brier Score, BSS, and 5-Bin ECE over canonical `OntologyPrediction` outcomes.
 * @module services/sentient-loop/brier-calibration
 */
import {
  computeBrierError,
  isTerminalPredictionStatus,
  type OntologyPrediction,
  type TerminalPredictionStatus,
} from '../../memory/ontology/index.js';
import type { CoachingStyleArm } from '../cognitive-loop/index.js';

export type EpistemicPosture = 'grounded_confident' | 'calibrated_tentative' | 'humble_inquiry';
export type CalibratablePrediction = Pick<OntologyPrediction, 'confidence' | 'outcome'> & {
  readonly domain?: string;
  readonly intervention?: Pick<OntologyPrediction['intervention'], 'framingHint'>;
  readonly styleArm?: CoachingStyleArm;
  readonly dependencyDrift?: number;
};
export interface DomainCalibrationMetrics {
  readonly domain: string;
  readonly sampleCount: number;
  readonly evidenceStatus: 'insufficient_evidence' | 'calibrated';
  readonly brierScore: number;
  readonly climatologyBrier: number;
  readonly brierSkillScore: number;
  readonly ece: number;
  readonly overconfidenceBias: number;
  readonly shrinkageFactor: number;
  readonly confidenceCap: number;
  readonly epistemicPosture: EpistemicPosture;
}

const COLD_CAP = 0.65;
const SCORE_MAP: Partial<Record<TerminalPredictionStatus, number>> = {
  confirmed: 1,
  prevented_by_intervention: 1,
  partially_confirmed: 0.5,
  falsified: 0,
};
const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
const round4 = (v: number): number => (Number.isFinite(v) ? Number(v.toFixed(4)) + 0 : 0);
export const normalizeDomainKey = (d?: string): string =>
  (d ?? '').trim().toLowerCase().slice(0, 48) || 'general';

export function resolveRealizedScore(pred: CalibratablePrediction): number | null {
  const out = pred.outcome;
  if (!out || !isTerminalPredictionStatus(out.outcome)) return null;
  const s = out.realizedScore;
  return typeof s === 'number' && Number.isFinite(s)
    ? clamp(s, 0, 1)
    : (SCORE_MAP[out.outcome] ?? null);
}

type PostureSummary = Pick<
  DomainCalibrationMetrics,
  'evidenceStatus' | 'shrinkageFactor' | 'confidenceCap' | 'epistemicPosture'
>;

function derivePosture(
  n: number,
  min: number,
  bss: number,
  ece: number,
  bias: number
): PostureSummary {
  const pen = Math.max(Math.max(0, bias), 0.75 * ece) + (bss < 0 ? Math.min(0.25, -0.5 * bss) : 0);
  if (n < min) {
    const hot = bias >= 0.15 || ece >= 0.18;
    const sf = hot ? COLD_CAP - 0.5 * pen : COLD_CAP;
    const cc = hot ? COLD_CAP - 0.4 * pen : COLD_CAP;
    return {
      evidenceStatus: 'insufficient_evidence',
      shrinkageFactor: round4(clamp(sf, 0.35, COLD_CAP)),
      confidenceCap: round4(clamp(cc, 0.5, COLD_CAP)),
      epistemicPosture: hot ? 'humble_inquiry' : 'calibrated_tentative',
    };
  }
  const epistemicPosture: EpistemicPosture =
    bias >= 0.12 || ece >= 0.15 || bss < 0
      ? 'humble_inquiry'
      : bss >= 0.15 && ece <= 0.08 && bias < 0.08
        ? 'grounded_confident'
        : 'calibrated_tentative';
  return {
    evidenceStatus: 'calibrated',
    shrinkageFactor: round4(clamp(1 - pen, 0.35, 1)),
    confidenceCap: round4(clamp(0.95 - 0.65 * pen, 0.5, 0.95)),
    epistemicPosture,
  };
}

function fiveBinEce(pts: ReadonlyArray<{ p: number; y: number }>): number {
  if (pts.length === 0) return 0;
  const acc = Array.from({ length: 5 }, () => [0, 0] as [number, number]);
  for (const { p, y } of pts) {
    const b = acc[Math.min(4, Math.floor(p * 5))];
    if (b !== undefined) {
      b[0] += p;
      b[1] += y;
    }
  }
  return acc.reduce((sum, [sp, sy]) => sum + Math.abs(sp - sy) / pts.length, 0);
}

/** Computes rolling Brier Score, BSS vs. climatology, 5-bin ECE, shrinkage, and posture. */
export function computeDomainCalibration(
  predictions: readonly CalibratablePrediction[],
  opts: { domain?: string; minSamples?: number; maxWindowSize?: number } = {}
): DomainCalibrationMetrics {
  const pts = predictions
    .flatMap((pred) => {
      const y = Number.isFinite(pred.confidence) ? resolveRealizedScore(pred) : null;
      if (y === null) return [];
      const p = clamp(pred.confidence, 0, 1);
      const err = pred.outcome?.brierError;
      const okErr =
        typeof err === 'number' && Number.isFinite(err) && pred.outcome?.realizedScore !== null;
      return [{ p, y, sqErr: okErr ? clamp(err, 0, 1) : computeBrierError(p, y) }];
    })
    .slice(-Math.max(1, Math.floor(opts.maxWindowSize ?? 200)));
  const n = pts.length;
  const bs = n > 0 ? pts.reduce((s, x) => s + x.sqErr, 0) / n : 0.25;
  const meanP = n > 0 ? pts.reduce((s, x) => s + x.p, 0) / n : 0.5;
  const meanY = n > 0 ? pts.reduce((s, x) => s + x.y, 0) / n : 0.5;
  const clim = meanY * (1 - meanY);
  const bss = n === 0 ? 0 : clim <= 1e-12 ? (bs <= 1e-12 ? 0 : -1) : 1 - bs / clim;
  const ece = fiveBinEce(pts);
  const bias = meanP - meanY;
  return {
    domain: normalizeDomainKey(opts.domain),
    sampleCount: n,
    brierScore: round4(bs),
    climatologyBrier: round4(clim),
    brierSkillScore: round4(bss),
    ece: round4(ece),
    overconfidenceBias: round4(bias),
    ...derivePosture(n, Math.max(1, Math.floor(opts.minSamples ?? 5)), bss, ece, bias),
  };
}

/** Computes per-domain calibration metrics grouped by normalized domain key. */
export function calibrateByDomain(
  predictions: readonly CalibratablePrediction[],
  opts: { minSamples?: number; maxWindowSize?: number } = {}
): Record<string, DomainCalibrationMetrics> {
  const byDom = new Map<string, CalibratablePrediction[]>();
  for (const pred of predictions) {
    const k = normalizeDomainKey(pred.domain);
    byDom.set(k, [...(byDom.get(k) ?? []), pred]);
  }
  return Object.fromEntries(
    [...byDom.entries()].map(([domain, list]) => [
      domain,
      computeDomainCalibration(list, { ...opts, domain }),
    ])
  );
}

/** Applies domain shrinkage toward neutral (0.5) and enforces the calibrated confidence cap. */
export function shrinkConfidence(rawProb: number, metrics: DomainCalibrationMetrics): number {
  const hi = clamp(metrics.confidenceCap, 0.05, 1);
  const lo = Math.min(hi, Math.max(0.05, 1 - hi));
  return round4(clamp(0.5 + (clamp(rawProb, 0, 1) - 0.5) * metrics.shrinkageFactor, lo, hi));
}
