/**
 * Multi-run cohort aggregation for the Full-Duplex Voice Canary Gate.
 */

import type {
  AggregatedCohortMetrics,
  HumannessSummary,
  VoiceEvalScorePayload,
} from './canary-gate-types.js';

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const obj = <T>(v: T | string | null | undefined): T | null =>
  v !== null && v !== undefined && typeof v === 'object' ? v : null;

export const roundMetric = (v: number, digits = 3): number => {
  const factor = 10 ** digits;
  return Math.round(v * factor) / factor;
};

const collect = (
  xs: readonly VoiceEvalScorePayload[],
  fn: (p: VoiceEvalScorePayload) => number | null
): number[] => xs.map(fn).filter((v): v is number => v !== null);

const sumBy = (
  xs: readonly VoiceEvalScorePayload[],
  fn: (p: VoiceEvalScorePayload) => number | null
): number => collect(xs, fn).reduce((a, b) => a + b, 0);

const median = (xs: number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const hi = s[mid];
  if (hi === undefined) return null;
  return s.length % 2 === 1 ? roundMetric(hi) : roundMetric(((s[mid - 1] ?? hi) + hi) / 2);
};

const maxOrNull = (xs: number[]): number | null =>
  xs.length === 0 ? null : roundMetric(Math.max(...xs));

const bargeInYieldOf = (p: VoiceEvalScorePayload): number | null =>
  num(p.bargeInYieldMs) ??
  num(obj(p.talkOver)?.interruptStopMs?.p50) ??
  num(obj(p.temporalPhysics)?.duplexBargeIn?.medianYieldMs);

const missedYieldsOf = (p: VoiceEvalScorePayload): number => {
  const to = obj(p.talkOver);
  const [ints, yld] = [num(to?.interrupts), num(to?.interruptYielded)];
  return ints !== null && ints > 0 && yld !== null ? Math.max(0, ints - yld) : 0;
};

const VS_HUMAN_BANDS: Array<
  [(h: HumannessSummary) => number | null, number | null, number | null]
> = [
  [(h) => num(h.wordsPerTurn?.p25), 5, 12],
  [(h) => num(h.wordsPerTurn?.p50), 12, 24],
  [(h) => num(h.wordsPerTurn?.p75), 30, 60],
  [(h) => num(h.questionEndRate), null, 0.2],
  [(h) => num(h.filledPausesPer100Words), 1, 4],
  [(h) => num(h.selfRepairRate), 0.08, null],
  [(h) => num(h.disagreeRate), null, 0.1],
  [(h) => num(h.markupArtifactRate), null, 0.02],
];

function extractVsHuman(p: VoiceEvalScorePayload): { passed: number; total: number } | null {
  if (p.vsHuman && typeof p.vsHuman === 'object') {
    const entries = Object.values(p.vsHuman).filter((d) => typeof d?.ok === 'boolean');
    if (entries.length > 0) {
      return { passed: entries.filter((d) => d.ok).length, total: entries.length };
    }
  }
  if (!p.humanness) return null;
  let passed = 0;
  let total = 0;
  for (const [read, lo, hi] of VS_HUMAN_BANDS) {
    const val = read(p.humanness);
    if (val === null) continue;
    total += 1;
    if ((lo === null || val >= lo) && (hi === null || val <= hi)) passed += 1;
  }
  return total > 0 ? { passed, total } : null;
}

const isTimingInvalid = (p: VoiceEvalScorePayload): boolean => {
  if (typeof p.replyDelayMs === 'string') return true;
  const invalid = p.callerAudio?.timingInvalid?.length ?? 0;
  return invalid > 0 && invalid >= (p.callerAudio?.runs ?? 1);
};

