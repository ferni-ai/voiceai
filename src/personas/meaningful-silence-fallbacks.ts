/**
 * Context-aware smart fallback fragment assembly for Meaningful Silence.
 * Extracted from meaningful-silence.ts as pure stateless helpers (zero
 * cross-context imports and zero module-level session maps).
 *
 * @module personas/meaningful-silence-fallbacks
 */

interface FallbackSilenceContext {
  readonly turnCount: number;
  readonly topicsDiscussed: string[];
  readonly lastUserMessage?: string;
  readonly recentEmotionalTone?: 'heavy' | 'light' | 'neutral';
  readonly userName?: string;
  readonly wasDiscussingTopic?: string;
  readonly memorableMoments?: string[];
  readonly currentHour?: number;
  readonly sessionId?: string;
}

interface FallbackPresenceDeps {
  readonly generateDynamicPresence: (ctx: {
    lastUserMessage?: string;
    mentionedDetails?: string[];
    emotionalTone: 'heavy' | 'neutral';
    turnCount: number;
    isLateNight: boolean;
    topic?: string;
    sessionId: string;
  }) => string;
  readonly isCliche: (text: string) => boolean;
  readonly trackUsage: (sessionId: string, phrase: string) => void;
  readonly wasRecentlyUsed: (sessionId: string, phrase: string) => boolean;
}

const SMART_FALLBACK_FRAGMENTS = {
  openers: [
    '<break time="400ms"/>Hmm.',
    '<break time="500ms"/>You know,',
    '<emotion value="thoughtful"/><break time="400ms"/>',
    '<break time="300ms"/>',
    '<emotion value="affectionate"/><break time="400ms"/>',
  ],
  contextReferences: {
    withTopic: [
      'that thing about {topic},',
      'what you said about {topic},',
      'I keep thinking about {topic}.',
      "there's something about {topic} that sticks with me.",
    ],
    withName: ["{name}, I'm here.", 'still with you, {name}.', '{name}, take your time.'],
    withTime: {
      lateNight: ['late night thoughts hit different.', "it's quiet out there."],
      earlyMorning: ['morning brain is good for this.', 'early hours, huh?'],
      evening: ['end of day processing.', 'winding down but thinking hard.'],
    },
    generic: [
      'something in that.',
      'the pause is part of it.',
      'not going anywhere.',
      'hmm.',
      'yeah.',
      "I'm here.",
    ],
  },
  closers: {
    inviting: [
      '<break time="300ms"/>Whenever you\'re ready.',
      '<break time="200ms"/>No rush.',
      '<break time="300ms"/>I\'m curious.',
    ],
    presence: ['', '<break time="200ms"/>Just here.', '<break time="300ms"/>'],
  },
};

function pickRandom<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]!;
}

function interpolateTemplate(template: string, context: FallbackSilenceContext): string {
  const topic =
    context.wasDiscussingTopic ||
    (context.topicsDiscussed && context.topicsDiscussed[context.topicsDiscussed.length - 1]) ||
    'what you shared';
  let result = template.replace(/\{topic\}/g, topic);
  if (context.userName) {
    result = result.replace(/\{name\}/g, context.userName);
  } else {
    result = result.replace(/\{name\}[^.]*\./g, '');
  }
  return result.trim();
}

function getTimeBasedReference(hour: number): string | null {
  const refs = SMART_FALLBACK_FRAGMENTS.contextReferences.withTime;
  if (hour >= 22 || hour < 6) return pickRandom(refs.lateNight);
  if (hour >= 5 && hour < 9) return pickRandom(refs.earlyMorning);
  if (hour >= 18 && hour < 22) return pickRandom(refs.evening);
  return null;
}

function generateFallbackOnce(
  context: FallbackSilenceContext,
  invitesReply: boolean,
  deps: FallbackPresenceDeps
): string {
  const sessionId = context.sessionId || 'default';
  const fragments = SMART_FALLBACK_FRAGMENTS;

  if (Math.random() < 0.4) {
    const dynamicPresence = deps.generateDynamicPresence({
      lastUserMessage: context.lastUserMessage,
      mentionedDetails: context.memorableMoments,
      emotionalTone: context.recentEmotionalTone === 'heavy' ? 'heavy' : 'neutral',
      turnCount: context.turnCount,
      isLateNight: (context.currentHour ?? 0) >= 22 || (context.currentHour ?? 0) < 5,
      topic: context.wasDiscussingTopic,
      sessionId,
    });
    deps.trackUsage(sessionId, dynamicPresence);
    return dynamicPresence;
  }

  const opener = pickRandom(fragments.openers);
  const hasContext =
    context.wasDiscussingTopic || (context.topicsDiscussed && context.topicsDiscussed.length > 0);
  const hasName = !!context.userName;
  const hour = context.currentHour ?? new Date().getHours();

  let contextRef: string;
  if (hasContext && Math.random() < 0.7) {
    contextRef = interpolateTemplate(pickRandom(fragments.contextReferences.withTopic), context);
  } else if (hasName && Math.random() < 0.5) {
    contextRef = interpolateTemplate(pickRandom(fragments.contextReferences.withName), context);
  } else {
    const timeRef = getTimeBasedReference(hour);
    contextRef =
      timeRef && Math.random() < 0.4 ? timeRef : pickRandom(fragments.contextReferences.generic);
  }

  const closer = pickRandom(invitesReply ? fragments.closers.inviting : fragments.closers.presence);
  let assembled = `${opener}${contextRef}${closer}`.trim();

  if (deps.isCliche(assembled)) {
    assembled = deps.generateDynamicPresence({
      lastUserMessage: context.lastUserMessage,
      emotionalTone: context.recentEmotionalTone === 'heavy' ? 'heavy' : 'neutral',
      turnCount: context.turnCount,
      isLateNight: (context.currentHour ?? 0) >= 22 || (context.currentHour ?? 0) < 5,
      sessionId,
    });
  }

  deps.trackUsage(sessionId, assembled);
  return assembled;
}

/** Generate a context-aware silence fallback with up to 3 recency-avoidance retries. */
export function buildSmartFallbackWithRecency(
  context: FallbackSilenceContext,
  invitesReply: boolean,
  deps: FallbackPresenceDeps
): string {
  const sessionId = context.sessionId || 'default';
  for (let attempt = 0; attempt < 3; attempt++) {
    const phrase = generateFallbackOnce(context, invitesReply, deps);
    if (!deps.wasRecentlyUsed(sessionId, phrase)) return phrase;
  }
  return generateFallbackOnce(context, invitesReply, deps);
}
