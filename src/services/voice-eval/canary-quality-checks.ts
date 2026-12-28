/**
 * Hard quality invariants and humanness / vsHuman ratchet checks.
 */

import type {
  AggregatedCohortMetrics,
  CanaryDiagnosticTag,
  CanaryFinding,
  CanaryThresholds,
} from './canary-gate-types.js';

type F = CanaryFinding;
type Tag = CanaryDiagnosticTag;
type C = AggregatedCohortMetrics;
type NumKey = 'audibleFalseStarts' | 'markupInCaptions' | 'phantomEchoes' | 'selfInterrupts';

const ZERO_INVARIANTS: Array<[Tag, string, NumKey]> = [
  ['audible_false_start', 'audibleFalseStarts', 'audibleFalseStarts'],
  ['markup_leak', 'markupInCaptions', 'markupInCaptions'],
  ['phantom_echo', 'echo.phantomCallerCaptions', 'phantomEchoes'],
  ['self_interruption', 'echo.selfInterruptions', 'selfInterrupts'],
];

const mk = (
  severity: F['severity'],
  tag: Tag,
  metric: string,
  message: string,
  [candidate, baseline, threshold, delta]: Array<number | null | undefined> = []
): F => ({ severity, tag, metric, message, baseline, candidate, threshold, delta });

/** Evaluates non-negotiable quality invariants that trigger instant rollback. */
export function checkHardInvariants(b: C, c: C, t: CanaryThresholds, out: F[]): void {
  if (c.gateTotal > 0 && c.gatePassed < c.gateTotal) {
    const f = c.gateFailedPredicates.length ? ` (${c.gateFailedPredicates.join(', ')})` : '';
    const bv = b.gateTotal > 0 ? b.gatePassed : null;
    const msg = `Gates ${c.gatePassed}/${c.gateTotal}${f}`;
    out.push(
      mk('rollback', 'gate_predicate_failure', 'gate', msg, [c.gatePassed, bv, c.gateTotal])
    );
  }
  for (const [tag, metric, key] of ZERO_INVARIANTS) {
    if (c[key] > 0) {
      out.push(mk('rollback', tag, metric, `${metric}=${c[key]} (> 0)`, [c[key], b[key], 0]));
    }
  }
  if (c.therapistRateMax !== null && c.therapistRateMax > 0) {
    const msg = `Therapist rate ${c.therapistRateMax.toFixed(2)} > 0`;
    out.push(
      mk('rollback', 'therapist_register', 'therapistRate', msg, [
        c.therapistRateMax,
        b.therapistRateMax,
        0,
      ])
    );
  }
  if (c.sttWer !== null && c.sttWer > t.sttWerRollbackMax) {
    const cleanBase = b.sttWer !== null && b.sttWer <= t.sttWerBaselineMax;
    const regressed = b.sttWer !== null && c.sttWer - b.sttWer > t.sttWerMaxDelta;
    if (cleanBase || regressed) {
      const d = b.sttWer !== null ? c.sttWer - b.sttWer : null;
      const msg = `STT WER ${c.sttWer.toFixed(3)} > ${t.sttWerRollbackMax}`;
      out.push(
        mk('rollback', 'stt_wer_regression', 'stt.wer', msg, [
          c.sttWer,
          b.sttWer,
          t.sttWerRollbackMax,
          d,
        ])
      );
    }
  }
}

function checkStyle(b: C, c: C, t: CanaryThresholds, out: F[]): void {
  const qr = c.questionEndRate;
  if (
    qr !== null &&
    qr > t.questionEndRateMax &&
    (b.questionEndRate === null || qr > b.questionEndRate + 0.05)
  ) {
    const msg = `Question-end ${qr.toFixed(2)} > ${t.questionEndRateMax}`;
    out.push(
      mk('hold', 'question_end_rate_high', 'questionEndRate', msg, [
        qr,
        b.questionEndRate,
        t.questionEndRateMax,
      ])
    );
  }
  const sr = c.selfRepairRate;
  if (
    sr !== null &&
    sr < t.selfRepairRateMin &&
    b.selfRepairRate !== null &&
    b.selfRepairRate >= t.selfRepairRateMin
  ) {
    const msg = `Self-repair ${sr.toFixed(2)} < ${t.selfRepairRateMin}`;
    out.push(
      mk('hold', 'self_repair_low', 'humanness.selfRepairRate', msg, [
        sr,
        b.selfRepairRate,
        t.selfRepairRateMin,
      ])
    );
  }
  if (c.wordsPerTurnP25 === null || c.wordsPerTurnP75 === null) return;
  const sp = c.wordsPerTurnP75 - c.wordsPerTurnP25;
  const bsp =
    b.wordsPerTurnP25 !== null && b.wordsPerTurnP75 !== null
      ? b.wordsPerTurnP75 - b.wordsPerTurnP25
      : null;
  if (sp < t.wordsSpreadMin && (bsp === null || bsp >= t.wordsSpreadMin + 4)) {
    out.push(
      mk(
        'hold',
        'words_elasticity_collapsed',
        'humanness.wordsPerTurn',
        `Spread ${sp} < ${t.wordsSpreadMin}`,
        [sp, bsp, t.wordsSpreadMin]
      )
    );
  }
}

/** Evaluates humanness bands and vsHuman dimension ratchet against baseline. */
export function checkHumannessAndVsHuman(b: C, c: C, t: CanaryThresholds, out: F[]): void {
  const [fp, bfp] = [c.filledPausesPer100Words, b.filledPausesPer100Words];
  if (fp !== null && fp > t.filledPausesMax) {
    const msg = `Filled pauses ${fp}/100w > ${t.filledPausesMax}`;
    out.push(
      mk('rollback', 'hesitation_double_stack', 'humanness.filledPausesPer100Words', msg, [
        fp,
        bfp,
        t.filledPausesMax,
      ])
    );
  } else if (fp !== null && fp < t.filledPausesMin && bfp !== null && bfp >= t.filledPausesMin) {
    const msg = `Filled pauses ${fp}/100w < ${t.filledPausesMin}`;
    out.push(
      mk('hold', 'filled_pause_underflow', 'humanness.filledPausesPer100Words', msg, [
        fp,
        bfp,
        t.filledPausesMin,
      ])
    );
  }
  if (c.vsHumanPassed !== null && b.vsHumanPassed !== null && c.vsHumanPassed < b.vsHumanPassed) {
    const d = c.vsHumanPassed - b.vsHumanPassed;
    const msg = `vsHuman ${b.vsHumanPassed} -> ${c.vsHumanPassed}/${c.vsHumanTotal ?? 8}`;
    out.push(
      mk(d <= -2 ? 'rollback' : 'hold', 'vshuman_regression', 'vsHuman', msg, [
        c.vsHumanPassed,
        b.vsHumanPassed,
        null,
        d,
      ])
    );
  }
  checkStyle(b, c, t, out);
}
