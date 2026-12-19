/**
 * Time-aware music vibes, discovery questions, and vibing engagement analysis.
 *
 * @module audio/music-humanization-offers
 */

export type TimeOfDay =
  'early_morning' | 'morning' | 'afternoon' | 'evening' | 'night' | 'late_night';

const TIME_VIBES: Record<
  TimeOfDay,
  {
    searchQueries: string[];
    mood: string;
    offers: string[];
  }
> = {
  early_morning: {
    searchQueries: ['gentle morning music', 'peaceful wake up', 'soft acoustic morning'],
    mood: 'gentle awakening',
    offers: [
      "It's early... want some gentle music to ease into the day?",
      'How about some soft music while the world wakes up?',
      'Early morning calls for peaceful sounds. Shall I?',
    ],
  },
  morning: {
    searchQueries: ['upbeat morning playlist', 'feel good morning', 'energizing start'],
    mood: 'fresh and ready',
    offers: [
      'Want some music to kickstart the day?',
      "Morning energy! Let's get some tunes going?",
      'How about some feel-good music this morning?',
    ],
  },
  afternoon: {
    searchQueries: ['afternoon vibes', 'productive focus', 'midday energy'],
    mood: 'productive and flowing',
    offers: [
      'Afternoon vibes... want some background music?',
      'Need some tunes to power through the afternoon?',
      'How about some music to keep the momentum going?',
    ],
  },
  evening: {
    searchQueries: ['evening wind down', 'sunset vibes', 'relaxing evening'],
    mood: 'winding down',
    offers: [
      "Evening's here... want some music to wind down?",
      'How about some chill music for the evening?',
      'Sunset vibes? I could put something on.',
    ],
  },
  night: {
    searchQueries: ['night time chill', 'late night vibes', 'mellow night'],
    mood: 'reflective',
    offers: [
      'Night owl hours... want some mellow music?',
      'How about some night time vibes?',
      "It's getting late... some chill music?",
    ],
  },
  late_night: {
    searchQueries: ['late night thoughts', 'ambient night', '3am vibes', 'insomnia playlist'],
    mood: 'intimate and thoughtful',
    offers: [
      '3am thoughts call for 3am music. Want some?',
      "Can't sleep? Let me put on something soothing.",
      'Late night... sometimes music helps. Want me to play something?',
      'These quiet hours... want some company in the form of music?',
    ],
  },
};

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

/** Build a time-aware music suggestion for the given time of day. */
export function buildTimeAwareMusicSuggestion(timeOfDay: TimeOfDay): {
  searchQuery: string;
  offer: string;
  mood: string;
} {
  const vibe = TIME_VIBES[timeOfDay];
  return {
    searchQuery: pick(vibe.searchQueries),
    offer: pick(vibe.offers),
    mood: vibe.mood,
  };
}

const MUSIC_DISCOVERY_QUESTIONS: Array<{ question: string; context: string; followUp?: string }> = [
  {
    question: 'What kind of music do you usually listen to?',
    context: 'general',
    followUp: "Nice! I'll keep that in mind.",
  },
  {
    question: 'Do you have a song that always puts you in a good mood?',
    context: 'positive_emotion',
    followUp: "I love that. Music has such power, doesn't it?",
  },
  {
    question: 'Is there a song that takes you back to a specific memory?',
    context: 'nostalgic_moment',
    followUp: "Music and memory are so connected. That's beautiful.",
  },
  {
    question: "What's the last concert or live music you experienced?",
    context: 'general',
    followUp: "There's something special about live music.",
  },
  {
    question: 'Do you have a go-to artist when you need to decompress?',
    context: 'stressed',
    followUp: "Good to know. I'll remember that.",
  },
  {
    question: 'What music did you grow up listening to?',
    context: 'deep_conversation',
    followUp: 'Those early musical memories really shape us.',
  },
  {
    question: "Is there a song that you've had on repeat lately?",
    context: 'general',
    followUp: 'I love when a song just gets you like that.',
  },
  {
    question: 'Do you discover music through playlists, recommendations, or...?',
    context: 'general',
    followUp: 'Interesting! Everyone finds their music differently.',
  },
  {
    question: "What's a guilty pleasure song you secretly love?",
    context: 'playful_moment',
    followUp: 'Ha! No judgment here. Those songs exist for a reason.',
  },
  {
    question: 'Is there an artist you wish more people knew about?',
    context: 'general',
    followUp: "I'll check them out. Thanks for the rec!",
  },
];

/** Get a music discovery question matching the conversation context. */
export function getMusicDiscoveryQuestion(
  context:
    | 'general'
    | 'positive_emotion'
    | 'stressed'
    | 'nostalgic_moment'
    | 'deep_conversation'
    | 'playful_moment'
): { question: string; followUp: string } | null {
  const matching = MUSIC_DISCOVERY_QUESTIONS.filter(
    (q) => q.context === context || q.context === 'general'
  );
  if (matching.length === 0) return null;
  const selected = pick(matching);
  return { question: selected.question, followUp: selected.followUp || "That's cool!" };
}

const VIBING_POSITIVE_UTTERANCES = ['mmm', 'mm', 'mhm', 'yeah', 'nice', 'ooh', 'ah'];
const VIBING_SILENCE_THRESHOLD_MS = 10000;

/** Analyze whether the user is quietly vibing to the music. */
export function analyzeVibingBehavior(params: {
  silenceDurationMs: number;
  recentUtterance?: string;
  wasShortResponse: boolean;
}): { isVibing: boolean; confidence: number; reason: string } {
  const { silenceDurationMs, recentUtterance, wasShortResponse } = params;

  if (silenceDurationMs > VIBING_SILENCE_THRESHOLD_MS) {
    return {
      isVibing: true,
      confidence: Math.min(silenceDurationMs / 30000, 0.9),
      reason: 'enjoying_quietly',
    };
  }

  if (recentUtterance) {
    const normalized = recentUtterance.toLowerCase().trim();
    if (VIBING_POSITIVE_UTTERANCES.some((u) => normalized.includes(u))) {
      return { isVibing: true, confidence: 0.7, reason: 'positive_sound' };
    }
  }

  if (wasShortResponse && recentUtterance && recentUtterance.split(' ').length <= 3) {
    return { isVibing: true, confidence: 0.5, reason: 'brief_acknowledgment' };
  }

  return { isVibing: false, confidence: 0.3, reason: 'engaged_in_conversation' };
}

/** Decide whether to duck, stop, or continue music when conversation resumes. */
export function shouldInterruptMusic(params: {
  isVibing: boolean;
  userStartedTalking: boolean;
  userAskedQuestion: boolean;
  urgentTopic: boolean;
}): { shouldInterrupt: boolean; action: 'duck' | 'stop' | 'none' } {
  const { isVibing, userStartedTalking, userAskedQuestion, urgentTopic } = params;
  if (urgentTopic) return { shouldInterrupt: true, action: 'stop' };
  if (userAskedQuestion) return { shouldInterrupt: true, action: 'duck' };
  if (userStartedTalking && !isVibing) return { shouldInterrupt: true, action: 'duck' };
  return { shouldInterrupt: false, action: 'none' };
}
