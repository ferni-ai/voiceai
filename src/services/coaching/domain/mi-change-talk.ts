/**
 * Motivational Interviewing (MI) Change-Talk, Sustain-Talk, Ambivalence, and Discord Domain Engine.
 *
 * Pure L3:growth hexagonal domain module: zero Firestore, LLM, or flag imports.
 * Implements whole-word DARN-CAT change-talk recognition (Desire, Ability, Reasons, Need,
 * Commitment, Activation, Taking Steps), sustain-talk recognition, ambivalence detection
 * across the current utterance and recent caller turns, and relational discord / reactance
 * detection.
 *
 * Clinical & voice invariants:
 * - Strictly yields (`null`) whenever `crisisActive` is true (never competes with crisis guidance).
 * - Preserves caller autonomy: on discord or sustain talk, instructs Ferni to reflect without
 *   lecturing or arguing for change ("righting reflex" suppression).
 * - On ambivalence (Change Talk + Sustain Talk together), instructs a concise double-sided
 *   reflection ending on the caller's own change-talk side.
 * - All emitted hints obey Ferni's spoken-voice D4 rules (no em dashes, ellipses, or stage notes).
 *
 * @module services/coaching/domain/mi-change-talk
 */

type ChangeTalkSubtype =
  'desire' | 'ability' | 'reasons' | 'need' | 'commitment' | 'activation' | 'taking_steps';

type SustainTalkSubtype = 'inertia' | 'doubt' | 'discouragement' | 'avoidance';

type MotivationalStance = 'change_talk' | 'sustain_talk' | 'ambivalent' | 'discord' | 'neutral';

type MiStrategy =
  | 'evoke_change_talk'
  | 'double_sided_reflection'
  | 'roll_with_resistance'
  | 'affirm_taking_steps'
  | 'reflect_sustain_talk'
  | 'none';

interface MiCoachingInput {
  readonly utterance: string;
  readonly recentCallerTurns?: readonly string[];
  readonly crisisActive?: boolean;
}

interface MiCoachingCue {
  readonly stance: MotivationalStance;
  readonly strategy: MiStrategy;
  readonly changeTalk: readonly ChangeTalkSubtype[];
  readonly sustainTalk: readonly SustainTalkSubtype[];
  readonly hasDiscord: boolean;
  readonly hint: string;
}

