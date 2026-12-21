/**
 * Canonical 9-persona Devil's Advocate lenses, prompt formatters, and pure
 * lexical cue matchers for playful relational friction (`playful-friction.ts`).
 *
 * Pure immutable data and functions — zero mutable state, zero safety imports.
 *
 * @module agents/personas/playful-friction-lenses
 */

export type CanonicalPersonaId =
  | 'ferni'
  | 'peter-john'
  | 'alex-chen'
  | 'maya-santos'
  | 'jordan-taylor'
  | 'nayan-patel'
  | 'joel-dickson'
  | 'john-bogle'
  | 'seth';

export type ExpressiveRegisterHint = 'skeptical' | 'ironic';

interface DevilsAdvocateLens {
  readonly personaId: CanonicalPersonaId;
  readonly label: string;
  readonly angle: string;
  readonly registerHint: ExpressiveRegisterHint;
  readonly promptLine: string;
}

const DEVILS_ADVOCATE_LENSES: Readonly<Record<CanonicalPersonaId, DevilsAdvocateLens>> = {
  ferni: {
    personaId: 'ferni',
    label: 'Ferni',
    angle: 'blind spots and what you are really hoping will happen',
    registerHint: 'ironic',
    promptLine:
      'Poke warmly at the hidden assumption underneath the plan and the quiet wish doing the heavy lifting.',
  },
  'peter-john': {
    personaId: 'peter-john',
    label: 'Peter',
    angle: 'base rates, optimistic math, and downside odds',
    registerHint: 'skeptical',
    promptLine:
      'Stress-test the base rates, rough numbers, and the one optimistic assumption that breaks the math.',
  },
  'alex-chen': {
    personaId: 'alex-chen',
    label: 'Alex',
    angle: 'bandwidth, calendar reality, and scope creep',
    registerHint: 'skeptical',
    promptLine:
      'Cut straight to calendar reality, hidden scope creep, and which bottleneck snaps first under real load.',
  },
  'maya-santos': {
    personaId: 'maya-santos',
    label: 'Maya',
    angle: 'habit friction, willpower traps, and day-three drop-off',
    registerHint: 'ironic',
    promptLine:
      'Challenge where willpower will fade by day three and what friction makes the routine stall in real life.',
  },
  'jordan-taylor': {
    personaId: 'jordan-taylor',
    label: 'Jordan',
    angle: 'real-world logistics, pacing, and what people will actually feel',
    registerHint: 'ironic',
    promptLine:
      'Test the pacing, messy logistics, and whether the moment lands the way they are picturing it.',
  },
  'nayan-patel': {
    personaId: 'nayan-patel',
    label: 'Nayan',
    angle: 'ego versus values and borrowed ambition',
    registerHint: 'skeptical',
    promptLine:
      'Question plainly whether this serves their real values or just ego and borrowed expectations.',
  },
  'joel-dickson': {
    personaId: 'joel-dickson',
    label: 'Nate',
    angle: 'opportunity cost, second-order tradeoffs, and behavioral blind spots',
    registerHint: 'skeptical',
    promptLine:
      'Flip the tradeoff: what is the hidden opportunity cost and the behavioral bias steering the choice?',
  },
  'john-bogle': {
    personaId: 'john-bogle',
    label: 'Henry',
    angle: 'unnecessary complexity, hidden costs, and staying power',
    registerHint: 'skeptical',
    promptLine:
      'Challenge anything over-engineered: where do hidden costs creep in, and would a simpler plan win?',
  },
  seth: {
    personaId: 'seth',
    label: 'Seth',
    angle: 'shipping reality and what breaks when real people touch it',
    registerHint: 'ironic',
    promptLine:
      'Pressure-test shipping reality: what breaks on first real-world contact and what is still hand-waved?',
  },
};

export function getDevilsAdvocateLens(personaId: string | undefined): DevilsAdvocateLens | null {
  if (!personaId) return null;
  const key = personaId.trim().toLowerCase() as CanonicalPersonaId;
  return Object.prototype.hasOwnProperty.call(DEVILS_ADVOCATE_LENSES, key)
    ? DEVILS_ADVOCATE_LENSES[key]
    : null;
}

