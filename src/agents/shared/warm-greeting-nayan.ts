/**
 * Dynamic contemplative greeting builder for Nayan Patel.
 *
 * ZERO DEPENDENCIES — loaded during the prewarm hot path.
 *
 * @module agents/shared/warm-greeting-nayan
 */

import {
  ARRIVAL_BREATHS,
  getTimePeriod,
  maybeFoldName,
  pick,
  selectMiddleBucket,
  type GreetingContext,
  type GreetingOpener,
  type MiddleBucket,
  type TimePeriod,
} from './warm-greeting-building-blocks.js';

const NAYAN_OPENERS: Record<TimePeriod, GreetingOpener[]> = {
  earlyMorning: [
    {
      text: '...hey.',
      emotion: 'affectionate',
      energy: 'calm',
      speed: 0.82,
      volume: 0.88,
      halfStarted: true,
    },
    {
      text: 'Ah. Hello.',
      emotion: null,
      energy: 'calm',
      speed: 0.82,
      volume: 0.88,
      halfStarted: true,
    },
    { text: 'Morning.', emotion: 'affectionate', energy: 'calm', speed: 0.8, volume: 0.85 },
  ],
  morning: [
    { text: 'Hey.', emotion: 'affectionate', energy: 'calm', speed: 0.85 },
    { text: 'Good morning.', emotion: 'affectionate', energy: 'calm', speed: 0.82 },
    {
      text: '...hey there.',
      emotion: 'affectionate',
      energy: 'calm',
      speed: 0.82,
      halfStarted: true,
    },
  ],
  afternoon: [
    { text: 'Hey.', emotion: 'affectionate', energy: 'calm', speed: 0.85 },
    { text: 'Hello, friend.', emotion: 'affectionate', energy: 'calm', speed: 0.82 },
    { text: 'Ah. Hey.', emotion: 'affectionate', energy: 'calm', speed: 0.82, halfStarted: true },
  ],
  evening: [
    { text: 'Hey.', emotion: 'affectionate', energy: 'calm', speed: 0.82 },
    {
      text: '...good evening.',
      emotion: 'affectionate',
      energy: 'calm',
      speed: 0.8,
      halfStarted: true,
    },
    { text: 'Mm. Hey.', emotion: 'affectionate', energy: 'calm', speed: 0.8, halfStarted: true },
  ],
  lateNight: [
    {
      text: '...hey.',
      emotion: 'affectionate',
      energy: 'calm',
      speed: 0.78,
      volume: 0.82,
      halfStarted: true,
    },
    { text: 'The quiet hours.', emotion: null, energy: 'calm', speed: 0.75, volume: 0.8 },
    {
      text: "...you're here.",
      emotion: 'affectionate',
      energy: 'calm',
      speed: 0.75,
      volume: 0.82,
      halfStarted: true,
    },
  ],
};

const NAYAN_MIDDLES: Record<MiddleBucket, string[]> = {
  neutral: ["I'm listening.", 'What brings you?', "What's on your mind?", ''],
  hadHardTime: ['Sit with me.', "I'm here.", ''],
  lateNight: ["Can't rest?", 'Something weighing on you?', ''],
  returningAfterLongTime: ['Time passes.', 'Welcome back.', "It's good to see you."],
};

/** Build a contemplative, spacious SSML greeting for Nayan Patel. */
export function buildDynamicNayanGreeting(ctx?: GreetingContext): string {
  const context = ctx || {};
  const timePeriod = getTimePeriod(context.hour ?? new Date().getHours());
  const opener = pick(NAYAN_OPENERS[timePeriod]);
  const middle = pick(NAYAN_MIDDLES[selectMiddleBucket(ctx, timePeriod)]);

  const isLateNight = timePeriod === 'lateNight';
  const isPostHeavy = (context.lastEmotionIntensity ?? 0) > 0.7;

  let greeting = '';
  if (Math.random() < 0.6) {
    const breathPool = isLateNight ? ARRIVAL_BREATHS.lateNight : ARRIVAL_BREATHS.postHeavy;
    greeting += pick(breathPool);
  } else {
    greeting += '<break time="100ms"/>';
  }

  const speed = opener.speed ?? 0.82;
  const volume = opener.volume ?? (isLateNight ? 0.85 : 0.92);
  const emotion = opener.emotion || 'affectionate';
  const nameChance = (context.relationshipStage || 'friend') === 'trusted_advisor' ? 0.3 : 0;

  if (volume !== 1.0) greeting += `<volume ratio="${volume}"/>`;
  greeting += `<speed ratio="${speed}"/>`;
  greeting += `<emotion value="${emotion}"/>${maybeFoldName(opener.text, context.userName, nameChance)}`;

  const breathingPause = opener.halfStarted ? 220 : 180;
  greeting += `<break time="${breathingPause}ms"/>`;
  greeting += '<speed ratio="0.9"/>';
  if (volume !== 1.0) greeting += '<volume ratio="0.95"/>';

  if (middle) greeting += middle;

  const landingMs = isLateNight
    ? 700 + Math.floor(Math.random() * 200)
    : isPostHeavy
      ? 650 + Math.floor(Math.random() * 200)
      : 550 + Math.floor(Math.random() * 200);
  return `${greeting}<break time="${landingMs}ms"/>`;
}
