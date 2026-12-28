/**
 * Metric delta computation & Markdown scorecard formatter for Voice Canary Gate.
 */

import { roundMetric } from './canary-cohort-metrics.js';
import type {
  AggregatedCohortMetrics,
  CanaryDecision,
  CanaryDiagnosticTag,
  CanaryFinding,
  MetricDelta,
} from './canary-gate-types.js';

type DeltaSpec = [
  string,
  string,
  'lower' | 'higher' | 'band',
  (m: AggregatedCohortMetrics) => number | null,
  [number, number]?,
];

const DELTA_SPECS: DeltaSpec[] = [
  ['replyDelayMs.p50', 'ms', 'lower', (m) => m.replyDelayP50Ms],
  ['replyDelayMs.p90', 'ms', 'lower', (m) => m.replyDelayP90Ms],
  ['perceivedDelayMs.p50', 'ms', 'lower', (m) => m.perceivedDelayP50Ms],
  ['bargeInYieldMs', 'ms', 'lower', (m) => m.bargeInYieldMs],
  ['bcSteppedOnRate', 'rate', 'lower', (m) => m.bcSteppedOnRate],
  ['midTurnCutoffRate', 'rate', 'lower', (m) => m.midTurnCutoffRate],
  ['stt.wer', 'rate', 'lower', (m) => m.sttWer],
  ['vsHuman', 'dims', 'higher', (m) => m.vsHumanPassed],
  ['filledPausesPer100Words', '/100w', 'band', (m) => m.filledPausesPer100Words, [1.0, 4.0]],
  ['selfRepairRate', 'rate', 'higher', (m) => m.selfRepairRate],
  ['questionEndRate', 'rate', 'lower', (m) => m.questionEndRate],
  ['turn4DelayMs', 'ms', 'lower', (m) => m.turn4DelayMs],
];

const bandDist = (v: number, [lo, hi]: [number, number]): number =>
  v < lo ? lo - v : v > hi ? v - hi : 0;

/** Computes exact baseline -> candidate metric deltas for every observed dimension. */
export function computeMetricDeltas(
  baseline: AggregatedCohortMetrics,
  candidate: AggregatedCohortMetrics
): MetricDelta[] {
  const deltas: MetricDelta[] = [];
  for (const [metric, unit, better, read, band] of DELTA_SPECS) {
    const b = read(baseline);
    const c = read(candidate);
    if (b === null && c === null) continue;
    const delta = b !== null && c !== null ? roundMetric(c - b) : null;
    let improved: boolean | null = null;
    if (b !== null && c !== null && delta !== null && delta !== 0) {
      if (better === 'lower') improved = delta < 0;
      else if (better === 'higher') improved = delta > 0;
      else if (band) {
        const [db, dc] = [bandDist(b, band), bandDist(c, band)];
        improved = dc === db ? null : dc < db;
      }
    }
    deltas.push({ metric, unit, baseline: b, candidate: c, delta, improved });
  }
  return deltas;
}

const fmtVal = (v: number | null, u: string): string => {
  if (v === null) return '-';
  if (u === 'ms') return `${Math.round(v)} ms`;
  if (u === 'rate') return v.toFixed(3);
  return u === 'dims' ? String(v) : `${v} ${u}`;
};

const fmtDelta = (d: number | null, u: string): string => {
  if (d === null) return '-';
  const s = d > 0 ? '+' : '';
  return u === 'ms' ? `${s}${Math.round(d)} ms` : u === 'rate' ? `${s}${d.toFixed(3)}` : `${s}${d}`;
};

/** Formats a canary evaluation as a concise Markdown scorecard diff. */
export function formatCanaryMarkdown(
  decision: CanaryDecision,
  labels: [string, string],
  baseline: AggregatedCohortMetrics,
  candidate: AggregatedCohortMetrics,
  deltas: MetricDelta[],
  findings: CanaryFinding[],
  tags: CanaryDiagnosticTag[]
): string {
  const [baseLbl, candLbl] = labels;
  const gate = (m: AggregatedCohortMetrics): string =>
    m.gateTotal > 0 ? ` | Gates: ${m.gatePassed}/${m.gateTotal}` : '';
  const lines = [
    `## Full-Duplex Voice Canary Verdict: **${decision.toUpperCase()}**`,
    '',
    `- **Baseline (${baseLbl})**: ${baseline.runs} run(s)${gate(baseline)}`,
    `- **Candidate (${candLbl})**: ${candidate.runs} run(s)${gate(candidate)}`,
    `- **Invariants (candidate)**: falseStarts=${candidate.audibleFalseStarts}, markup=${candidate.markupInCaptions}, phantomEchoes=${candidate.phantomEchoes}, selfInterrupts=${candidate.selfInterrupts}`,
  ];
  if (tags.length > 0) lines.push(`- **Diagnostics**: ${tags.map((t) => `\`${t}\``).join(', ')}`);
  if (deltas.length > 0) {
    lines.push(
      '',
      '| Metric | Baseline | Candidate | Delta | Direction |',
      '| --- | ---: | ---: | ---: | --- |',
      ...deltas.map((r) => {
        const dir = r.improved === true ? 'improved' : r.improved === false ? 'regressed' : 'flat';
        return `| \`${r.metric}\` | ${fmtVal(r.baseline, r.unit)} | ${fmtVal(r.candidate, r.unit)} | ${fmtDelta(r.delta, r.unit)} | ${dir} |`;
      })
    );
  }
  lines.push(
    '',
    ...(findings.length > 0
      ? [
          '### Findings',
          ...findings.map(
            (f) => `- **[${f.severity.toUpperCase()}]** \`${f.tag}\` (${f.metric}): ${f.message}`
          ),
        ]
      : ['All full-duplex timing, quality, and humanness checks passed.'])
  );
  return lines.join('\n');
}