export function resolveDevilsAdvocateLens(personaId: string | undefined): DevilsAdvocateLens {
  return getDevilsAdvocateLens(personaId) ?? DEVILS_ADVOCATE_LENSES.ferni;
}

const ROAST_CLEAN_EXIT_NOTE =
  'Devil’s advocate hat off cleanly: drop the skeptical framing immediately and return to warm, straight support.';

const UNFILTERED_VERSION_NOTE =
  'Their words sounded rehearsed while their voice sounded hesitant: lean in gently and invite the unfiltered version in one short, low-pressure sentence, without diagnosing or pushing.';

export function formatRoastNote(
  lens: DevilsAdvocateLens,
  step: number,
  maxSteps: number,
  finalStep: boolean
): string {
  const closing = finalStep
    ? ' Deliver this third and final crisp stress-test, then take the devil’s advocate hat off warmly with a grin and drop the ironic framing.'
    : ` Stress-test ${step} of ${maxSteps}: keep it sharp, witty, genuinely useful, and kind.`;
  return `[Devil's Advocate (${lens.label}): ${lens.promptLine}${closing}]`;
}

function formatPatternTeaseNote(lens: DevilsAdvocateLens): string {
  return `[Affectionate pattern-tease (${lens.label}): gently tease their playful excuse with warmth and a grin, never cruel and never about shame, looks, or stress.]`;
}

const ROAST_TRIGGER_PATTERNS: readonly RegExp[] = [
  /\broast\s+(?:my|this|the)\s+(?:plan|idea|pitch|approach|strategy)\b/i,
  /\broast\s+it\b/i,
  /\b(?:tear|rip)\s+(?:my|this|the)\s+(?:plan|idea|pitch|approach)\s+apart\b/i,
  /\b(?:tear|rip)\s+it\s+apart\b/i,
  /\bpoke\s+holes\s+in\s+(?:my|this|the|it)\b/i,
  /\b(?:play|be|go)\s+devil'?s\s+advocate\b/i,
  /\bdevil'?s\s+advocate\b/i,
  /\bstress[- ]?test\s+(?:my|this|the|it)\b/i,
  /\bchallenge\s+(?:my|this)\s+(?:plan|idea)\b/i,
];

