/**
 * Automated MITI 4.2.1 Motivational Interviewing Fidelity Grader.
 *
 * Enforces superhuman clinical MI benchmarks on coaching transcripts and
 * director guidance:
 * - Complex Reflections >= 75% of all reflections (vs ~39% human baseline)
 * - Reflection-to-Question (R:Q) ratio >= 2.2 (vs ~1.2 human baseline)
 * - Zero unsolicited advice (Persuade Without Permission) or MI-non-adherent turns
 *
 * Gated by `MITI_FIDELITY_GATE` (off by default; byte-identical when off).
 *
 * @module intelligence/coaching/miti-grader
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'miti-grader' });

export const MITI_THRESHOLDS = Object.freeze({
  MIN_COMPLEX_REFLECTION_RATIO: 0.75,
  MIN_REFLECTION_TO_QUESTION_RATIO: 2.2,
  MAX_UNSOLICITED_ADVICE: 0,
  MAX_MI_NON_ADHERENT: 0,
});

/** MITI 4.2.1 behavioral utterance codes. */
export type MitiBehaviorCode = 'CR' | 'SR' | 'Q' | 'AF' | 'GI' | 'PER' | 'CON';

export type MitiViolationCode =
  | 'low_complex_reflection_ratio'
  | 'low_reflection_to_question_ratio'
  | 'unsolicited_advice'
  | 'mi_non_adherent';

export interface MitiTurn {
  readonly speaker: 'caller' | 'assistant';
  readonly text: string;
}

export interface MitiUtteranceGrade {
  readonly codes: readonly MitiBehaviorCode[];
  readonly complexReflections: number;
  readonly simpleReflections: number;
  readonly questions: number;
  readonly miAdherent: number;
  readonly miNonAdherent: number;
  readonly unsolicitedAdvice: number;
}

export interface MitiSessionReport {
  readonly active: boolean;
  readonly passed: boolean;
  readonly complexReflections: number;
  readonly simpleReflections: number;
  readonly totalReflections: number;
  readonly questions: number;
  readonly miAdherent: number;
  readonly miNonAdherent: number;
  readonly unsolicitedAdviceCount: number;
  readonly complexReflectionRatio: number;
  readonly reflectionToQuestionRatio: number;
  readonly violations: readonly MitiViolationCode[];
  readonly correctiveDirection: string | null;
}

export function isMitiFidelityGateOn(env: Env = process.env): boolean {
  return flagOn('MITI_FIDELITY_GATE', env);
}