/** Aggregates a cohort of `score.json` payloads into a deterministic summary. */
export function aggregateCohort(
  payloads: readonly VoiceEvalScorePayload[]
): AggregatedCohortMetrics {
  const vsHumans = payloads
    .map(extractVsHuman)
    .filter((v): v is NonNullable<typeof v> => v !== null);
  const gates = payloads
    .map((p) => p.gate)
    .filter((g): g is NonNullable<VoiceEvalScorePayload['gate']> => Boolean(g && g.total > 0));
  const restDelays: number[] = payloads.flatMap((p) =>
    Array.isArray(p.turnDelaysMs) ? p.turnDelaysMs.slice(1).filter((v) => num(v) !== null) : []
  );

  return {
    runs: payloads.length,
    timingInvalidRuns: payloads.filter(isTimingInvalid).length,
    scenarios: [
      ...new Set(payloads.map((p) => p.scenario).filter((s): s is string => Boolean(s))),
    ].sort(),
    gatePassed: gates.reduce((a, g) => a + Math.max(0, g.passed), 0),
    gateTotal: gates.reduce((a, g) => a + g.total, 0),
    gateFailedPredicates: [...new Set(gates.flatMap((g) => g.failedPredicates ?? []))].sort(),
    audibleFalseStarts: sumBy(payloads, (p) => num(p.audibleFalseStarts)),
    markupInCaptions: sumBy(payloads, (p) => num(p.markupInCaptions)),
    phantomEchoes: sumBy(payloads, (p) => num(p.echo?.phantomCallerCaptions)),
    selfInterrupts: sumBy(payloads, (p) => num(p.echo?.selfInterruptions)),
    therapistRateMax: maxOrNull(collect(payloads, (p) => num(p.therapistRate))),
    sttWer: median(collect(payloads, (p) => num(p.stt?.wer))),
    replyDelayP50Ms: median(collect(payloads, (p) => num(obj(p.replyDelayMs)?.p50))),
    replyDelayP90Ms: median(collect(payloads, (p) => num(obj(p.replyDelayMs)?.p90))),
    perceivedDelayP50Ms: median(collect(payloads, (p) => num(obj(p.perceivedDelayMs)?.p50))),
    perceivedDelayP90Ms: median(collect(payloads, (p) => num(obj(p.perceivedDelayMs)?.p90))),
    bargeInYieldMs: median(collect(payloads, bargeInYieldOf)),
    bargeInMissedYields: sumBy(payloads, missedYieldsOf),
    bcSteppedOnRate: maxOrNull(collect(payloads, (p) => num(obj(p.presence)?.bcSteppedOnRate))),
    midTurnCutoffRate: maxOrNull(
      collect(
        payloads,
        (p) =>
          num(p.midTurnCutoffRate) ?? num(obj(p.temporalPhysics)?.turnTiming?.prematureCutoffRate)
      )
    ),
    vsHumanPassed: median(vsHumans.map((v) => v.passed)),
    vsHumanTotal: maxOrNull(vsHumans.map((v) => v.total)),
    filledPausesPer100Words: median(
      collect(payloads, (p) => num(p.humanness?.filledPausesPer100Words))
    ),
    selfRepairRate: median(collect(payloads, (p) => num(p.humanness?.selfRepairRate))),
    questionEndRate: median(
      collect(payloads, (p) => num(p.humanness?.questionEndRate) ?? num(p.questionEndRate))
    ),
    wordsPerTurnP25: median(collect(payloads, (p) => num(p.humanness?.wordsPerTurn?.p25))),
    wordsPerTurnP50: median(collect(payloads, (p) => num(p.humanness?.wordsPerTurn?.p50))),
    wordsPerTurnP75: median(collect(payloads, (p) => num(p.humanness?.wordsPerTurn?.p75))),
    turn1DelayMs: median(collect(payloads, (p) => num(p.turnDelaysMs?.[0]))),
    turn4DelayMs: median(collect(payloads, (p) => num(p.turnDelaysMs?.[3]))),
    restTurnsMedianMs: median(restDelays),
  };
}
