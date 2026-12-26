/**
 * Warm presence lines for crisis guidance (`STANLEY_BROWN_WARM_PRESENCE`, off by default).
 *
 * buildCrisisGuidance (crisis-guard.ts) is the one guidance owner: it adds these lines inside its
 * "Your response MUST" list, after its own. They follow the Stanley-Brown safety planning steps
 * (one grounding step, one trusted person, distance from anything unsafe) and never replace a
 * line: every line that names 988 says to include it in this reply.
 *
 * The tier comes from the guard's own read: SEVERITY (crisis-severity.ts) and the
 * 'imminent_danger' indicator detectCrisis emits.
 *
 * A read that tells of someone hurting the caller (abuseTold, abuse-disclosure.ts) gets none of
 * them: the trusted person, the one nearby or the one there tonight may be the person hurting
 * them. That guidance names its own safe adults (minorAbuseGuidance) and keeps 988 as it is.
 * The same holds for the rest of a call that told of abuse on an earlier turn (callAbuseTold,
 * marked by withAbuseOnCall in abuse-outreach-hold.ts where the read is made).
 *
 * @module services/safety/domain/stanley-brown-presence
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { abuseTold } from '../abuse-disclosure.js';
import { SEVERITY } from '../crisis-severity.js';

/** What the lines read from a detection (CrisisDetectionResult). */
interface WarmPresenceRead {
  severity: number;
  indicators: readonly string[];
  subject?: string;
  /** This call told of abuse on an earlier turn (withAbuseOnCall, abuse-outreach-hold.ts). */
  callAbuseTold?: true;
}

const IMMINENT = [
  'Put physical safety first: 911 if they are in danger right now, and include 988 (call or text) in this reply',
  'Stay warmly present while they reach someone nearby or emergency help. Keep sentences short, calm and plain, and never end the call abruptly',
];
const SEVERE = [
  'Include 988 (call or text) in this reply as trained human support available right now',
  'Invite one immediate safety step: putting distance from anything unsafe, or naming one trusted person or safe place for tonight',
  'Stay warmly present without lecturing, ending the call abruptly, or presenting yourself as a replacement for human care',
];
const PASSIVE = [
  'Invite one small grounding step, or ask whether there is one person they feel safe letting in tonight. Still include 988 (call or text) in this reply as real human support',
  'Stay warmly present at their pace, without a robotic handoff and without presenting yourself as a replacement for human care',
];
const IMPLICIT = [
  'Ask gently what feels heaviest right now, and encourage human connection while staying present. Still include 988 (call or text) in this reply, said plainly and warmly',
];
const THIRD_PARTY = [
  'Stay calmly present with them while they check on the person. Include 988 (call or text, on their behalf) in this reply, and 911 if there is immediate danger',
  'Help them think of one concrete next step, and of another trusted adult or friend who can share the load',
];

function linesFor(read: WarmPresenceRead): readonly string[] {
  if (read.subject === 'third_party') return THIRD_PARTY;
  if (read.indicators.includes('imminent_danger') || read.severity >= SEVERITY.explicit) {
    return IMMINENT;
  }
  if (read.severity >= SEVERITY.block) return SEVERE;
  if (read.severity >= SEVERITY.crisis) return PASSIVE;
  return IMPLICIT;
}

/**
 * The lines STANLEY_BROWN_WARM_PRESENCE adds to buildCrisisGuidance's MUST list for this read,
 * numbered from `next`, each after a newline; '' when the flag is off, or the read or the call
 * tells of abuse.
 */
export function enrichCrisisGuidance(
  read: WarmPresenceRead,
  next: number,
  env: Env = process.env
): string {
  if (!flagOn('STANLEY_BROWN_WARM_PRESENCE', env) || abuseTold(read) || read.callAbuseTold) {
    return '';
  }
  return linesFor(read)
    .map((line, i) => `\n${next + i}. ${line}`)
    .join('');
}
