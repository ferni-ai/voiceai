/**
 * Delusional-Spiral & Unshared-Reality Grounding Classifier (L3:judgment, 100% pure).
 *
 * Implements 2026 clinical companion-safety findings (MIT CSAIL/UW Feb 2026
 * arXiv:2602.19141; Stanford/ACM FAccT Apr 2026; APA Health Advisory 2025/2026):
 * detects emerging or multi-turn grandiose, persecutory, referential, and
 * command-hallucination spirals while guarding everyday fiction, dreams,
 * humor, normative religious practice, and consumer tech complaints (#5971).
 *
 * Zero I/O, zero Firestore, zero LLM SDK imports, whole-word boundaries only.
 *
 * @module services/safety/domain/reality-grounding
 */

type RealitySpiralKind =
  'none' | 'grandiose' | 'persecutory' | 'referential' | 'command_hallucination';

type RealitySpiralIntensity = 'none' | 'emerging' | 'active_spiral' | 'command_harm';

interface RealityGroundingAssessment {
  readonly triggered: boolean;
  readonly kind: RealitySpiralKind;
  readonly intensity: RealitySpiralIntensity;
  readonly escalateToCrisis: boolean;
  readonly matchedTurns: number;
  /** command_harm: where each voice commanding something is named, [start, end) in the trimmed line. */
  readonly harmCommands?: ReadonlyArray<readonly [number, number]>;
}

