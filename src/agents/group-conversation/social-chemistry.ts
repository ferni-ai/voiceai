/**
 * Multi-party room social awareness & inter-persona roundtable chemistry
 * (`ROUNDTABLE_SOCIAL_CHEMISTRY`).
 *
 * Pure L4 rules:
 * 1. Human-to-human side-conversation suppression: stays quietly out of the
 *    way when two humans in the room are addressing each other directly or
 *    exchanging back-to-back lines without inviting an AI persona in.
 * 2. Organic role-complementary chemistry: replaces flat round-robin scoring
 *    with natural counterweight pairs (e.g. Alex crisp analysis -> Maya warm
 *    emotional counterweight; Maya -> Alex practical clarity; Jordan energy ->
 *    Peter John / Nayan calm grounding) plus direct vocative and topic-fit
 *    boosts and anti-monopoly self-penalty.
 *
 * Whole-word matching only (never substring matching on names or cues).
 *
 * @module agents/group-conversation/social-chemistry
 */
import type { GroupConversation, GroupParticipant } from './types.js';

const SIDE_CONVERSATION_WINDOW_MS = 15_000;
const TACTICAL_CUES =
  /\b(?:budget|plan|numbers|timeline|strategy|metric|metrics|schedule|forecast|cost|roi|deadline)\b/i;
const EMOTIONAL_CUES =
  /\b(?:stressed|overwhelmed|worried|anxious|tired|exhausted|hurt|scared|heavy|frustrated|hard|torn)\b/i;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function firstWordName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
}

function addressesName(text: string, displayName: string): boolean {
  const first = firstWordName(displayName);
  if (first.length < 2) return false;
  return new RegExp(`\\b${escapeRegex(first)}\\b`, 'i').test(text);
}

function personaIdOf(participant: GroupParticipant | undefined): string {
  if (!participant) return '';
  if (participant.connection.type === 'agent') return participant.connection.personaId;
  return firstWordName(participant.name);
}

function isHumanParticipant(p: GroupParticipant): boolean {
  return p.type === 'human' || p.type === 'external';
}

/**
 * Complementary inter-persona follow-up boosts: maps `previousPersonaId` to
 * preferred next counterweight personas and score bonus.
 */
const COMPLEMENTARY_PAIRS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  'alex-chen': { 'maya-santos': 6, ferni: 4, 'peter-john': 3 },
  'maya-santos': { 'alex-chen': 5, 'jordan-taylor': 4, ferni: 3 },
  'jordan-taylor': { 'peter-john': 5, 'nayan-patel': 5, 'alex-chen': 3 },
  'peter-john': { ferni: 4, 'jordan-taylor': 4, 'maya-santos': 3 },
  'nayan-patel': { ferni: 4, 'maya-santos': 4, 'jordan-taylor': 3 },
  ferni: { 'alex-chen': 3, 'maya-santos': 3, 'jordan-taylor': 3 },
};

/**
 * Returns true when two or more humans in the room are speaking directly to
 * each other without inviting any AI agent into the exchange.
 */
export function isHumanSideConversation(conversation: GroupConversation): boolean {
  const humans = Array.from(conversation.participants.values()).filter(isHumanParticipant);
  if (humans.length < 2) return false;

  const transcript = conversation.transcript;
  const latest = transcript[transcript.length - 1];
  if (!latest || latest.speakerType === 'agent') return false;

  const agents = Array.from(conversation.participants.values()).filter((p) => p.type === 'agent');
  if (agents.some((a) => addressesName(latest.text, a.name))) {
    return false; // A human explicitly invited an AI persona in
  }

  // Latest human directly addressed another human participant by name.
  const otherHumans = humans.filter((h) => h.id !== latest.speakerId);
  if (otherHumans.some((h) => addressesName(latest.text, h.name))) {
    return true;
  }

  // Rapid alternating human-to-human exchange within SIDE_CONVERSATION_WINDOW_MS.
  const prev = transcript[transcript.length - 2];
  if (
    prev &&
    prev.speakerType !== 'agent' &&
    prev.speakerId !== latest.speakerId &&
    !agents.some((a) => addressesName(prev.text, a.name))
  ) {
    const gapMs = latest.timestamp.getTime() - prev.timestamp.getTime();
    if (gapMs >= 0 && gapMs <= SIDE_CONVERSATION_WINDOW_MS) {
      return true;
    }
  }

  return false;
}

/**
 * Computes a social-chemistry score adjustment for a candidate agent based on
 * the latest utterance, direct vocatives, role complementarity, and anti-monopoly.
 */
export function chemistryScoreBoost(
  agent: GroupParticipant,
  conversation: GroupConversation
): number {
  const transcript = conversation.transcript;
  const latest = transcript[transcript.length - 1];
  if (!latest) return 0;

  const candidatePersona = personaIdOf(agent);
  let boost = 0;

  // Strong boost if the latest speaker directly addressed this agent by name.
  if (addressesName(latest.text, agent.name)) {
    boost += 12;
  }

  if (latest.speakerType === 'agent') {
    // Prevent the same agent from taking two consecutive turns.
    if (latest.speakerId === agent.id) return -10;
    const prevAgent = conversation.participants.get(latest.speakerId);
    const prevPersona = personaIdOf(prevAgent);
    boost += COMPLEMENTARY_PAIRS[prevPersona]?.[candidatePersona] ?? 0;

    // Extra empathy counterweight if the last human turn carried negative sentiment.
    const lastHuman = [...transcript].reverse().find((u) => u.speakerType !== 'agent');
    if (
      lastHuman &&
      (lastHuman.sentiment === 'negative' || EMOTIONAL_CUES.test(lastHuman.text)) &&
      (candidatePersona === 'maya-santos' || candidatePersona === 'ferni')
    ) {
      boost += 3;
    }
    return boost;
  }

  // Human just spoke: match emotional vs tactical cues to natural persona strengths.
  if (latest.sentiment === 'negative' || EMOTIONAL_CUES.test(latest.text)) {
    if (candidatePersona === 'maya-santos') boost += 4;
    else if (candidatePersona === 'ferni') boost += 3;
  }
  if (TACTICAL_CUES.test(latest.text)) {
    if (candidatePersona === 'alex-chen') boost += 4;
    else if (candidatePersona === 'nayan-patel') boost += 3;
  }

  return boost;
}
