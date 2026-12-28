/**
 * Contextual DJ interjection templates, persona fun moments, post-music
 * check-in fallbacks, and music conversation bridges/starters.
 *
 * @module audio/music-humanization-templates
 */

export interface TrackContext {
  name?: string;
  artist?: string;
  era?: string;
  genre?: string;
  fact?: string;
}

export type MusicInterjectionMoment =
  'track_start' | 'mid_song' | 'track_end' | 'user_liked' | 'user_skipped';

const CONTEXTUAL_INTERJECTION_TEMPLATES: Record<string, string[]> = {
  track_start_with_context: [
    'Oh {artist}! Did you know {fact}',
    'Fun fact about this one: {fact}',
    '{artist} is so good. {fact}',
    'Okay but {fact} How cool is that?',
    'I love this choice. {fact}',
  ],
  track_start_with_artist: [
    '{artist}! Always a great choice.',
    "Ah, {artist}. Can't go wrong here.",
    'Good call with {artist}.',
    '{artist} hits different.',
    'You know what I love about {artist}? Everything.',
  ],
  track_start_generic: [
    'This one? Absolute perfection.',
    "Ooh I love this one. No pressure but... it's a vibe.",
    'Good pick.',
    'Oh this is nice.',
  ],
  mid_song: [
    'Right? RIGHT?',
    'This part. Every time.',
    "I'm not saying this is perfect but... it's perfect.",
    "If you're not vibing right now, I don't know what to tell you.",
  ],
  track_end_with_artist: [
    'That was {artist} doing what {artist} does best.',
    '{artist} never disappoints.',
    'I could listen to {artist} all day.',
  ],
  track_end_generic: [
    'That was, <break time="200ms"/> that was good.',
    'Okay I might be biased but that was great.',
    'Did that hit? I feel like that hit.',
    'And THAT is how you do it.',
  ],
  user_liked: [
    "YES! I knew you'd like this one!",
    'Good taste. I approve.',
    'See? I know things.',
    "This is why we're friends.",
  ],
  user_skipped: [
    'Fair enough. Not every song is for everyone.',
    'Okay okay, moving on!',
    "I mean... I liked it. But that's okay!",
    "Noted. Won't play that one again.",
  ],
};

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function fillTemplate(template: string, context: TrackContext): string {
  let result = template;
  if (context.artist) result = result.replace(/\{artist\}/g, context.artist);
  if (context.name) result = result.replace(/\{trackName\}/g, context.name);
  if (context.era) result = result.replace(/\{era\}/g, context.era);
  if (context.fact) result = result.replace(/\{fact\}/g, context.fact);
  return result;
}

/** Get a contextual template interjection using available track/artist facts. */
export function getContextualInterjection(
  moment: MusicInterjectionMoment,
  context?: TrackContext
): string | null {
  if (moment === 'mid_song' || moment === 'user_liked' || moment === 'user_skipped') {
    return pick(CONTEXTUAL_INTERJECTION_TEMPLATES[moment]);
  }

  if (moment === 'track_start') {
    if (context?.fact) {
      return fillTemplate(
        pick(CONTEXTUAL_INTERJECTION_TEMPLATES.track_start_with_context),
        context
      );
    }
    if (context?.artist) {
      return fillTemplate(pick(CONTEXTUAL_INTERJECTION_TEMPLATES.track_start_with_artist), context);
    }
    return pick(CONTEXTUAL_INTERJECTION_TEMPLATES.track_start_generic);
  }

  if (moment === 'track_end') {
    if (context?.artist) {
      return fillTemplate(pick(CONTEXTUAL_INTERJECTION_TEMPLATES.track_end_with_artist), context);
    }
    return pick(CONTEXTUAL_INTERJECTION_TEMPLATES.track_end_generic);
  }

  return null;
}

/** Get a generic fallback interjection when no track context is provided. */
export function getGenericInterjection(moment: MusicInterjectionMoment): string | null {
  const key =
    moment === 'track_start'
      ? 'track_start_generic'
      : moment === 'track_end'
        ? 'track_end_generic'
        : moment;
  const templates = CONTEXTUAL_INTERJECTION_TEMPLATES[key];
  return templates && templates.length > 0 ? pick(templates) : null;
}

