/**
 * One overall deadline on the reply gate's escalation (CRISIS_ESCALATION_DEADLINE, #3998, off by
 * default).
 *
 * Once the classifier's verdict is in, the gate's escalation (crisis-gate.ts) runs its easing
 * steps one after another: the grounded release, the who-read, the turn's other reads, the
 * adjudicator and the lone-read after-check, each with its own budget and none with one over all
 * of them. The model's reply is held, unspoken, the whole time, so a caller in crisis can sit in
 * silence for several seconds while the steps that could only ease the read finish.
 *
 * With the flag on, the chain gets ESCALATION_DEADLINE_MS. When it runs past that, the
 * classifier's own decision stands with no easing step, as CRISIS_GATE_FAIL_CLOSED settles a
 * chain that rejects after the verdict (crisis-gate-failure.ts): the crisis line goes out now,
 * never the held reply in its place. A verdict that never raised the read stands as none, and
 * the held reply goes out as it would have. The chain keeps running; its late answer is ignored.
 * A stood decision also confirms the call's risk, as the gate's own stood path does, so a late
 * easing step's release can't lift the after-call memory hold. It skips the who-read too: help
 * that a late who-read would send to someone else (911 for them) goes out as the caller's own.
 *
 * @module CrisisEscalationDeadline
 */

import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { applyClassifierVerdict } from '../safety/crisis-guard.js';
import { raisedTo, type CrisisGateDecision, type PatternTurn } from './crisis-gate-decision.js';

const log = createLogger({ module: 'CrisisGate' }); // the gate's own log lines

/**
 * The most the easing steps may hold a reply after the verdict. Their own budgets add up to
 * about 4.7 s (grounded release 1.5 s, adjudicator 1.2 s, easing 2 s), on top of the
 * classifier's hold of up to 1 s.
 */
const ESCALATION_DEADLINE_MS = 2_500;

type Decided = Promise<CrisisGateDecision | null>;
type CrisisVerdict = Parameters<typeof applyClassifierVerdict>[1];
/** Confirms the call's risk once a decision stands (crisis-gate-failure.ts confirmStood). */
type ConfirmStood = (call: string | undefined) => void;

/** A reply gate turn, as the deadline needs it. */
interface DeadlineTurn extends PatternTurn {
  escalate: (verdict: CrisisVerdict | null) => Decided;
  call: string | undefined;
  env: Record<string, string | undefined>;
}

/** The turn's escalation, with the deadline when CRISIS_ESCALATION_DEADLINE is on. */
export function withEscalationDeadline(
  turn: DeadlineTurn,
  confirm: ConfirmStood,
  ms = ESCALATION_DEADLINE_MS
): DeadlineTurn['escalate'] {
  if (!flagOn('CRISIS_ESCALATION_DEADLINE', turn.env)) return turn.escalate;
  return async (verdict) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<CrisisGateDecision | null>((resolve) => {
      timer = setTimeout(() => resolve(standing(turn, verdict, ms, confirm)), ms);
    });
    try {
      return await Promise.race([turn.escalate(verdict), late]);
    } finally {
      clearTimeout(timer);
    }
  };
}

/** The classifier's own decision, with no easing step: what stands when the chain runs late. */
function standing(
  turn: DeadlineTurn,
  verdict: CrisisVerdict | null,
  ms: number,
  confirm: ConfirmStood
): CrisisGateDecision | null {
  const stood = raisedTo(turn, applyClassifierVerdict(turn.detection, verdict, turn.env));
  if (stood) confirm(turn.call); // a late release is then ignored (crisis-memory-hold.ts)
  log.warn(
    { action: stood?.action ?? 'none', source: 'escalation_deadline', deadlineMs: ms },
    'CRISIS_GATE'
  );
  return stood;
}