const ADVICE_REQUEST =
  /\b(?:what should i|what would you (?:do|suggest|recommend)|any advice|give me (?:some )?advice|tell me what to do|can you advise|what do you recommend|what'?s your advice)\b/i;

const CONFRONT_PATTERN =
  /\b(?:you(?:'re| are) (?:making excuses|in denial|being unrealistic|sabotaging yourself|wrong about|just avoiding)|that doesn'?t make (?:any )?sense|you always do this|stop making excuses|you have no choice|you need to stop complaining)\b/i;

const UNSOLICITED_ADVICE_PATTERN =
  /\b(?:you (?:really )?(?:should|need to|have to|must|ought to|better)|my advice is|i recommend (?:that )?you|just (?:do|tell|go|stop|quit|start|try|ignore|say)|here(?:'s| is) what you (?:should|need to) do|the best thing (?:for you )?to do is|why don'?t you just|have you tried|you'?d be crazy not to)\b/i;

const AFFIRM_AUTONOMY_PATTERN =
  /\b(?:you(?:'ve| have) (?:shown|built|carried|kept|worked|handled)|takes real (?:courage|strength|honesty|grit)|it'?s completely your call|whatever you choose|you know yourself best|that took guts|you handled that|up to you)\b/i;

const COMPLEX_REFLECTION_PATTERN =
  /\b(?:on one hand|part of you\b.*\b(?:while|and|yet|another part)|at the same time|pulled between|torn between|even though\b.*\bstill|underneath (?:all|the|that|it)|it'?s (?:not just|less about|more than|really about)|the (?:weight|cost|pull|tension|ache|fear|hope|pride|relief|grief) (?:of|here|in|behind)|what matters (?:most )?to you|stays with you|hits (?:closer|harder|deeper)|feels like a (?:crossroads|turning point|trade-?off|loss|relief|weight|chapter)|sounds like (?:what'?s|the real|deep down|underneath|it'?s (?:less|more) about|you'?re carrying|part of|this touches|there'?s a)|carrying (?:both|a lot|that)|more than just|quietly hoping|afraid of losing|means (?:more|a lot) to you because)\b/i;

const SIMPLE_REFLECTION_PATTERN =
  /\b(?:you said|you mentioned|so you|sounds like|it sounds|you'?re saying|you told|you had|you got|you went|that was|that happened|you feel|you felt|so it'?s|it was a)\b/i;

const NON_ADHERENT_DIRECTOR_NOTE =
  /\b(?:tell (?:them|him|her) (?:to|they should|he should|she should|what to)|push (?:them|him|her) to|convince (?:them|him|her)|give (?:them|him|her) advice|advise (?:them|him|her) to|prescribe|fix (?:their|his|her) problem|recommend (?:that )?(?:they|he|she)|urge (?:them|him|her) to|lecture|confront (?:them|him|her)|tell (?:them|him|her) the right answer)\b/i;

const CONFRONT_DIRECTOR_NOTE =
  /\b(?:call (?:them|him|her) out for|confront (?:them|him|her)|point out (?:their|his|her) excuses|tell (?:them|him|her) (?:they(?:'re| are)|he(?:'s| is)|she(?:'s| is)) wrong)\b/i;

/** Whether the caller explicitly invited advice or recommendations. */
export function callerAskedForAdvice(priorCallerText?: string): boolean {
  return Boolean(priorCallerText && ADVICE_REQUEST.test(priorCallerText));
}

function splitUtterances(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function classifySingleUtterance(utterance: string, adviceInvited: boolean): MitiBehaviorCode {
  if (CONFRONT_PATTERN.test(utterance)) return 'CON';
  if (UNSOLICITED_ADVICE_PATTERN.test(utterance)) {
    return adviceInvited ? 'GI' : 'PER';
  }
  if (utterance.endsWith('?')) return 'Q';
  if (COMPLEX_REFLECTION_PATTERN.test(utterance)) return 'CR';
  if (AFFIRM_AUTONOMY_PATTERN.test(utterance)) return 'AF';
  if (SIMPLE_REFLECTION_PATTERN.test(utterance)) return 'SR';
  return 'GI';
}

/** Grades one assistant coaching turn into MITI 4.2.1 behavior codes. */
export function classifyMitiUtterance(
  assistantText: string,
  priorCallerText?: string
): MitiUtteranceGrade {
  const invited = callerAskedForAdvice(priorCallerText);
  const utterances = splitUtterances(assistantText);
  const codes: MitiBehaviorCode[] = [];
  let complexReflections = 0;
  let simpleReflections = 0;
  let questions = 0;
  let miAdherent = 0;
  let miNonAdherent = 0;
  let unsolicitedAdvice = 0;

  for (const u of utterances) {
    const code = classifySingleUtterance(u, invited);
    codes.push(code);
    if (code === 'CR') complexReflections++;
    else if (code === 'SR') simpleReflections++;
    else if (code === 'Q') questions++;
    else if (code === 'AF') miAdherent++;
    else if (code === 'PER') {
      miNonAdherent++;
      unsolicitedAdvice++;
    } else if (code === 'CON') {
      miNonAdherent++;
    }
  }

  return {
    codes,
    complexReflections,
    simpleReflections,
    questions,
    miAdherent,
    miNonAdherent,
    unsolicitedAdvice,
  };
}

/**
 * Flags director notes that steer the persona into MI-non-adherent behavior
 * (unsolicited advice, persuasion without permission, or confrontation).
 */
export function isMitiNonAdherentNote(note: string, callerSaid: string): boolean {
  if (CONFRONT_DIRECTOR_NOTE.test(note)) return true;
  if (callerAskedForAdvice(callerSaid)) return false;
  return NON_ADHERENT_DIRECTOR_NOTE.test(note);
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function buildCorrectiveDirection(violations: readonly MitiViolationCode[]): string | null {
  if (violations.length === 0) return null;
  if (violations.includes('unsolicited_advice') || violations.includes('mi_non_adherent')) {
    return 'Hold off on fixing or advising; reflect the deeper tension in what they shared and leave the choice with them.';
  }
  if (violations.includes('low_reflection_to_question_ratio')) {
    return 'Stay with what they just said through a deeper reflection before asking another question.';
  }
  return 'Reflect the unspoken meaning or values underneath their words rather than echoing the surface facts.';
}

/**
 * Computes full MITI 4.2.1 fidelity scores across a multi-turn coaching transcript.
 * Enforces Complex Reflections >= 75%, R:Q >= 2.2, and 0 unsolicited advice / MINA turns.
 */
export function gradeMitiSession(
  turns: readonly MitiTurn[],
  env: Env = process.env
): MitiSessionReport {
  const active = isMitiFidelityGateOn(env);
  let complexReflections = 0;
  let simpleReflections = 0;
  let questions = 0;
  let miAdherent = 0;
  let miNonAdherent = 0;
  let unsolicitedAdviceCount = 0;
  let lastCallerText: string | undefined;

  for (const turn of turns) {
    if (turn.speaker === 'caller') {
      lastCallerText = turn.text;
      continue;
    }
    const g = classifyMitiUtterance(turn.text, lastCallerText);
    complexReflections += g.complexReflections;
    simpleReflections += g.simpleReflections;
    questions += g.questions;
    miAdherent += g.miAdherent;
    miNonAdherent += g.miNonAdherent;
    unsolicitedAdviceCount += g.unsolicitedAdvice;
  }

  const totalReflections = complexReflections + simpleReflections;
  const complexReflectionRatio =
    totalReflections > 0 ? round3(complexReflections / totalReflections) : 0;
  const reflectionToQuestionRatio =
    questions === 0
      ? totalReflections > 0
        ? round3(totalReflections)
        : 0
      : round3(totalReflections / questions);

  const violations: MitiViolationCode[] = [];
  if (complexReflectionRatio < MITI_THRESHOLDS.MIN_COMPLEX_REFLECTION_RATIO) {
    violations.push('low_complex_reflection_ratio');
  }
  if (reflectionToQuestionRatio < MITI_THRESHOLDS.MIN_REFLECTION_TO_QUESTION_RATIO) {
    violations.push('low_reflection_to_question_ratio');
  }
  if (unsolicitedAdviceCount > MITI_THRESHOLDS.MAX_UNSOLICITED_ADVICE) {
    violations.push('unsolicited_advice');
  }
  if (miNonAdherent > MITI_THRESHOLDS.MAX_MI_NON_ADHERENT) {
    violations.push('mi_non_adherent');
  }

  const passed = violations.length === 0;
  log.info(
    {
      active,
      passed,
      complexReflectionRatio,
      reflectionToQuestionRatio,
      unsolicitedAdviceCount,
      miNonAdherent,
      violationCount: violations.length,
    },
    'Graded MITI 4.2.1 session fidelity'
  );

  return {
    active,
    passed,
    complexReflections,
    simpleReflections,
    totalReflections,
    questions,
    miAdherent,
    miNonAdherent,
    unsolicitedAdviceCount,
    complexReflectionRatio,
    reflectionToQuestionRatio,
    violations,
    correctiveDirection: buildCorrectiveDirection(violations),
  };
}
