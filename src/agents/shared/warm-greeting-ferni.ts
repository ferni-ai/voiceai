/**
 * Dynamic context-aware greeting builder for Ferni.
 *
 * ZERO DEPENDENCIES — loaded during the prewarm hot path.
 *
 * @module agents/shared/warm-greeting-ferni
 */

import {
  ARRIVAL_BREATHS,
  LANDING_SOUNDS,
  MICRO_HESITATIONS,
  getTimePeriod,
  maybeFoldName,
  pick,
  type GreetingContext,
  type GreetingOpener,
  type TimePeriod,
} from './warm-greeting-building-blocks.js';

interface FerniMiddle {
  text: string;
  pause: number;
  speed?: number;
  volume?: number;
  emotion?: string;
  hasHesitation?: boolean;
}

interface RelationshipFlavor {
  text: string;
  chance: number;
  speed?: number;
  emotion?: string;
}

const TIME_BASED_OPENERS: Record<TimePeriod, GreetingOpener[]> = {
  earlyMorning: [
    { text: '...hey.', emotion: null, energy: 'calm', speed: 0.88, volume: 0.9, halfStarted: true },
    { text: 'Hmm? Oh, hey.', emotion: null, energy: 'calm', speed: 0.9, halfStarted: true },
    { text: 'Oh— hey.', emotion: null, energy: 'calm', speed: 0.9, halfStarted: true },
    { text: 'Morning.', emotion: 'affectionate', energy: 'calm', speed: 0.88, volume: 0.9 },
    { text: 'Hey.', emotion: 'affectionate', energy: 'calm', speed: 0.9, volume: 0.9 },
    {
      text: '...morning.',
      emotion: null,
      energy: 'calm',
      speed: 0.85,
      volume: 0.85,
      halfStarted: true,
    },
  ],
  morning: [
    { text: 'Hey.', emotion: 'affectionate', energy: 'warm', speed: 0.92 },
    { text: 'Oh. Hey.', emotion: null, energy: 'warm', speed: 0.92, halfStarted: true },
    {
      text: '...hey there.',
      emotion: 'affectionate',
      energy: 'warm',
      speed: 0.9,
      halfStarted: true,
    },
    { text: 'Hey.', emotion: 'curious', energy: 'warm', speed: 0.95 },
    { text: 'Oh— hey.', emotion: null, energy: 'warm', speed: 0.9, halfStarted: true },
    { text: 'Ah. Hey.', emotion: 'affectionate', energy: 'warm', speed: 0.92, halfStarted: true },
  ],
  afternoon: [
    { text: 'Hey.', emotion: 'affectionate', energy: 'warm', speed: 0.92 },
    { text: 'Oh, hey.', emotion: null, energy: 'warm', speed: 0.92, halfStarted: true },
    { text: 'Hey.', emotion: 'curious', energy: 'warm', speed: 0.95 },
    { text: '...hey.', emotion: 'affectionate', energy: 'warm', speed: 0.9, halfStarted: true },
    { text: 'Oh— hey there.', emotion: null, energy: 'warm', speed: 0.92, halfStarted: true },
    { text: 'Ah. Hey.', emotion: 'affectionate', energy: 'warm', speed: 0.92, halfStarted: true },
  ],
  evening: [
    { text: 'Hey.', emotion: 'affectionate', energy: 'calm', speed: 0.9 },
    { text: '...hey.', emotion: 'affectionate', energy: 'calm', speed: 0.88, halfStarted: true },
    { text: 'Oh. Hey.', emotion: null, energy: 'calm', speed: 0.9, halfStarted: true },
    { text: 'Hey.', emotion: 'curious', energy: 'calm', speed: 0.9 },
    { text: 'Mm. Hey.', emotion: 'affectionate', energy: 'calm', speed: 0.88, halfStarted: true },
    {
      text: '...hey there.',
      emotion: 'affectionate',
      energy: 'calm',
      speed: 0.88,
      volume: 0.95,
      halfStarted: true,
    },
  ],
  lateNight: [
    {
      text: '...hey.',
      emotion: 'affectionate',
      energy: 'calm',
      speed: 0.85,
      volume: 0.85,
      halfStarted: true,
    },
    { text: 'Hey.', emotion: 'affectionate', energy: 'calm', speed: 0.85, volume: 0.88 },
    {
      text: 'Oh. Hey.',
      emotion: 'affectionate',
      energy: 'calm',
      speed: 0.85,
      volume: 0.85,
      halfStarted: true,
    },
    {
      text: '...still up?',
      emotion: 'affectionate',
      energy: 'calm',
      speed: 0.82,
      volume: 0.85,
      halfStarted: true,
    },
    {
      text: 'Mm. Hey.',
      emotion: 'affectionate',
      energy: 'calm',
      speed: 0.82,
      volume: 0.85,
      halfStarted: true,
    },
    {
      text: '...hey.',
      emotion: 'sympathetic',
      energy: 'calm',
      speed: 0.82,
      volume: 0.82,
      halfStarted: true,
    },
  ],
};

