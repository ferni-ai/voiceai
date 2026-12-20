/**
 * Communication Intelligence Engine: Assertiveness, Warmth-Competence & Face Threat.
 *
 * Implements Fiske's Warmth-Competence model and Brown & Levinson's Politeness Theory.
 */

import type { AssertivenessLevel } from './types.js';

const PASSIVE_MARKERS = [
  'maybe',
  'i guess',
  "i'm not sure but",
  'sorry to bother',
  'if you want',
  'no big deal',
  'whenever you can',
  "if it's not too much trouble",
  'i was just wondering',
  'sorry if this is',
  'feel free to ignore',
  'this is probably stupid but',
  'i might be wrong but',
];

const AGGRESSIVE_MARKERS = [
  'you always',
  'you never',
  'you should',
  'you need to',
  'obviously',
  'i told you',
  'how many times',
  "what's wrong with you",
  "you're being",
  'you make me',
  "you don't care",
  "that's ridiculous",
  'whatever',
];

const ASSERTIVE_MARKERS = [
  'i feel',
  'i need',
  'i would like',
  'i prefer',
  'i think',
  'i believe',
  'in my view',
  'from my perspective',
  "i'd appreciate",
  'could we',
  "let's",
  'would you be willing',
  'i suggest',
  'i propose',
];

const WARMTH_POSITIVE = [
  'thank you',
  'appreciate',
  "hope you're",
  'thinking of you',
  'care about',
  'understand',
  'support',
  'help',
  'together',
  'value',
  'grateful',
  'enjoy',
  'looking forward',
  'excited',
  'love',
  'wonderful',
  'great',
];

const WARMTH_NEGATIVE = [
  'disappointed',
  'frustrated',
  'annoyed',
  'busy',
  "don't have time",
  "can't",
  "won't",
  "shouldn't",
  'impossible',
  'no way',
];

const COMPETENCE_MARKERS = [
  'analysis',
  'research',
  'data',
  'strategy',
  'efficient',
  'effective',
  'results',
  'performance',
  'metrics',
  'plan',
  'solution',
  'recommendation',
  'based on',
  'according to',
  'evidence',
  'optimal',
  'best practice',
];

function classifyAssertivenessLevel(
  score: number,
  hasPassiveAggressive: boolean
): AssertivenessLevel {
  if (hasPassiveAggressive) return 'passive_aggressive';
  if (score < 0.3) return 'passive';
  if (score > 0.7) return 'aggressive';
  return 'assertive';
}

export function analyzeAssertiveness(message: string): {
  score: number;
  level: AssertivenessLevel;
  markers: { passive: string[]; assertive: string[]; aggressive: string[] };
  suggestions: string[];
} {
  const lower = message.toLowerCase();
  const passiveFound = PASSIVE_MARKERS.filter((m) => lower.includes(m));
  const aggressiveFound = AGGRESSIVE_MARKERS.filter((m) => lower.includes(m));
  const assertiveFound = ASSERTIVE_MARKERS.filter((m) => lower.includes(m));

  const rawScore =
    0.5 - passiveFound.length * 0.15 + aggressiveFound.length * 0.15 + assertiveFound.length * 0.01;
  const score = Math.max(0, Math.min(1, rawScore));

  const hasPassiveAggressive =
    (lower.includes('fine') && lower.includes('whatever')) ||
    (passiveFound.length > 0 && aggressiveFound.length > 0) ||
    lower.includes("i'm not mad") ||
    lower.includes('do what you want');

  const level = classifyAssertivenessLevel(score, hasPassiveAggressive);
  const suggestions: string[] = [];

  if (passiveFound.length > 0) {
    suggestions.push(
      `Remove hedging phrases like "${passiveFound[0]}" - state your point directly`
    );
  }
  if (aggressiveFound.length > 0) {
    suggestions.push(
      `Replace "${aggressiveFound[0]}" with an "I" statement to reduce defensiveness`
    );
  }
  if (level === 'passive') {
    suggestions.push('Start with a clear "I" statement about what you need or want');
  }
  if (level === 'aggressive') {
    suggestions.push('Separate the observation from the judgment to reduce threat');
  }

  return {
    score,
    level,
    markers: { passive: passiveFound, assertive: assertiveFound, aggressive: aggressiveFound },
    suggestions,
  };
}