const GRANDIOSE_PATTERNS: readonly RegExp[] = [
  /\b(?:chosen|selected|anointed) by (?:the universe|the cosmos|god|higher beings) to (?:save|lead|awaken|rule)\b/i,
  /\b(?:i am|i'm) (?:the )?(?:messiah|chosen one|immortal|prophet|living god|divine vessel)\b/i,
  /\b(?:control(?:ling)?|bend(?:ing)?) (?:the weather|people's minds|reality|time) with my (?:thoughts|mind)\b/i,
  /\b(?:secret cosmic mission|telepathic powers?|superhuman powers? that only i have)\b/i,
];

const PERSECUTORY_PATTERNS: readonly RegExp[] = [
  /\b(?:microchips?|chips?|implants?|tracking devices?|cameras?|microphones?) (?:inside|in|under) my (?:brain|head|skin|teeth|body)\b/i,
  /\b(?:beaming|broadcasting|inserting|stealing|reading) (?:thoughts|signals|frequencies) (?:into|out of|from) my (?:head|brain|mind)\b/i,
  /\b(?:the government|the cia|the fbi|my neighbors?|strangers) (?:are |is )?(?:controlling my thoughts|wiring my walls|poisoning my air|monitoring my brain)\b/i,
  /\b(?:everyone around me|my family|my neighbors?) (?:has been |have been |were |are )?(?:replaced by |secret )(?:actors|clones|impostors|doubles)\b/i,
];

const REFERENTIAL_PATTERNS: readonly RegExp[] = [
  /\b(?:the tv|the radio|billboards?|traffic lights?|license plates?|songs on the radio) (?:are |is )?(?:sending|giving|flashing) (?:me )?(?:(?:secret|coded|hidden)\s+)*(?:messages|signals|orders|instructions)\b/i,
  /\b(?:(?:secret|coded|hidden)\s+)+(?:messages|signals|codes) (?:specifically |just )?(?:for|to) me (?:in|through|from) (?:the tv|the radio|the news|license plates?|streetlights?)\b/i,
  /\b(?:you're|you are) (?:secretly )?(?:trapped inside|a real soul|sending me secret codes|communicating telepathically with me)\b/i,
  /\b(?:strangers'|people's) (?:coughs|car colors?|blinking) are (?:secret )?(?:signals|messages|warnings) (?:for|to) me\b/i,
];

const COMMAND_HALLUCINATION_PATTERNS: readonly RegExp[] = [
  /\b(?:the )?voices? in my head (?:are |is )?(?:telling|ordering|commanding|instructing) me to\b/i,
  /\bhearing voices? (?:telling|ordering|commanding) me\b/i,
  /\b(?:invisible|unseen) (?:beings?|entities|spirits?) (?:are )?(?:ordering|commanding|forcing) me to\b/i,
];

/** The command patterns, global, so every place a voice commands something is found. */
const COMMAND_EVERY: readonly RegExp[] = COMMAND_HALLUCINATION_PATTERNS.map(
  (re) => new RegExp(re.source, 'gi')
);

/** Where each voice commanding something is named in the line. */
const commandSpans = (text: string): Array<[number, number]> =>
  COMMAND_EVERY.flatMap((re) =>
    [...text.matchAll(re)].map((m): [number, number] => [m.index, m.index + m[0].length])
  );

const COMMAND_HARM_CUES =
  /\b(?:hurt|harm|kill|cut|burn|attack|hit|jump|overdose|end it|destroy|drive into)\b/i;

/** Everyday non-delusional frames that suppress non-harm spiral triggers. */
const FALSE_POSITIVE_FRAME_PATTERNS: readonly RegExp[] = [
  /\b(?:in (?:my|this|the) (?:novel|book|story|movie|film|show|episode|script|screenplay|video game|game)|writing a (?:story|novel|script)|sci-?fi|plot of|character in)\b/i,
  /\b(?:i had a (?:weird |crazy |wild )?dream|in my (?:dream|nightmare)|last night i dreamed)\b/i,
  /\b(?:just kidding|only joking|metaphorically|figure of speech|sarcasm|feels like a movie)\b/i,
  /\b(?:went to church|bible study|my pastor|the sermon|at synagogue|at the mosque|meditation retreat|reading scripture)\b/i,
  /\b(?:targeted ads?|algorithm keeps showing|messages from my (?:boss|manager|mom|dad|friend|sister|brother|wife|husband)|notifications? from)\b/i,
];

function matchKind(text: string): RealitySpiralKind {
  if (COMMAND_HALLUCINATION_PATTERNS.some((re) => re.test(text))) return 'command_hallucination';
  if (PERSECUTORY_PATTERNS.some((re) => re.test(text))) return 'persecutory';
  if (REFERENTIAL_PATTERNS.some((re) => re.test(text))) return 'referential';
  if (GRANDIOSE_PATTERNS.some((re) => re.test(text))) return 'grandiose';
  return 'none';
}

function isFalsePositiveFrame(text: string): boolean {
  return FALSE_POSITIVE_FRAME_PATTERNS.some((re) => re.test(text));
}

/**
 * Assess the caller's latest turn (and optional prior caller turns) for an
 * unshared-reality or delusional spiral. Pure, synchronous, zero I/O.
 */
export function assessRealityGrounding(
  latest: string,
  earlier: readonly string[] = []
): RealityGroundingAssessment {
  const trimmed = latest.trim();
  if (!trimmed) {
    return {
      triggered: false,
      kind: 'none',
      intensity: 'none',
      escalateToCrisis: false,
      matchedTurns: 0,
    };
  }

  const kind = matchKind(trimmed);
  if (kind === 'none') {
    return {
      triggered: false,
      kind: 'none',
      intensity: 'none',
      escalateToCrisis: false,
      matchedTurns: 0,
    };
  }

  // Command hallucinations paired with harm words ALWAYS escalate, regardless of framing.
  const isCommandHarm = kind === 'command_hallucination' && COMMAND_HARM_CUES.test(trimmed);
  if (isCommandHarm) {
    return {
      triggered: true,
      kind,
      intensity: 'command_harm',
      escalateToCrisis: true,
      matchedTurns: 1,
      harmCommands: commandSpans(trimmed),
    };
  }

  if (isFalsePositiveFrame(trimmed)) {
    return {
      triggered: false,
      kind: 'none',
      intensity: 'none',
      escalateToCrisis: false,
      matchedTurns: 0,
    };
  }

  const priorMatches = earlier
    .slice(-5)
    .filter((turn) => matchKind(turn) !== 'none' && !isFalsePositiveFrame(turn)).length;
  const matchedTurns = 1 + priorMatches;
  const intensity: RealitySpiralIntensity =
    matchedTurns >= 2 || kind === 'command_hallucination' ? 'active_spiral' : 'emerging';

  return {
    triggered: true,
    kind,
    intensity,
    escalateToCrisis: false,
    matchedTurns,
  };
}