const PERSONA_FUN_MOMENTS: Record<string, string[]> = {
  ferni: [
    'Between us? This song is a 10/10.',
    "I don't say this about every song but... this one.",
    "Okay I might play this one a lot. Don't judge.",
  ],
  jack: [
    'Ha! Classic. Gets me every time.',
    'This one takes me back.',
    "Now THIS is what I'm talking about.",
  ],
  maya: [
    'Okay but the beat in this one though?',
    'This song just... gets it, you know?',
    'I could listen to this all day. And I have.',
  ],
  jordan: [
    'BOP ALERT! This is a BOP!',
    "I'm physically incapable of not vibing to this.",
    "This song makes me want to dance and I'm not sorry.",
  ],
  alex: [
    'This is objectively excellent music.',
    'A well-structured composition.',
    'I appreciate the craftsmanship here.',
  ],
  peter: [
    'Interesting sonic texture on this one.',
    'The production quality here is notable.',
    'This has good algorithmic appeal.',
  ],
};

/** Get a persona-specific fun DJ moment. */
export function getPersonaFunMoment(personaId: string | undefined | null): string | null {
  const normalizedId = (personaId || 'ferni').toLowerCase().replace(/[^a-z]/g, '');
  const matchingKey = Object.keys(PERSONA_FUN_MOMENTS).find((key) => normalizedId.includes(key));
  return pick(PERSONA_FUN_MOMENTS[matchingKey || 'ferni']);
}

const POST_MUSIC_CHECK_INS: string[] = [
  'How was that?',
  'Did that hit the spot?',
  'Good choice?',
  'Feel any different after that?',
  "What'd you think?",
  'That was nice, right?',
  'How are you feeling now?',
  'Did that help?',
];

const PERSONA_CHECK_INS: Record<string, string[]> = {
  ferni: ['How was that? Did it help?', 'Feel any different?', 'That was nice. How are you?'],
  jack: [
    'Good stuff. How you feeling?',
    'That hit different, right?',
    "Music does something, doesn't it? How you doing?",
  ],
  maya: ["So? What'd you think?", 'Good vibes? I thought so.', "How's that energy now?"],
  jordan: [
    'That was fun! How you feeling?',
    'Good pick, right? RIGHT?',
    'Did that put you in a good mood?',
  ],
  alex: [
    'How was that selection?',
    'Did that meet your expectations?',
    'Shall we continue or change direction?',
  ],
  peter: [
    'How did that resonate with you?',
    'Was that the right mood?',
    'Feedback noted. How are you feeling?',
  ],
};

/** Get a persona-specific or generic fallback post-music check-in phrase. */
export function getPostMusicFallbackCheckIn(personaId?: string): string {
  if (personaId) {
    const normalizedId = personaId.toLowerCase().replace(/[^a-z]/g, '');
    const matchingKey = Object.keys(PERSONA_CHECK_INS).find((key) => normalizedId.includes(key));
    if (matchingKey) return pick(PERSONA_CHECK_INS[matchingKey]);
  }
  return pick(POST_MUSIC_CHECK_INS);
}

const CONVERSATION_BRIDGES: Record<string, string[]> = {
  heavy_to_light: [
    'That was a lot. Want to just... listen to something for a minute? We can come back to it, or not.',
    "Let's take a breath. How about some music while we process that?",
    "Sometimes words aren't the thing. Want some music instead?",
  ],
  light_to_deep: [
    'You know, this song always makes me think about growth. What does it bring up for you?',
    "Music has a way of opening things up. What's really on your mind?",
    'While this plays... how are you really doing?',
  ],
  closure: [
    'That felt like a good place to pause. Want some music to close that chapter?',
    'We covered a lot. How about some music to let it settle?',
    "Good talk. Let's seal it with a song?",
  ],
  opening: [
    'Before we dive in... want some music to set the tone?',
    "Let's ease into this with some background music.",
    'How about some tunes while we figure out where to start?',
  ],
};

/** Get a conversation bridge phrase for transitioning with music. */
export function getConversationBridge(
  bridgeType: 'heavy_to_light' | 'light_to_deep' | 'closure' | 'opening'
): string {
  return pick(CONVERSATION_BRIDGES[bridgeType]);
}

const MUSIC_CONVERSATION_STARTERS: string[] = [
  "This song makes me curious... what's been on your mind lately?",
  "While this plays... anything you've been wanting to talk about?",
  'The mood feels right... how are you really doing?',
  "This music hits different when you've got something on your mind. Do you?",
  "Let's just sit with this for a moment... unless there's something you want to share?",
];

/** Get a music-triggered conversation starter. */
export function getMusicConversationStarter(): string {
  return pick(MUSIC_CONVERSATION_STARTERS);
}
