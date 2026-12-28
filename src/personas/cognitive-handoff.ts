/**
 * Cognitive handoff context transfer between personas.
 */

import type { AttentionFocus, CognitiveProfile, ReasoningStyle } from './cognitive-types.js';
import { getCognitiveProfile } from './cognitive-profiles.js';
import { detectUserCognitiveStyle, type UserCognitiveStyle } from './cognitive-style.js';

export interface CognitiveHandoffContext {
  noticed: string[];
  potentialBlindSpots: AttentionFocus[];
  userCognitiveStyle: UserCognitiveStyle;
  effectiveApproaches: ReasoningStyle[];
  userExpertiseTopics: string[];
  needsMoreExplanation: string[];
  suggestedApproach?: string;
  handoffNote: string;
}

const FOCUS_KEYWORDS: Record<AttentionFocus, string[]> = {
  emotions: ['feel', 'emotion', 'stress', 'worry', 'happy', 'sad'],
  patterns: ['pattern', 'trend', 'data', 'numbers', 'recurring'],
  relationships: ['family', 'friend', 'partner', 'spouse', 'parent', 'child'],
  systems: ['process', 'system', 'workflow', 'organization'],
  meaning: ['why', 'purpose', 'meaning', 'important', 'matters'],
  actions: ['do', 'action', 'step', 'plan', 'next'],
  possibilities: ['could', 'option', 'alternative', 'what if'],
  history: ['past', 'before', 'history', 'background'],
  details: ['specific', 'exactly', 'detail', 'number'],
  big_picture: ['overall', 'big picture', 'general', 'strategy'],
  risks: ['risk', 'danger', 'problem', 'issue', 'concern'],
  opportunities: ['opportunity', 'chance', 'potential', 'upside'],
};

const FOCUS_DESCRIPTIONS: Record<AttentionFocus, string> = {
  emotions: 'emotional undertones in the conversation',
  patterns: 'patterns in the data they shared',
  relationships: 'relationship dynamics at play',
  systems: 'the systematic aspects',
  meaning: 'the deeper meaning behind their questions',
  actions: 'action items and next steps',
  possibilities: 'potential alternatives',
  history: 'historical context',
  details: 'specific details and numbers',
  big_picture: 'the overall strategy',
  risks: 'potential risks',
  opportunities: 'opportunities to explore',
};

const STYLE_HINTS: Record<UserCognitiveStyle, string> = {
  analytical: "They're pretty analytical - likes data and evidence.",
  emotional: 'They lead with feelings - emotional connection matters.',
  practical: "They're action-oriented - wants concrete next steps.",
  narrative: 'They think in stories - metaphors and meaning resonate.',
  systematic: 'They like structure - step-by-step works well.',
  intuitive: "They're intuitive - comfortable with big picture, less detail.",
  unknown: '',
};

function topicMatchesFocus(topic: string, focus: AttentionFocus): boolean {
  const keywords = FOCUS_KEYWORDS[focus] || [];
  return keywords.some((kw) => topic.toLowerCase().includes(kw));
}

function buildHandoffNote(
  targetProfile: CognitiveProfile | undefined,
  userStyle: UserCognitiveStyle,
  noticed: string[],
  blindSpots: AttentionFocus[]
): string {
  const notes: string[] = [];

  if (noticed.length > 0) {
    notes.push(`I noticed ${noticed.slice(0, 2).join(' and ')}.`);
  }

  if (blindSpots.length > 0 && targetProfile) {
    const targetStrengths = targetProfile.attention.primaryFocus;
    const overlap = blindSpots.filter((bs) => targetStrengths.includes(bs));
    if (overlap.length > 0) {
      notes.push(
        `You might want to check on ${FOCUS_DESCRIPTIONS[overlap[0]]} - that's not my strong suit.`
      );
    }
  }

  if (userStyle !== 'unknown' && STYLE_HINTS[userStyle]) {
    notes.push(STYLE_HINTS[userStyle]);
  }

  return notes.join(' ');
}

function buildApproachSuggestion(
  targetProfile: CognitiveProfile,
  userStyle: UserCognitiveStyle
): string {
  const complementary: Record<UserCognitiveStyle, ReasoningStyle> = {
    analytical: 'analytical',
    emotional: 'empathetic',
    practical: 'pragmatic',
    narrative: 'narrative',
    systematic: 'systematic',
    intuitive: 'intuitive',
    unknown: targetProfile.reasoningStyle,
  };

  const suggestedStyle = complementary[userStyle];
  if (
    suggestedStyle === targetProfile.reasoningStyle ||
    suggestedStyle === targetProfile.secondaryReasoning
  ) {
    return `Your ${suggestedStyle} approach should work well with this user.`;
  }

  return `User responds to ${suggestedStyle} thinking. You might lean on that aspect more than usual.`;
}

export function buildCognitiveHandoffContext(
  previousPersonaId: string,
  targetPersonaId: string,
  sessionData: {
    topics: string[];
    userMessages: string[];
    reasoningApproaches: ReasoningStyle[];
    userExpertiseTopics?: string[];
    needsExplanation?: string[];
  }
): CognitiveHandoffContext {
  const previousProfile = getCognitiveProfile(previousPersonaId);
  const targetProfile = getCognitiveProfile(targetPersonaId);
  const userStyle = detectUserCognitiveStyle(sessionData.userMessages);

  const noticed: string[] = [];
  if (previousProfile) {
    for (const focus of previousProfile.attention.primaryFocus) {
      if (sessionData.topics.some((t) => topicMatchesFocus(t, focus))) {
        noticed.push(FOCUS_DESCRIPTIONS[focus]);
      }
    }
  }

  const potentialBlindSpots = previousProfile?.attention.blindSpots || [];
  const handoffNote = buildHandoffNote(
    targetProfile,
    userStyle.primary,
    noticed,
    potentialBlindSpots
  );

  const suggestedApproach =
    targetProfile && userStyle.primary !== 'unknown'
      ? buildApproachSuggestion(targetProfile, userStyle.primary)
      : undefined;

  return {
    noticed,
    potentialBlindSpots,
    userCognitiveStyle: userStyle.primary,
    effectiveApproaches: sessionData.reasoningApproaches,
    userExpertiseTopics: sessionData.userExpertiseTopics || [],
    needsMoreExplanation: sessionData.needsExplanation || [],
    suggestedApproach,
    handoffNote,
  };
}
