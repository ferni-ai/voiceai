/**
 * Shared humanization building blocks for warm greeting generation.
 *
 * ZERO DEPENDENCIES — loaded during the prewarm hot path.
 *
 * @module agents/shared/warm-greeting-building-blocks
 */

export type TimePeriod = 'earlyMorning' | 'morning' | 'afternoon' | 'evening' | 'lateNight';
export type MiddleBucket = 'neutral' | 'hadHardTime' | 'lateNight' | 'returningAfterLongTime';

export interface GreetingContext {
  /** Hour of day (0-23) */
  hour?: number;
  /** User's last emotional state */
  lastEmotion?: string;
  /** Last emotion intensity (0-1) */
  lastEmotionIntensity?: number;
  /** Days since last conversation */
  daysSinceLastChat?: number;
  /** Whether this is a returning user */
  isReturningUser?: boolean;
  /** User's name if known */
  userName?: string;
  /** Relationship stage */
  relationshipStage?: 'stranger' | 'acquaintance' | 'friend' | 'trusted_advisor';
}

export interface GreetingOpener {
  text: string;
  emotion: string | null;
  energy: string;
  speed?: number;
  volume?: number;
  halfStarted?: boolean;
}

export interface HumanizedGreetingOptions {
  defaultEmotion: string;
  nameChance: number;
  breathChance: number;
  landingDuration: { min: number; max: number };
}

/** Subtle breath sounds signaling arrival (~30% usage). */
export const ARRIVAL_BREATHS = {
  gentle: ['<break time="40ms"/>', '<break time="60ms"/>'],
  withBreath: [
    '<break time="30ms"/>[soft breath]<break time="80ms"/>',
    '<break time="40ms"/>[quiet inhale]<break time="60ms"/>',
    '<break time="50ms"/>[breath]<break time="70ms"/>',
  ],
  lateNight: [
    '<break time="60ms"/>[soft breath]<break time="100ms"/>',
    '<break time="80ms"/>[quiet breath]<break time="80ms"/>',
  ],
  postHeavy: [
    '<break time="70ms"/>[gentle breath]<break time="100ms"/>',
    '<break time="80ms"/>[soft exhale]<break time="80ms"/>',
  ],
};

/** Micro-hesitations that make speech feel human (~20% usage). */
export const MICRO_HESITATIONS = {
  beforeQuestion: [
    '<break time="50ms"/>So...<break time="80ms"/>',
    '<break time="60ms"/>Um.<break time="60ms"/>',
    '<break time="50ms"/>',
    '',
    '',
    '',
  ],
};

/** Landing sounds after the question — patient presence. */
export const LANDING_SOUNDS = {
  silence: ['<break time="400ms"/>', '<break time="450ms"/>', '<break time="500ms"/>'],
  withSound: [
    '<break time="350ms"/>[soft breath]<break time="250ms"/>',
    '<break time="400ms"/>',
    '<break time="380ms"/>[soft breath]<break time="150ms"/>',
  ],
  lateNight: [
    '<break time="550ms"/>',
    '<break time="600ms"/>',
    '<break time="500ms"/>[soft breath]<break time="200ms"/>',
  ],
};

/** Pick a random element from a non-empty array. */
export function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** Map hour of day (0-23) to time period bucket. */
export function getTimePeriod(hour: number): TimePeriod {
  if (hour >= 5 && hour < 8) return 'earlyMorning';
  if (hour >= 8 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 18) return 'afternoon';
  if (hour >= 18 && hour < 22) return 'evening';
  return 'lateNight';
}

/** Select emotional/temporal middle bucket from greeting context. */
export function selectMiddleBucket(
  ctx: GreetingContext | undefined,
  timePeriod: TimePeriod
): MiddleBucket {
  if (ctx?.lastEmotionIntensity && ctx.lastEmotionIntensity > 0.7) return 'hadHardTime';
  if (timePeriod === 'lateNight') return 'lateNight';
  if (ctx?.daysSinceLastChat && ctx.daysSinceLastChat > 7) return 'returningAfterLongTime';
  return 'neutral';
}

