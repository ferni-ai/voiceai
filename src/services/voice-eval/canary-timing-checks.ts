/**
 * Full-duplex timing, barge-in yield, backchannel collision, and per-turn
 * latency diagnostic checks.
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
type MKey =
  | 'replyDelayP50Ms'
  | 'replyDelayP90Ms'
  | 'perceivedDelayP50Ms'
  | 'turn4DelayMs'
  | 'bargeInYieldMs'
  | 'bcSteppedOnRate'
  | 'midTurnCutoffRate';
type TKey = keyof CanaryThresholds;

const CEILINGS: Array<[Tag, string, MKey, TKey]> = [
  ['latency_p50_ceiling', 'replyDelayMs.p50', 'replyDelayP50Ms', 'replyDelayP50CeilingMs'],
  ['barge_in_slow_yield', 'bargeInYieldMs', 'bargeInYieldMs', 'bargeInYieldMaxMs'],
  ['backchannel_step_on', 'presence.bcSteppedOnRate', 'bcSteppedOnRate', 'bcSteppedOnMaxRate'],
  ['mid_turn_cutoff', 'midTurnCutoffRate', 'midTurnCutoffRate', 'midTurnCutoffMaxRate'],
];

const DELTAS: Array<[Tag, string, MKey, TKey, TKey]> = [
  [
    'latency_p50_regression',
    'replyDelayMs.p50',
    'replyDelayP50Ms',
    'replyDelayP50RollbackDeltaMs',
    'replyDelayP50HoldDeltaMs',
  ],
  [
    'latency_p90_regression',
    'replyDelayMs.p90',
    'replyDelayP90Ms',
    'replyDelayP90RollbackDeltaMs',
    'replyDelayP90HoldDeltaMs',
  ],
  [
    'perceived_delay_regression',
    'perceivedDelayMs.p50',
    'perceivedDelayP50Ms',
    'perceivedDelayP50RollbackDeltaMs',
    'perceivedDelayP50HoldDeltaMs',
  ],
  [
    't4_hold_bloat',
    'turn4DelayMs',
    'turn4DelayMs',
    't4HoldBloatRollbackDeltaMs',
    't4HoldBloatDeltaMs',
  ],
];

const mk = (
  severity: F['severity'],
  tag: Tag,
  metric: string,
  message: string,
  [candidate, baseline, threshold, delta]: Array<number | null | undefined> = []
): F => ({ severity, tag, metric, message, baseline, candidate, threshold, delta });

/** Evaluates full-duplex timing, barge-in yield, backchannels, and cut-offs. */
export function checkTimingAndTurnTaking(b: C, c: C, t: CanaryThresholds, out: F[]): void {
  for (const [tag, metric, key, tKey] of CEILINGS) {
    const [cv, thr] = [c[key], t[tKey]];
    if (cv !== null && cv > thr) {
      out.push(mk('rollback', tag, metric, `${metric} ${cv} > ${thr}`, [cv, b[key], thr]));
    }
  }
  for (const [tag, metric, key, rbKey, hKey] of DELTAS) {
    const [bv, cv, rb, hold] = [b[key], c[key], t[rbKey], t[hKey]];
    if (cv === null || bv === null || cv - bv < hold) continue;
    const d = cv - bv;
    const isRb = d >= rb;
    const msg = `${metric} +${Math.round(d)} ms (${Math.round(bv)} -> ${Math.round(cv)} ms)`;
    out.push(mk(isRb ? 'rollback' : 'hold', tag, metric, msg, [cv, bv, isRb ? rb : hold, d]));
  }
  if (
    c.bargeInYieldMs !== null &&
    c.bargeInYieldMs <= t.bargeInYieldMaxMs &&
    b.bargeInYieldMs !== null &&
    c.bargeInYieldMs - b.bargeInYieldMs >= t.bargeInYieldMaxDeltaMs
  ) {
    const d = c.bargeInYieldMs - b.bargeInYieldMs;
    const vals = [c.bargeInYieldMs, b.bargeInYieldMs, t.bargeInYieldMaxDeltaMs, d];
    out.push(
      mk('hold', 'barge_in_slow_yield', 'bargeInYieldMs', `Barge-in +${Math.round(d)} ms`, vals)
    );
  }
  if (c.bargeInMissedYields > 0) {
    const msg = `Failed to yield on ${c.bargeInMissedYields} interrupt(s)`;
    out.push(
      mk('rollback', 'barge_in_missed_yield', 'talkOver.interruptYielded', msg, [
        c.bargeInMissedYields,
        b.bargeInMissedYields,
        0,
      ])
    );
  }
  if (
    c.turn1DelayMs !== null &&
    c.restTurnsMedianMs !== null &&
    c.turn1DelayMs >= t.coldPodT1FloorMs &&
    c.turn1DelayMs - c.restTurnsMedianMs >= t.coldPodT1SpikeAboveRestMs
  ) {
    const d = c.turn1DelayMs - c.restTurnsMedianMs;
    const msg = `Turn-1 cold-pod spike (${Math.round(c.turn1DelayMs)} vs ${Math.round(c.restTurnsMedianMs)} ms; +${Math.round(d)} ms)`;
    out.push(
      mk('hold', 'cold_pod_t1_spike', 'turn1DelayMs', msg, [
        c.turn1DelayMs,
        null,
        t.coldPodT1SpikeAboveRestMs,
        d,
      ])
    );
  }
}