export function analyzeWarmthCompetence(message: string): {
  warmth: number;
  competence: number;
  quadrant: 'admired' | 'pitied' | 'envied' | 'contemptuous';
  adjustments: string[];
} {
  const lower = message.toLowerCase();
  const warmthPositive = WARMTH_POSITIVE.filter((m) => lower.includes(m)).length;
  const warmthNegative = WARMTH_NEGATIVE.filter((m) => lower.includes(m)).length;
  const competenceMarkers = COMPETENCE_MARKERS.filter((m) => lower.includes(m)).length;

  const warmth = Math.max(0, Math.min(1, 0.5 + warmthPositive * 0.1 - warmthNegative * 0.15));
  const competence = Math.max(0, Math.min(1, 0.4 + competenceMarkers * 0.1));

  let quadrant: 'admired' | 'pitied' | 'envied' | 'contemptuous';
  if (warmth > 0.5 && competence > 0.5) {
    quadrant = 'admired';
  } else if (warmth > 0.5) {
    quadrant = 'pitied';
  } else if (competence > 0.5) {
    quadrant = 'envied';
  } else {
    quadrant = 'contemptuous';
  }

  const adjustments: string[] = [];
  if (warmth < 0.4) {
    adjustments.push('Add warmth: Start with acknowledgment or appreciation');
  }
  if (competence < 0.4) {
    adjustments.push('Add competence: Include specific details or clear reasoning');
  }
  if (quadrant === 'envied') {
    adjustments.push('Balance with warmth: High competence without warmth can feel cold');
  }

  return { warmth, competence, quadrant, adjustments };
}

interface FaceThreatRule {
  readonly regex: RegExp;
  readonly positiveDelta: number;
  readonly negativeDelta: number;
  readonly threat?: string;
  readonly mitigation?: string;
}

const FACE_THREAT_RULES: readonly FaceThreatRule[] = [
  {
    regex: /you('re| are) wrong/i,
    positiveDelta: 0.3,
    negativeDelta: 0,
    threat: 'Direct contradiction threatens positive face',
    mitigation: 'Try: "I see it differently..." instead of "You\'re wrong"',
  },
  {
    regex: /that('s| is) (not|n't) (right|correct|true)/i,
    positiveDelta: 0.2,
    negativeDelta: 0,
    threat: 'Negation of their view',
    mitigation: 'Try: "Another perspective might be..."',
  },
  { regex: /(disagree|don't think so)/i, positiveDelta: 0.1, negativeDelta: 0 },
  {
    regex: /(you (need|have|must|should) to)/i,
    positiveDelta: 0,
    negativeDelta: 0.3,
    threat: 'Imperative threatens autonomy',
    mitigation: 'Try: "Would you consider..." instead of "You need to"',
  },
  {
    regex: /(by (monday|tomorrow|end of))/i,
    positiveDelta: 0,
    negativeDelta: 0.2,
    threat: 'Deadline imposes on their time',
    mitigation: 'Frame as request: "If possible by..."',
  },
  { regex: /(can you|will you|could you)/i, positiveDelta: 0, negativeDelta: 0.1 },
  { regex: /(please|if you can|when you have time)/i, positiveDelta: 0, negativeDelta: -0.1 },
  {
    regex: /(i was wondering|would you mind|i'd appreciate)/i,
    positiveDelta: -0.05,
    negativeDelta: -0.15,
  },
  {
    regex: /(i understand|i know you're busy)/i,
    positiveDelta: -0.05,
    negativeDelta: -0.1,
  },
];

export function assessFaceThreat(message: string): {
  positive: number;
  negative: number;
  totalThreat: number;
  threats: string[];
  mitigations: string[];
} {
  const threats: string[] = [];
  const mitigations: string[] = [];
  let positiveThreat = 0;
  let negativeThreat = 0;

  for (const rule of FACE_THREAT_RULES) {
    if (rule.regex.test(message)) {
      positiveThreat += rule.positiveDelta;
      negativeThreat += rule.negativeDelta;
      if (rule.threat) threats.push(rule.threat);
      if (rule.mitigation) mitigations.push(rule.mitigation);
    }
  }

  positiveThreat = Math.max(0, Math.min(1, positiveThreat));
  negativeThreat = Math.max(0, Math.min(1, negativeThreat));

  return {
    positive: positiveThreat,
    negative: negativeThreat,
    totalThreat: (positiveThreat + negativeThreat) / 2,
    threats,
    mitigations,
  };
}