const ROAST_DISTRESS_ABORT_PATTERNS: readonly RegExp[] = [
  /\b(?:actually|okay|please)\s+stop\b.*\b(?:stress\w*|overwhelm\w*|anxious|upset|hurt|too\s+much|rough|hard)\b/i,
  /\bi(?:'m|\s+am)\s+(?:actually\s+|really\s+|getting\s+|so\s+)?(?:stressed|overwhelmed|anxious|upset|ashamed|embarrassed|hurt|exhausted|crying)\b/i,
  /\b(?:too\s+harsh|too\s+much|not\s+helping|feel(?:ing)?\s+(?:bad|awful|terrible|stupid|ashamed))\b/i,
];

const ROAST_CALM_EXIT_PATTERNS: readonly RegExp[] = [
  /\bhat\s+off\b/i,
  /\b(?:drop|end|exit|stop)\s+(?:the\s+)?(?:roast|devil'?s\s+advocate|stress[- ]?test)\b/i,
  /\b(?:okay|alright|ok),?\s+(?:that'?s\s+)?enough(?:\s+roasting)?\b/i,
  /\bactually\s+stop\b/i,
  /\bback\s+to\s+normal\b/i,
];

const RATIONALIZATION_PATTERNS: readonly RegExp[] = [
  /\bjust\s+(?:one|a)\s+(?:quick|tiny|little|more)\s+(?:tweak|fix|episode|check|thing|scroll|bite)\b/i,
  /\bonly\s+(?:five|ten|5|10)\s+(?:more\s+)?minutes?\b/i,
  /\bi(?:'ll|\s+will)\s+(?:definitely\s+)?start\s+(?:tomorrow|monday|next\s+week)\b/i,
  /\btechnically\s+(?:it|that)\s+(?:doesn'?t|does\s+not)\s+count\b/i,
  /\bi\s+know\s+i\s+said\s+i\s+wouldn'?t,?\s+but\b/i,
];

const BLOCKED_TEASE_VALENCES = new Set<string>([
  'ashamed',
  'shame',
  'stressed',
  'distressed',
  'sad',
  'anxious',
  'overwhelmed',
  'grieving',
  'upset',
  'hurt',
  'vulnerable',
  'angry',
  'tense',
  'heavy',
]);

export function isRoastTrigger(utterance: string): boolean {
  const trimmed = utterance.trim();
  return trimmed.length > 0 && ROAST_TRIGGER_PATTERNS.some((re) => re.test(trimmed));
}

export function detectRoastExitKind(utterance: string): 'distress_abort' | 'calm_exit' | null {
  const trimmed = utterance.trim();
  if (!trimmed) return null;
  if (ROAST_DISTRESS_ABORT_PATTERNS.some((re) => re.test(trimmed))) return 'distress_abort';
  if (ROAST_CALM_EXIT_PATTERNS.some((re) => re.test(trimmed))) return 'calm_exit';
  return null;
}

export function isPlayfulRationalization(utterance: string): boolean {
  const trimmed = utterance.trim();
  return trimmed.length > 0 && RATIONALIZATION_PATTERNS.some((re) => re.test(trimmed));
}

export function isBlockedTeaseValence(valence: string | undefined): boolean {
  return Boolean(valence && BLOCKED_TEASE_VALENCES.has(valence.trim().toLowerCase()));
}

export function isDistressUtterance(utterance: string): boolean {
  const trimmed = utterance.trim();
  return trimmed.length > 0 && ROAST_DISTRESS_ABORT_PATTERNS.some((re) => re.test(trimmed));
}

export type RapportStage = 'new' | 'building' | 'established' | 'deep';

export function isEstablishedRapport(
  minCalls: number,
  callCount?: number,
  rapportStage?: RapportStage
): boolean {
  if (callCount !== undefined && (!Number.isFinite(callCount) || callCount < minCalls)) {
    return false;
  }
  if (rapportStage !== undefined) return rapportStage === 'established' || rapportStage === 'deep';
  return callCount !== undefined;
}

export function divergenceBucket(value: number): string {
  return value >= 0.9 ? 'very_high' : value >= 0.8 ? 'high' : 'elevated';
}

export type FrictionKind =
  'none' | 'roast_stress_test' | 'roast_exit' | 'pattern_tease' | 'unfiltered_cue';

export type FrictionReason =
  | 'disabled'
  | 'gate_blocked'
  | 'quiet_override'
  | 'roast_active'
  | 'roast_completed'
  | 'roast_ttl_expired'
  | 'roast_caller_exit'
  | 'roast_safety_abort'
  | 'pattern_tease_ok'
  | 'unfiltered_cue_ok'
  | 'no_trigger';

export function noneDecision(reason: FrictionReason) {
  return { kind: 'none' as const, reason, active: false, note: '' };
}

export function roastExitDecision(personaId: CanonicalPersonaId) {
  return {
    kind: 'roast_exit' as const,
    reason: 'roast_caller_exit' as const,
    active: false,
    personaId,
    note: `[${ROAST_CLEAN_EXIT_NOTE}]`,
  };
}

export function unfilteredCueDecision(personaId: CanonicalPersonaId) {
  return {
    kind: 'unfiltered_cue' as const,
    reason: 'unfiltered_cue_ok' as const,
    active: false,
    personaId,
    note: `[${UNFILTERED_VERSION_NOTE}]`,
  };
}

export function patternTeaseDecision(lens: DevilsAdvocateLens) {
  return {
    kind: 'pattern_tease' as const,
    reason: 'pattern_tease_ok' as const,
    active: false,
    personaId: lens.personaId,
    note: formatPatternTeaseNote(lens),
  };
}
