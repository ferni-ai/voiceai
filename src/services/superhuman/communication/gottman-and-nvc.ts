/**
 * Communication Intelligence Engine: Gottman Four Horsemen & NVC Translation.
 */

import type { GottmanHorseman } from './types.js';

const GOTTMAN_PATTERNS: Record<
  GottmanHorseman,
  { patterns: RegExp[]; description: string; alternatives: string[] }
> = {
  criticism: {
    patterns: [
      /you always/i,
      /you never/i,
      /what('s| is) wrong with you/i,
      /why can't you/i,
      /you('re| are) (so|such a)/i,
    ],
    description: 'Attacking character rather than specific behavior',
    alternatives: [
      'Use "I" statements instead: "I feel... when... because..."',
      'Focus on specific behavior, not character',
      'Express the need behind the complaint',
    ],
  },
  contempt: {
    patterns: [
      /eye roll/i,
      /whatever/i,
      /disgust/i,
      /pathetic/i,
      /here we go again/i,
      /you('re| are) (an|a) (idiot|moron|joke)/i,
    ],
    description: 'Expression of superiority or disrespect',
    alternatives: [
      'Build culture of appreciation - notice the good',
      'Express needs without put-downs',
      'Take a break if you feel superior/disgusted',
    ],
  },
  defensiveness: {
    patterns: [
      /it('s| is) not my fault/i,
      /but you/i,
      /yes but/i,
      /i didn't/i,
      /that's not what i/i,
      /you're the one who/i,
    ],
    description: 'Self-protection without accepting responsibility',
    alternatives: [
      'Accept some responsibility, even small',
      'Focus on understanding their perspective first',
      'Say "You\'re right about [X], and..."',
    ],
  },
  stonewalling: {
    patterns: [
      /i('m| am) done/i,
      /leave me alone/i,
      /i don't want to talk/i,
      /fine/i,
      /whatever you say/i,
    ],
    description: 'Withdrawal from interaction',
    alternatives: [
      'Request a break with commitment to return: "I need 20 minutes, then let\'s talk"',
      "Self-soothe during break (don't rehearse arguments)",
      'Practice physiological calming techniques',
    ],
  },
};

export function detectGottmanPatterns(message: string): {
  detected: GottmanHorseman[];
  details: Array<{ horseman: GottmanHorseman; description: string; alternatives: string[] }>;
} {
  const detected: GottmanHorseman[] = [];
  const details: Array<{ horseman: GottmanHorseman; description: string; alternatives: string[] }> =
    [];

  for (const [horseman, config] of Object.entries(GOTTMAN_PATTERNS) as Array<
    [GottmanHorseman, (typeof GOTTMAN_PATTERNS)[GottmanHorseman]]
  >) {
    if (config.patterns.some((pattern) => pattern.test(message))) {
      detected.push(horseman);
      details.push({
        horseman,
        description: config.description,
        alternatives: config.alternatives,
      });
    }
  }

  return { detected, details };
}

const FEELING_RULES: ReadonlyArray<{ keywords: readonly string[]; feeling: string }> = [
  { keywords: ['angry', 'mad', 'furious'], feeling: 'frustrated' },
  { keywords: ['sad', 'hurt', 'disappointed'], feeling: 'disappointed' },
  { keywords: ['scared', 'worried', 'anxious'], feeling: 'worried' },
  { keywords: ['alone', 'lonely', 'abandoned'], feeling: 'disconnected' },
  { keywords: ['overwhelm', 'too much'], feeling: 'overwhelmed' },
  { keywords: ['disrespect', 'dismiss'], feeling: 'unvalued' },
];

const NEED_RULES: ReadonlyArray<{
  feelingMatch?: string;
  keywords: readonly string[];
  need: string;
}> = [
  { feelingMatch: 'disconnected', keywords: ['together', 'time'], need: 'connection' },
  {
    feelingMatch: 'unvalued',
    keywords: ['respect', 'listen'],
    need: 'respect and acknowledgment',
  },
  { feelingMatch: 'overwhelmed', keywords: [], need: 'support' },
  { keywords: ['trust', 'promise', 'reliable'], need: 'reliability and trust' },
  { keywords: ['decide', 'choice', 'control'], need: 'autonomy' },
  { keywords: ['clear', 'understand', 'confused'], need: 'clarity' },
  { keywords: ['safe', 'secure'], need: 'safety' },
];

const REQUEST_BY_NEED: Record<string, string> = {
  connection: 'spend some uninterrupted time together this week',
  'respect and acknowledgment': 'hear my perspective before responding',
  support: 'help me with [specific task]',
  'reliability and trust': 'follow through on what you said you would do',
  autonomy: 'let me make this decision myself',
  clarity: 'explain what you meant by that',
  safety: 'reassure me that [specific concern]',
  understanding: 'listen to how I experienced this',
};

function extractObservation(situation: string): string {
  let observation = situation
    .replace(/always|never|should|must|obviously/gi, '')
    .replace(/you('re| are) (so|such a)/gi, 'I noticed')
    .replace(/what('s| is) wrong with/gi, 'when')
    .replace(/lazy|stupid|careless|inconsiderate/gi, '[specific behavior]')
    .trim();

  if (
    !observation.toLowerCase().startsWith('when ') &&
    !observation.toLowerCase().startsWith('i noticed')
  ) {
    observation = `I notice that ${observation}`;
  }
  return observation;
}

function inferFeeling(situation: string): string {
  const lower = situation.toLowerCase();
  const match = FEELING_RULES.find((r) => r.keywords.some((k) => lower.includes(k)));
  return match?.feeling ?? 'concerned';
}

function inferNeed(situation: string, feeling: string): string {
  const lower = situation.toLowerCase();
  const match = NEED_RULES.find(
    (r) => r.feelingMatch === feeling || r.keywords.some((k) => lower.includes(k))
  );
  return match?.need ?? 'understanding';
}

export function translateToNVC(input: {
  situation: string;
  feeling?: string;
  underlyingNeed?: string;
  desiredAction?: string;
}): {
  observation: string;
  feeling: string;
  need: string;
  request: string;
  fullStatement: string;
} {
  const { situation, feeling, underlyingNeed, desiredAction } = input;
  const observation = extractObservation(situation);
  const inferredFeeling = feeling || inferFeeling(situation);
  const inferredNeed = underlyingNeed || inferNeed(situation, inferredFeeling);
  const request =
    desiredAction || REQUEST_BY_NEED[inferredNeed] || 'talk about how we can address this together';

  const fullStatement =
    `When ${observation}, I feel ${inferredFeeling} because I need ${inferredNeed}. ` +
    `Would you be willing to ${request}?`;

  return {
    observation,
    feeling: inferredFeeling,
    need: inferredNeed,
    request,
    fullStatement,
  };
}
