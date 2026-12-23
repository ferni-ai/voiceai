/**
 * Roundtable chemistry (`ROUNDTABLE_SOCIAL_CHEMISTRY`): when nobody is named, a nudge
 * toward the persona whose strengths fit what the person just said. Worry or strain
 * leans to Maya and Ferni; plans and numbers lean to Alex and Nayan.
 *
 * Whole-word cue matching only (never substrings). Returns points;
 * TeamRoundtable.selectRespondingAgents adds them, scaled, to its keyword relevance.
 *
 * @module agents/group-conversation/social-chemistry
 */
import { getPersonaId } from '../../personas/index.js';

const TACTICAL_CUES =
  /\b(?:budget|plan|numbers|timeline|strategy|metric|metrics|schedule|forecast|cost|roi|deadline)\b/i;
const EMOTIONAL_CUES =
  /\b(?:stressed|overwhelmed|worried|anxious|tired|exhausted|hurt|scared|heavy|frustrated|hard|torn)\b/i;

/** Canonical persona id -> points when the turn carries that kind of cue. */
const EMOTIONAL_FIT: Readonly<Record<string, number>> = { 'maya-santos': 4, ferni: 3 };
const TACTICAL_FIT: Readonly<Record<string, number>> = { 'alex-chen': 4, 'nayan-patel': 3 };

/** Points (0 to 8) for how well a persona (any id or alias) fits the person's turn. */
export function humanTurnChemistryPoints(personaId: string, utterance: string): number {
  const id = getPersonaId(personaId);
  let points = 0;
  if (EMOTIONAL_CUES.test(utterance)) points += EMOTIONAL_FIT[id] ?? 0;
  if (TACTICAL_CUES.test(utterance)) points += TACTICAL_FIT[id] ?? 0;
  return points;
}