/** Fold a normalized first name into the opener phrase when triggered, with no extra breaks/tags. */
export function maybeFoldName(
  openerText: string,
  rawName: string | undefined,
  chance: number
): string {
  const first = rawName && Math.random() < chance ? (rawName.trim().split(/\s+/)[0] ?? '') : '';
  if (!first) return openerText;
  const name =
    first !== first.toLowerCase() && first !== first.toUpperCase()
      ? first
      : first
          .toLowerCase()
          .replace(/(^|['’-])(\p{L})/gu, (_, p: string, c: string) => p + c.toUpperCase());
  if (/\b(?:hey|hi|hiya|hello)[.!]$/i.test(openerText)) {
    return openerText.replace(/([.!])$/, ` ${name}$1`);
  }
  if (/,\s*friend([.!?])$/i.test(openerText)) {
    return openerText.replace(/,\s*friend([.!?])$/i, `, ${name}$1`);
  }
  return /[.!?]$/.test(openerText)
    ? openerText.replace(/([.!?])$/, `, ${name}$1`)
    : `${openerText}, ${name}`;
}

/** Build a humanized SSML greeting using shared speed-arc, breath, and landing patterns. */
export function buildHumanizedGreeting(
  opener: GreetingOpener,
  middle: string,
  ctx: GreetingContext,
  options: HumanizedGreetingOptions
): string {
  const hour = ctx.hour ?? new Date().getHours();
  const isLateNight = hour >= 22 || hour < 5;
  const isPostHeavy = (ctx.lastEmotionIntensity ?? 0) > 0.7;

  if (Math.random() < 0.3 && !isPostHeavy) {
    let simple = '<break time="40ms"/>';
    if (opener.emotion) simple += `<emotion value="${opener.emotion}"/>`;
    simple += opener.text;
    if (middle) simple += `<break time="120ms"/>${middle}`;
    simple += `<break time="${options.landingDuration.min}ms"/>`;
    return simple;
  }

  let greeting = '';
  const actualBreathChance = isLateNight
    ? options.breathChance * 1.5
    : isPostHeavy
      ? options.breathChance * 1.8
      : options.breathChance;
  if (Math.random() < actualBreathChance) {
    const breathPool = isLateNight
      ? ARRIVAL_BREATHS.lateNight
      : isPostHeavy
        ? ARRIVAL_BREATHS.postHeavy
        : ARRIVAL_BREATHS.gentle;
    greeting += pick(breathPool);
  } else {
    greeting += '<break time="40ms"/>';
  }

  const speed = opener.speed ?? 0.92;
  const volume = opener.volume ?? (isLateNight ? 0.9 : 1.0);
  const emotion = opener.emotion || options.defaultEmotion;
  const relationshipStage = ctx.relationshipStage || 'friend';
  const adjustedNameChance =
    relationshipStage === 'trusted_advisor' ? options.nameChance * 1.5 : options.nameChance;

  if (volume !== 1.0) greeting += `<volume ratio="${volume}"/>`;
  if (speed !== 1.0) greeting += `<speed ratio="${speed}"/>`;
  greeting += `<emotion value="${emotion}"/>${maybeFoldName(opener.text, ctx.userName, adjustedNameChance)}`;

  const breathingPause = opener.halfStarted ? 140 : 100;
  greeting += `<break time="${breathingPause}ms"/>`;

  if (speed !== 1.0) greeting += '<speed ratio="1.0"/>';
  if (volume !== 1.0) greeting += '<volume ratio="1.0"/>';

  if (middle) {
    if (Math.random() < 0.15) {
      greeting += pick(MICRO_HESITATIONS.beforeQuestion);
    }
    greeting += middle;
  }

  const landingMs =
    options.landingDuration.min +
    Math.floor(Math.random() * (options.landingDuration.max - options.landingDuration.min));
  greeting += `<break time="${landingMs}ms"/>`;

  return greeting;
}