const EMOTION_MIDDLES: Record<
  'neutral' | 'hadHardTime' | 'lateNight' | 'returningAfterLongTime',
  FerniMiddle[]
> = {
  neutral: [
    { text: "What's going on?", pause: 200, speed: 1.0 },
    { text: "What's up?", pause: 180, speed: 1.0 },
    { text: 'Talk to me.', pause: 220, speed: 0.95 },
    { text: "What's happening?", pause: 200, speed: 1.0 },
    { text: "What's on your mind?", pause: 220, speed: 0.95 },
    { text: "So... what's going on?", pause: 200, speed: 0.95, hasHesitation: true },
    { text: '', pause: 0, speed: 1.0 },
  ],
  hadHardTime: [
    { text: 'How are you?', pause: 280, speed: 0.9, emotion: 'sympathetic' },
    { text: "How's it going?", pause: 250, speed: 0.9 },
    { text: 'How are you doing?', pause: 280, speed: 0.88, emotion: 'sympathetic' },
    { text: '', pause: 0, speed: 1.0 },
    { text: '', pause: 0, speed: 1.0 },
  ],
  lateNight: [
    { text: "What's on your mind?", pause: 280, speed: 0.88, volume: 0.9 },
    { text: '', pause: 0, speed: 1.0 },
    { text: "What's keeping you up?", pause: 300, speed: 0.85, volume: 0.88 },
    { text: "Can't sleep?", pause: 280, speed: 0.85, volume: 0.88 },
    { text: '', pause: 0, speed: 1.0 },
  ],
  returningAfterLongTime: [
    { text: "It's been a minute.", pause: 250, speed: 0.92 },
    { text: 'Good to see you.', pause: 220, speed: 0.92, emotion: 'affectionate' },
    { text: "It's been a while.", pause: 250, speed: 0.92 },
    { text: '', pause: 0, speed: 1.0 },
  ],
};

const RELATIONSHIP_FLAVORS: Record<string, RelationshipFlavor[]> = {
  stranger: [],
  acquaintance: [{ text: 'Perfect timing.', chance: 0.08, speed: 0.95 }],
  friend: [
    { text: 'Come in, come in.', chance: 0.12, speed: 0.92 },
    { text: 'I was just thinking about something.', chance: 0.08, speed: 0.9 },
    { text: 'Perfect timing.', chance: 0.1, speed: 0.95 },
    { text: '[laughter] Sorry— I was in my head.', chance: 0.06, speed: 0.95 },
    { text: "I was hoping I'd hear from you.", chance: 0.08, speed: 0.9 },
  ],
  trusted_advisor: [
    { text: "I was hoping you'd call.", chance: 0.12, speed: 0.9 },
    { text: 'I was just thinking about you.', chance: 0.1, speed: 0.88 },
    { text: 'Perfect timing.', chance: 0.12, speed: 0.92 },
    { text: '[laughter] Sorry— I was lost in thought.', chance: 0.06, speed: 0.95 },
    { text: 'There you are.', chance: 0.1, speed: 0.88, emotion: 'affectionate' },
    { text: "It's good to hear your voice.", chance: 0.08, speed: 0.88, emotion: 'affectionate' },
  ],
};

function selectFerniMiddle(ctx: GreetingContext, timePeriod: TimePeriod): FerniMiddle {
  if (timePeriod === 'lateNight') return pick(EMOTION_MIDDLES.lateNight);
  if (ctx.lastEmotionIntensity && ctx.lastEmotionIntensity > 0.7) {
    return pick(EMOTION_MIDDLES.hadHardTime);
  }
  if (ctx.daysSinceLastChat && ctx.daysSinceLastChat > 7) {
    return pick(EMOTION_MIDDLES.returningAfterLongTime);
  }
  return pick(EMOTION_MIDDLES.neutral);
}