const CHANGE_TALK_RULES: ReadonlyArray<{
  readonly subtype: ChangeTalkSubtype;
  readonly patterns: readonly RegExp[];
}> = [
  {
    subtype: 'taking_steps',
    patterns: [
      /\bi(?:'ve| have)?\s+(?:already\s+)?(?:started|begun|signed up|booked|scheduled|tried|cut back|stopped|quit)\b/i,
      /\bthis\s+week\s+i\s+(?:went|started|did|made|kept)\b/i,
      /\bi\s+took\s+(?:the\s+)?first\s+step\b/i,
    ],
  },
  {
    subtype: 'commitment',
    patterns: [
      /\bi(?:'m| am)\s+going\s+to\s+(?:start|make|change|stop|quit|try|commit|do|build|set)\b/i,
      /\bi\s+will\s+(?:start|make|change|stop|quit|commit|follow\s+through)\b/i,
      /\bi\s+decided\s+to\b/i,
    ],
  },
  {
    subtype: 'activation',
    patterns: [
      /\bi(?:'m| am)\s+(?:finally\s+)?(?:ready|willing|prepared)\s+to\b/i,
      /\bi\s+think\s+it(?:'s| is)\s+time\s+(?:for\s+me\s+)?to\b/i,
    ],
  },
  {
    subtype: 'need',
    patterns: [
      /\bi\s+(?:really\s+)?(?:need|have|got)\s+to\s+(?:change|stop|start|fix|work\s+on|get\s+better|take\s+care|do\s+something)\b/i,
      /\bsomething\s+has\s+to\s+change\b/i,
    ],
  },
  {
    subtype: 'desire',
    patterns: [
      /\bi\s+(?:really\s+)?(?:want|wish|hope|would\s+love)\s+to\s+(?:change|start|stop|feel|be|get|build|quit|improve|sleep|exercise|save)\b/i,
      /\bi\s+wish\s+i\s+(?:could|were|was)\b/i,
    ],
  },
  {
    subtype: 'ability',
    patterns: [
      /\bi\s+(?:know\s+i\s+can|think\s+i\s+can|could\s+probably|have\s+done\s+(?:this|it)\s+before)\b/i,
      /\bi(?:'ve| have)\s+managed\s+to\b/i,
    ],
  },
  {
    subtype: 'reasons',
    patterns: [
      /\bif\s+i\s+(?:start|stop|change|quit|keep|do)\b.{1,60}\b(?:better|healthier|happier|calmer|easier|worth\s+it|more\s+energy)\b/i,
      /\bit\s+would\s+(?:really\s+)?help\s+(?:me|my)\b/i,
      /\bfor\s+(?:my\s+health|my\s+kids|my\s+family|my\s+future|myself)\b/i,
    ],
  },
];

const SUSTAIN_TALK_RULES: ReadonlyArray<{
  readonly subtype: SustainTalkSubtype;
  readonly patterns: readonly RegExp[];
}> = [
  {
    subtype: 'inertia',
    patterns: [
      /\bi(?:'m| am)\s+not\s+ready\s+to\b/i,
      /\bi\s+don(?:'t| not)\s+(?:really\s+)?want\s+to\s+(?:change|give\s+up|stop|quit|start)\b/i,
      /\bit(?:'s| is)\s+just\s+(?:how|who)\s+i\s+am\b/i,
    ],
  },
  {
    subtype: 'doubt',
    patterns: [
      /\bi\s+(?:just\s+)?can(?:'t| not)\s+(?:seem\s+to|do\s+it|stick\s+(?:with|to)|keep\s+it\s+up|break\s+the\s+habit)\b/i,
      /\bit(?:'s| is)\s+(?:just\s+)?too\s+hard\b/i,
      /\bi\s+don(?:'t| not)\s+have\s+the\s+(?:time|energy|willpower|discipline)\b/i,
    ],
  },
  {
    subtype: 'discouragement',
    patterns: [
      /\bit\s+never\s+works\b/i,
      /\bi\s+always\s+(?:fail|quit|give\s+up|fall\s+back|slip\s+back)\b/i,
      /\bwhat(?:'s| is)\s+the\s+point\b/i,
    ],
  },
  {
    subtype: 'avoidance',
    patterns: [
      /\bmaybe\s+(?:later|next\s+month|next\s+year|some\s+other\s+time)\b/i,
      /\bi(?:'ll| will)\s+(?:worry|think)\s+about\s+it\s+later\b/i,
    ],
  },
];

const DISCORD_PATTERNS: readonly RegExp[] = [
  /\b(?:stop|quit)\s+(?:telling\s+me|pushing\s+me|lecturing\s+me|nagging\s+me)\b/i,
  /\bdon(?:'t| not)\s+(?:lecture|preach|tell\s+me\s+what\s+to\s+do|give\s+me\s+advice)\b/i,
  /\byou(?:'re| are)\s+not\s+listening\b/i,
  /\byou\s+don(?:'t| not)\s+(?:understand|get\s+it)\b/i,
  /\bi\s+didn(?:'t| not)\s+ask\s+for\s+(?:advice|a\s+lecture|coaching)\b/i,
];

const CUE_HINTS: Record<Exclude<MiStrategy, 'none'>, string> = {
  roll_with_resistance:
    'The caller is pushing back on advice. Drop any fixing or coaching agenda immediately, affirm that this is completely their choice, and reflect what they feel misunderstood about in one short line.',
  double_sided_reflection:
    'The caller holds both sides of a change. Offer one brief two-sided reflection that honors what makes staying put hard, and ends on the reason they want something different, then let them choose the direction.',
  affirm_taking_steps:
    'The caller named real action or commitment. Affirm the specific agency they just showed in plain words without overpraising, and ask what would help them protect that momentum.',
  evoke_change_talk:
    'The caller voiced their own motivation to change. Do not jump in with a checklist. Reflect their desire or reason briefly and ask one open question that lets them spell out why it matters to them.',
  reflect_sustain_talk:
    'The caller feels stuck or discouraged about changing. Resist arguing for change or giving tips. Validate the friction honestly, affirm their autonomy, and stay curious about what feels heaviest right now.',
};

function matchSubtypes<T extends string>(
  text: string,
  rules: ReadonlyArray<{ readonly subtype: T; readonly patterns: readonly RegExp[] }>
): T[] {
  const matched: T[] = [];
  for (const rule of rules) {
    if (rule.patterns.some((pattern) => pattern.test(text))) {
      matched.push(rule.subtype);
    }
  }
  return matched;
}

function unique<T>(items: readonly T[]): T[] {
  return [...new Set(items)];
}

/**
 * Assess caller motivational stance and return a concise, D4-clean voice coaching cue,
 * or `null` when neutral or suppressed by active crisis risk.
 */
export function buildMiCoachingCue(input: MiCoachingInput): MiCoachingCue | null {
  if (input.crisisActive) return null;

  const utterance = input.utterance.trim();
  if (utterance.length < 6) return null;

  const hasDiscord = DISCORD_PATTERNS.some((pattern) => pattern.test(utterance));
  const currentChange = matchSubtypes(utterance, CHANGE_TALK_RULES);
  const currentSustain = matchSubtypes(utterance, SUSTAIN_TALK_RULES);

  // Pull light recent context (last 2 prior caller turns) solely to spot cross-turn ambivalence
  // when the current turn itself already carries a motivational signal.
  const recentWindow = (input.recentCallerTurns ?? []).slice(-2).join(' ');
  const recentChange =
    currentSustain.length > 0 && recentWindow ? matchSubtypes(recentWindow, CHANGE_TALK_RULES) : [];
  const recentSustain =
    currentChange.length > 0 && recentWindow ? matchSubtypes(recentWindow, SUSTAIN_TALK_RULES) : [];

  const changeTalk = unique([...currentChange, ...recentChange]);
  const sustainTalk = unique([...currentSustain, ...recentSustain]);

  if (hasDiscord) {
    return {
      stance: 'discord',
      strategy: 'roll_with_resistance',
      changeTalk,
      sustainTalk,
      hasDiscord: true,
      hint: CUE_HINTS.roll_with_resistance,
    };
  }

  if (changeTalk.length > 0 && sustainTalk.length > 0) {
    return {
      stance: 'ambivalent',
      strategy: 'double_sided_reflection',
      changeTalk,
      sustainTalk,
      hasDiscord: false,
      hint: CUE_HINTS.double_sided_reflection,
    };
  }

  if (changeTalk.length > 0) {
    const mobilized =
      changeTalk.includes('taking_steps') ||
      changeTalk.includes('commitment') ||
      changeTalk.includes('activation');
    const strategy: Exclude<MiStrategy, 'none'> = mobilized
      ? 'affirm_taking_steps'
      : 'evoke_change_talk';
    return {
      stance: 'change_talk',
      strategy,
      changeTalk,
      sustainTalk: [],
      hasDiscord: false,
      hint: CUE_HINTS[strategy],
    };
  }

  if (sustainTalk.length > 0) {
    return {
      stance: 'sustain_talk',
      strategy: 'reflect_sustain_talk',
      changeTalk: [],
      sustainTalk,
      hasDiscord: false,
      hint: CUE_HINTS.reflect_sustain_talk,
    };
  }

  return null;
}
