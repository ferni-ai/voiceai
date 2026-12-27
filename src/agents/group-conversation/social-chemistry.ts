/**
 * Roundtable chemistry (`ROUNDTABLE_SOCIAL_CHEMISTRY`): when nobody is named, a nudge
 * toward the persona whose strengths fit what the person just said. Worry or strain
 * leans to Maya and Ferni; plans and numbers lean to Alex and Nayan.
 *
 * Whole-word cue matching only (never substrings). TeamRoundtable.selectRespondingAgents
 * adds the nudge to its keyword relevance; with the flag off the nudge is 0.
 *
 * @module agents/group-conversation/social-chemistry
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { getPersonaId, isKnownPersonaId } from '../../personas/index.js';

const TACTICAL_CUES =
  /\b(?:budget|plan|numbers|timeline|strategy|metric|metrics|schedule|forecast|cost|roi|deadline)\b/i;
const EMOTIONAL_CUES =
  /\b(?:stressed|overwhelmed|worried|anxious|tired|exhausted|hurt|scared|heavy|frustrated|hard|torn)\b/i;

/** Canonical persona id -> points when the turn carries that kind of cue. */
const EMOTIONAL_FIT: Readonly<Record<string, number>> = { 'maya-santos': 4, ferni: 3 };
const TACTICAL_FIT: Readonly<Record<string, number>> = { 'alex-chen': 4, 'nayan-patel': 3 };

/**
 * Relevance nudge for a persona (any known id or alias) on the person's turn: fit points
 * (0 to 8) over ten, so a full fit sits beside the 0.2 each matched keyword adds. 0 with the
 * flag off, and 0 for an id it does not know (never read as Ferni).
 */
export function chemistryNudge(
  personaId: string,
  utterance: string,
  env: Env = process.env
): number {
  if (!flagOn('ROUNDTABLE_SOCIAL_CHEMISTRY', env)) return 0;
  if (!isKnownPersonaId(personaId)) return 0;
  const id = getPersonaId(personaId);
  let points = 0;
  if (EMOTIONAL_CUES.test(utterance)) points += EMOTIONAL_FIT[id] ?? 0;
  if (TACTICAL_CUES.test(utterance)) points += TACTICAL_FIT[id] ?? 0;
  return points / 10;
}