/** Build a context-aware SSML greeting for Ferni. */
export function buildDynamicFerniGreeting(ctx?: GreetingContext): string {
  const context = ctx || {};
  const hour = context.hour ?? new Date().getHours();
  const timePeriod = getTimePeriod(hour);
  const relationshipStage = context.relationshipStage || 'friend';
  const isLateNight = timePeriod === 'lateNight';
  const isPostHeavy = (context.lastEmotionIntensity ?? 0) > 0.7;

  const opener = pick(TIME_BASED_OPENERS[timePeriod]);
  const middle = selectFerniMiddle(context, timePeriod);
  const flavors = RELATIONSHIP_FLAVORS[relationshipStage] || [];
  const flavor = flavors.find((f) => Math.random() < f.chance);

  if (Math.random() < 0.3 && !isPostHeavy) {
    let simple = '<break time="50ms"/>';
    if (opener.emotion) simple += `<emotion value="${opener.emotion}"/>`;
    simple += opener.text;
    if (middle.text) simple += `<break time="150ms"/>${middle.text}`;
    return `${simple}<break time="400ms"/>`;
  }

  let greeting = '';
  const breathChance = isLateNight ? 0.5 : isPostHeavy ? 0.6 : 0.3;
  if (Math.random() < breathChance) {
    const breathPool = isLateNight
      ? ARRIVAL_BREATHS.lateNight
      : isPostHeavy
        ? ARRIVAL_BREATHS.postHeavy
        : Math.random() < 0.5
          ? ARRIVAL_BREATHS.withBreath
          : ARRIVAL_BREATHS.gentle;
    greeting += pick(breathPool);
  } else {
    const settleMs = opener.energy === 'calm' ? 80 : opener.energy === 'warm' ? 50 : 30;
    greeting += `<break time="${settleMs}ms"/>`;
  }

  const openerSpeed = opener.speed ?? 0.92;
  const openerVolume = opener.volume ?? (isLateNight ? 0.88 : isPostHeavy ? 0.92 : 1.0);
  const openerEmotion = opener.emotion || 'affectionate';
  const nameChance =
    relationshipStage === 'trusted_advisor'
      ? 0.45
      : relationshipStage === 'friend'
        ? 0.35
        : relationshipStage === 'acquaintance'
          ? 0.25
          : 0;

  if (openerVolume !== 1.0) greeting += `<volume ratio="${openerVolume}"/>`;
  if (openerSpeed !== 1.0) greeting += `<speed ratio="${openerSpeed}"/>`;
  greeting += `<emotion value="${openerEmotion}"/>${maybeFoldName(opener.text, context.userName, nameChance)}`;

  const breathingPause = opener.halfStarted
    ? 150 + Math.floor(Math.random() * 80)
    : opener.energy === 'calm'
      ? 180 + Math.floor(Math.random() * 60)
      : 120 + Math.floor(Math.random() * 50);
  greeting += `<break time="${breathingPause}ms"/>`;

  if (openerSpeed !== 1.0) greeting += '<speed ratio="1.0"/>';
  if (openerVolume !== 1.0) greeting += '<volume ratio="1.0"/>';

  if (flavor) {
    const flavorSpeed = flavor.speed ?? 0.95;
    if (flavorSpeed !== 1.0) greeting += `<speed ratio="${flavorSpeed}"/>`;
    if (flavor.emotion) greeting += `<emotion value="${flavor.emotion}"/>`;
    greeting += `${flavor.text}<break time="150ms"/>`;
    if (flavorSpeed !== 1.0) greeting += '<speed ratio="1.0"/>';
  }

  if (middle.text && Math.random() < 0.2 && !middle.hasHesitation) {
    greeting += pick(MICRO_HESITATIONS.beforeQuestion);
  }

  if (middle.text) {
    const middleSpeed = middle.speed ?? 1.0;
    if (middleSpeed !== 1.0) greeting += `<speed ratio="${middleSpeed}"/>`;
    if (middle.emotion) greeting += `<emotion value="${middle.emotion}"/>`;
    if (middle.volume && middle.volume !== 1.0) greeting += `<volume ratio="${middle.volume}"/>`;
    greeting += middle.text;
  }

  const landingPool = isLateNight
    ? LANDING_SOUNDS.lateNight
    : Math.random() < 0.2
      ? LANDING_SOUNDS.withSound
      : LANDING_SOUNDS.silence;
  return greeting + pick(landingPool);
}
