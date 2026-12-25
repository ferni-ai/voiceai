/**
 * Emotional-mirroring music offers and spontaneous music moment triggers.
 *
 * @module audio/music-humanization-emotional-offers
 */

export interface SpontaneousTrigger {
  type: 'heavy_conversation' | 'long_session' | 'energy_shift' | 'awkward_silence' | 'celebration';
  offer: string;
  searchQuery?: string;
}

const EMOTIONAL_MIRROR_OFFERS: Record<string, string[]> = {
  sad: [
    'I hear that in your voice. Want me to put on something that matches that feeling? Sometimes it helps to just... sit in it for a moment.',
    'That sounds heavy. Want some music that gets it? No pressure to feel different.',
    'Sometimes the best thing is music that understands. Want me to find something?',
  ],
  grief: [
    "I'm here with you. Want me to put on something gentle? We can just... be together with it.",
    "There's music for these moments. Want me to play something?",
    'No words needed. Want some music instead?',
  ],
  anxious: [
    'Your mind sounds busy. Want something to help ground you?',
    'Let me put on something calming. Just breathe.',
    'How about some music to help settle those thoughts?',
  ],
  stressed: [
    "That's a lot. Want a musical break? Just a few minutes to breathe.",
    'Your plate is full. How about some decompression music?',
    'Sometimes we need to step back. Want some stress-relief sounds?',
  ],
  happy: [
    'I love this energy! This moment needs a soundtrack!',
    'Your joy is contagious! Want some music to match?',
    'This calls for a celebration song!',
  ],
  excited: [
    "Yes! Let's match this energy with some music!",
    'This excitement needs a beat! Want some hype music?',
    'I can feel the energy! Let me find something!',
  ],
  proud: [
    'You should be proud! This moment deserves a victory song.',
    "That's huge! Want some music to celebrate?",
    'Achievement unlocked! Let me put on something triumphant.',
  ],
  nostalgic: [
    "That's a beautiful memory. Want me to find music from that era?",
    'Nostalgia hits different. Want some music to match?',
    "Those memories deserve a soundtrack. Any era you're thinking of?",
  ],
  peaceful: [
    "This is nice, isn't it? Want some ambient music to hold this moment?",
    "Let's keep this peaceful feeling going with some gentle music.",
    'How about some music to match this calm?',
  ],
  frustrated: [
    "That's frustrating. Want some music to channel that energy?",
    'Sometimes you need music that matches the fire. Want something with edge?',
    "Let it out through music? I've got some options.",
  ],
  lonely: [
    "You're not alone right now. Want me to put on some music? I'm here.",
    'Music can be good company. Want some?',
    "Let's fill this space with some sound. What mood?",
  ],
};

const EMOTION_SYNONYMS: Record<string, string> = {
  depressed: 'sad',
  melancholy: 'sad',
  down: 'sad',
  worried: 'anxious',
  nervous: 'anxious',
  overwhelmed: 'stressed',
  burned_out: 'stressed',
  joyful: 'happy',
  elated: 'happy',
  thrilled: 'excited',
  pumped: 'excited',
  angry: 'frustrated',
  annoyed: 'frustrated',
  calm: 'peaceful',
  content: 'peaceful',
  isolated: 'lonely',
  alone: 'lonely',
  wistful: 'nostalgic',
  reminiscing: 'nostalgic',
  accomplished: 'proud',
  successful: 'proud',
};

const HEAVY_TOPICS = ['loss', 'grief', 'death', 'divorce', 'trauma', 'anxiety', 'depression'];

/** Get an emotional mirroring music offer matching the user's current feeling. */
export function getEmotionalMirrorOffer(emotion: string): string | null {
  const normalized = emotion.toLowerCase();
  const key = EMOTIONAL_MIRROR_OFFERS[normalized] ? normalized : EMOTION_SYNONYMS[normalized];
  const offers = key ? EMOTIONAL_MIRROR_OFFERS[key] : undefined;
  return offers ? offers[Math.floor(Math.random() * offers.length)] : null;
}

/** Check whether it's an appropriate time for a spontaneous music offer. */
export function checkSpontaneousMusicMoment(params: {
  conversationDurationMs: number;
  timeSinceLastMusicMs: number;
  recentTopics: string[];
  emotionalIntensity: number;
  isAwkwardSilence: boolean;
  recentAchievement: boolean;
}): SpontaneousTrigger | null {
  const {
    conversationDurationMs,
    timeSinceLastMusicMs,
    recentTopics,
    emotionalIntensity,
    isAwkwardSilence,
    recentAchievement,
  } = params;

  if (timeSinceLastMusicMs < 5 * 60 * 1000) return null;

  if (recentAchievement) {
    return {
      type: 'celebration',
      offer: 'This calls for a celebration! Want some music?',
      searchQuery: 'celebration victory music',
    };
  }

  const hasHeavyTopic = recentTopics.some((t) =>
    HEAVY_TOPICS.some((h) => t.toLowerCase().includes(h))
  );
  if (hasHeavyTopic && conversationDurationMs > 10 * 60 * 1000 && emotionalIntensity > 0.6) {
    return {
      type: 'heavy_conversation',
      offer: "We've been going deep. Want to take a music break? Just a moment to breathe.",
      searchQuery: 'calming peaceful music',
    };
  }

  if (conversationDurationMs > 20 * 60 * 1000 && timeSinceLastMusicMs > 15 * 60 * 1000) {
    return {
      type: 'long_session',
      offer: "You know what? We've been talking for a while. Want some background music?",
    };
  }

  if (isAwkwardSilence) {
    return { type: 'awkward_silence', offer: 'How about some music while we hang out?' };
  }

  return null;
}
