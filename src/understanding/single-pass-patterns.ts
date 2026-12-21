/**
 * Deterministic pattern tables and closed-set schemas for single-pass Turn N
 * classification (<150ms budget).
 *
 * @module understanding/single-pass-patterns
 */
import { z } from 'zod';

const INTENTS = [
  'question',
  'lookup',
  'request',
  'share',
  'decision',
  'planning',
  'emotional_support',
  'ack',
  'closing',
] as const;
const URGENCIES = ['low', 'normal', 'high', 'immediate'] as const;
const BOUNDARIES = ['direct_reflex', 'read_only_lookup', 'deep_deliberation'] as const;
const LOOKUPS = [
  'calendar',
  'email',
  'finance',
  'episodes',
  'contacts',
  'tasks',
  'weather',
] as const;
const SPECIALISTS = ['maya', 'peter', 'alex', 'jordan', 'nayan'] as const;
const EMOTIONS = [
  'neutral',
  'warm',
  'excited',
  'amused',
  'stressed',
  'sad',
  'anxious',
  'frustrated',
  'tender',
] as const;

export type TurnIntent = (typeof INTENTS)[number];
export type TurnUrgency = (typeof URGENCIES)[number];
export type KnowledgeBoundary = (typeof BOUNDARIES)[number];
export type ReadOnlyLookupHint = (typeof LOOKUPS)[number];
export type SpecialistHint = (typeof SPECIALISTS)[number];

export interface TurnEmotion {
  readonly primary: (typeof EMOTIONS)[number];
  readonly valence: -2 | -1 | 0 | 1 | 2;
  readonly arousal: 'low' | 'med' | 'high';
}

export const LLM_RESPONSE_SCHEMA = z
  .object({
    intent: z.enum(INTENTS),
    urgency: z.enum(URGENCIES),
    knowledgeBoundary: z.enum(BOUNDARIES),
    requiresReadOnlyLookup: z.boolean(),
    lookupHints: z.array(z.enum(LOOKUPS)).max(4),
    specialistHints: z.array(z.enum(SPECIALISTS)).max(3),
    emotion: z.object({
      primary: z.enum(EMOTIONS),
      valence: z.union([z.literal(-2), z.literal(-1), z.literal(0), z.literal(1), z.literal(2)]),
      arousal: z.enum(['low', 'med', 'high']),
    }),
    confidence: z.number().min(0).max(1),
  })
  .strict();

export const LOOKUP_PATTERNS: ReadonlyArray<readonly [ReadOnlyLookupHint, RegExp]> = [
  [
    'calendar',
    /\b(calendar|schedule|meeting|meetings|appointment|free\s+(?:at|on|today|tomorrow)|what(?:'s| is) on my)\b/i,
  ],
  ['email', /\b(email|emails|inbox|gmail|message from|did .+ reply|mail)\b/i],
  [
    'finance',
    /\b(budget|cash\s*flow|spending|balance|account|plaid|expense|expenses|bill|bills|invest|savings)\b/i,
  ],
  [
    'episodes',
    /\b(remember when|last time we talked|earlier call|what did i say|did i mention|promised|commitment)\b/i,
  ],
  ['contacts', /\b(phone number|contact info|address for|who is .+ number)\b/i],
  ['tasks', /\b(tasks?|to-?do|reminders?|errands?|on my list)\b/i],
  ['weather', /\b(weather|forecast|temperature|rain(?:ing)?|snow(?:ing)?)\b/i],
];

export const SPECIALIST_PATTERNS: ReadonlyArray<readonly [SpecialistHint, RegExp]> = [
  ['maya', /\b(habit|habits|sleep|workout|exercise|hrv|health|routine|energy|tired|exhausted)\b/i],
  [
    'peter',
    /\b(budget|money|cash\s*flow|invest|salary|offer|mortgage|rent|savings|debt|financial|tax)\b/i,
  ],
  ['alex', /\b(calendar|schedule|email|inbox|meeting|delegate|tasks?|deadline|agenda)\b/i],
  [
    'jordan',
    /\b(trip|travel|flight|dinner|restaurant|party|birthday|gift|event|plan(?:ning)? a)\b/i,
  ],
  [
    'nayan',
    /\b(purpose|meaning|values|philosophy|grief|regret|torn between|life direction|legacy)\b/i,
  ],
];

export const EMOTION_PATTERNS: ReadonlyArray<readonly [RegExp, TurnEmotion]> = [
  [
    /\b(anxious|worried|scared|panic|nervous|can'?t sleep)\b/i,
    { primary: 'anxious', valence: -1, arousal: 'high' },
  ],
  [
    /\b(overwhelmed|stressed|exhausted|burned|too much)\b/i,
    { primary: 'stressed', valence: -1, arousal: 'high' },
  ],
  [
    /\b(frustrated|annoyed|angry|mad|fed up)\b/i,
    { primary: 'frustrated', valence: -1, arousal: 'high' },
  ],
  [
    /\b(sad|lonely|miss(?:ing)?|heartbroken|grief|down)\b/i,
    { primary: 'sad', valence: -1, arousal: 'low' },
  ],
  [/\b(grateful|touched|moved|proud|love)\b/i, { primary: 'tender', valence: 1, arousal: 'low' }],
  [
    /\b(excited|thrilled|amazing|awesome|got the job|celebrate|promoted)\b/i,
    { primary: 'excited', valence: 2, arousal: 'high' },
  ],
  [/\b(haha|funny|hilarious|joke|laugh)\b/i, { primary: 'amused', valence: 1, arousal: 'med' }],
];

export const NEUTRAL_EMOTION: TurnEmotion = { primary: 'neutral', valence: 0, arousal: 'low' };
export const ACK_RE =
  /^(?:yeah|yep|yes|ok(?:ay)?|sure|got it|thanks|thank you|uh-?huh|mm-?hmm|right|cool|sounds good)(?:[,\s]+(?:yeah|yep|yes|ok(?:ay)?|sure|got it|thanks|thank you|uh-?huh|mm-?hmm|right|cool|sounds good))*[.!?\s]*$/i;
export const CLOSING_RE =
  /\b(gotta go|have to run|talk (?:soon|later|tomorrow)|bye|goodbye|good night|see you|hang up)\b/i;
export const DECISION_RE =
  /\b(should i|decid(?:e|ing)|decision|torn|weighing|pros and cons|not sure (?:if|whether)|offer|co-?sign)\b/i;
export const PLANNING_RE =
  /\b(plan(?:ning)?|itinerary|schedule out|organize|next week|prep(?:are)? for)\b/i;
export const EMOTIONAL_RE =
  /\b(overwhelmed|stressed|anxious|worried|scared|sad|lonely|exhausted|hurt|frustrated|crying|can'?t sleep)\b/i;
export const REQUEST_RE =
  /\b(can you|could you|please|help me|draft|check|find|look up|tell me|show me)\b/i;
