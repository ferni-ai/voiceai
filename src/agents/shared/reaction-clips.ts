/**
 * Which short clips each persona renders in its own voice (rendered and
 * served by conversational-audio-cache.ts).
 *
 * @module agents/shared/reaction-clips
 */

/**
 * Every clip the clip player can be asked for, in whoever's voice is on the
 * call: neutral and soft backchannels (backchannel-policy.ts), contextual
 * reactions (backchannel-context.ts), the laugh-along, and the turn-opening
 * "Hmm"/"Mm" (turn-opening-sound.ts). A missing clip plays nothing, so every
 * persona renders all of them (reaction-clip-coverage.test.ts holds this).
 */
// prettier-ignore
export const REACTION_CLIPS: readonly string[] = ['Mm', 'Hmm', 'Yeah', 'Mhm', 'Right', 'Mm-hmm',
  'Oh', '[laughter]', 'Oh no', 'Oof', 'Whoa', 'No way', 'Ha', 'Aw'];

/** Each persona's own sounds on top of REACTION_CLIPS. */
const EXTRAS: Readonly<Record<string, readonly string[]>> = {
  ferni: ['I hear you'],
  'maya-santos': ['Okay', 'I hear you'],
  'peter-john': ['Okay', 'Interesting', 'Oh!'],
  'alex-chen': ['Got it', 'Okay', 'I see'],
  'jordan-taylor': ['Oh!', 'Yes!', 'Uh-huh'],
  'nayan-patel': ['Yes', 'Indeed', 'I see', 'Ah'],
};

/** Every persona whose voice can be on a call: the team and the financial legends. */
export const CLIP_PERSONAS: readonly string[] = [
  ...Object.keys(EXTRAS),
  'joel-dickson',
  'john-bogle',
];

/** A persona's full clip list: the shared reactions plus its own extras. */
export function backchannelsFor(personaId: string): string[] {
  return [...new Set([...REACTION_CLIPS, ...(EXTRAS[personaId] ?? [])])];
}

/**
 * What worker boot renders: Ferni's full list (calls start on Ferni) and only
 * the teammates' extras, so boot makes fewer TTS calls than before, not more.
 * The boot prewarm races a 10 s budget (gce/warmup.ts) and serves no clip
 * until it finishes; ~100 more calls for personas most calls never reach would
 * only lengthen that window. A teammate's reactions (9-14 one-word clips, in
 * parallel) render when its voice is set up for a call, seconds before its
 * first pause (warmPersonaReactions).
 */
export function bootBackchannels(personaId: string): readonly string[] {
  return personaId === 'ferni' ? backchannelsFor('ferni') : (EXTRAS[personaId] ?? []);
}

/**
 * Presence-sound takes Seth kept (41 rated, 2026-10, Ferni's instant clone on
 * sonic-3.6-2026-08-27); he rejected every synthesized or voice-converted hum,
 * snore and whistle. Exact transcripts, tags and all (voiced-take-render.ts
 * passes on the ones each voice honors). The sung hum is not a real tune yet.
 */
// prettier-ignore
export const VOICED_TAKES = {
  'thinking-hum': ['Hmmm.', '<speed ratio="0.8"/><volume ratio="0.6"/>Hmmmm.', 'Mmm... hm.',
    '<volume ratio="0.7"/>Mmm-hmm-hmm.'],
  recognition: ['<emotion value="excited"/>Ohh!', '<emotion value="happy"/>Oh, mm!', 'Ohhh, yeah.',
    '<emotion value="excited"/>Ah!'],
  surprised: ['Huh! [laughter]', '<emotion value="excited"/>Ha! Huh.', '[laughter] Huh!'],
  'content-sigh': ['<emotion value="calm"/>Ahhh.', '<emotion value="calm"/><speed ratio="0.8"/>Mmm, ahh.',
    '<emotion value="content"/>Haahh.'],
  'morning-yawn': ['<emotion value="calm"/><speed ratio="0.7"/>Aaaahhh, mmm.',
    '<emotion value="calm"/><speed ratio="0.75"/>Ohhh, aaahh, okay.'],
  laugh: ['[laughter]', 'Ha, [laughter]', '<emotion value="happy"/>[laughter] oh man.'],
  aww: ['<emotion value="happy"/>Aww.', '<emotion value="happy"/><speed ratio="0.85"/>Awww, mm.'],
  mmhm: ['Mm-hm.', '<emotion value="happy"/>Mmhm!', '<volume ratio="0.7"/>Mm. Mm-hm.'],
  'sung-hum': ['<speed ratio="0.8"/>Hmm hmm hmmm, hm hm hmmm.'],
} satisfies Record<string, readonly string[]>;

export type VoicedCategory = keyof typeof VOICED_TAKES;

/**
 * BACKCHANNEL_TIMING's takes per backchannel token (backchannel-timing.ts), in
 * whichever persona voice is on the call: with five clips, 30% of prod's
 * backchannels (1.7 a minute, 60 calls) repeated one heard inside 60 s (sounds
 * audit 2026-10-22). Of 65 candidates rendered in 10 persona voices, kept where
 * three blind Gemini judges per voice scored the take >= 4 of 5 as a natural
 * listener's backchannel in every voice, at <= 700 ms median length:
 * voiceai-evidence/backchannel-takes-2026-10-23. `soft` ones also scored >= 4
 * for "still OK right after sad news" and play in soft and heavy moments too;
 * `bright` ones only when the bag may use bright takes. No "Right" take passed
 * (the plain one scores 3.7). No text matches another clip once tags are
 * stripped (the cache key), so none replays another clip's audio.
 */
// prettier-ignore
export const BACKCHANNEL_TAKES: Readonly<
  Record<'soft' | 'bright', Readonly<Record<string, readonly string[]>>>
> = {
  soft: {
    Mm: ['Mm.', 'Mmm.', 'Mm,'],
    Mhm: ['Mhm.', 'Mhmm.', 'M-hm.', '<volume ratio="0.7"/>Mhm...', '<emotion value="calm"/>Mhm-hm.'],
    'Mm-hmm': ['Mm-hmm.', 'Mmm-hmm.', 'Mm-hmmm.', 'Mhm-hmm.', '<speed ratio="1.15"/>Mm-hmm...'],
  },
  bright: {
    'Mm-hmm': ['Uh-huh.'],
    Yeah: ['Yeahh.', 'Yeah,', 'Yeh.', 'Yeah...'],
  },
};

/**
 * Real human-hummed 4-note Ferni motif spec (PERSONA_SIGNATURE_QUIRKS=on).
 * Strictly voice-rendered / human-hummed (zero synthetic oscillator or beep paths),
 * normalized to -20 dBFS, capped at max 1 play per 10 calls.
 */
export interface FerniMotifSpec {
  readonly id: 'ferni-motif-4note';
  readonly notes: readonly ['C4', 'D4', 'G4', 'E4'];
  readonly targetRmsDbfs: -20;
  readonly maxCallsInterval: 10;
  readonly renderSource: 'human_hummed_voice';
  readonly voicedTranscript: string;
}

export const FERNI_MOTIF_SPEC: FerniMotifSpec = {
  id: 'ferni-motif-4note',
  notes: ['C4', 'D4', 'G4', 'E4'],
  targetRmsDbfs: -20,
  maxCallsInterval: 10,
  renderSource: 'human_hummed_voice',
  voicedTranscript: '<speed ratio="0.82"/><volume ratio="0.65"/>Hmm, hm, hmmm, hmm.',
};

/**
 * Organic voice-rendered persona thinking textures for >1.2s tool waits
 * (PERSONA_SIGNATURE_QUIRKS=on). Zero synthetic tones or beeps.
 */
export interface PersonaThinkingTexture {
  readonly personaId: string;
  readonly renderSource: 'voice_rendered' | 'recorded_foley';
  readonly targetRmsDbfs: number;
  readonly maxCallsInterval: number;
  readonly takes: readonly string[];
}

export const PERSONA_THINKING_TEXTURES: Readonly<Record<string, PersonaThinkingTexture>> = {
  ferni: {
    personaId: 'ferni',
    renderSource: 'voice_rendered',
    targetRmsDbfs: -20,
    maxCallsInterval: 5,
    takes: ['Mmm, hm.', '<volume ratio="0.7"/>Hmm, hang on.'],
  },
  'peter-john': {
    personaId: 'peter-john',
    renderSource: 'voice_rendered',
    targetRmsDbfs: -21,
    maxCallsInterval: 5,
    takes: [
      '<volume ratio="0.72"/>Hmm, carry that over, wait.',
      '<volume ratio="0.72"/>Mm, let me check those two.',
    ],
  },
  'alex-chen': {
    personaId: 'alex-chen',
    renderSource: 'voice_rendered',
    targetRmsDbfs: -24,
    maxCallsInterval: 5,
    takes: ['<volume ratio="0.72"/>One sec.', '<volume ratio="0.7"/>Mm, looking.'],
  },
  'maya-santos': {
    personaId: 'maya-santos',
    renderSource: 'voice_rendered',
    targetRmsDbfs: -20,
    maxCallsInterval: 5,
    takes: ["Okay, let's see.", '<volume ratio="0.8"/>Ooh, one second.'],
  },
  'jordan-taylor': {
    personaId: 'jordan-taylor',
    renderSource: 'voice_rendered',
    targetRmsDbfs: -20,
    maxCallsInterval: 5,
    takes: ['<volume ratio="0.78"/>Ooh, hang on.', '<volume ratio="0.75"/>Mm, picturing this.'],
  },
  'nayan-patel': {
    personaId: 'nayan-patel',
    renderSource: 'voice_rendered',
    targetRmsDbfs: -22,
    maxCallsInterval: 5,
    takes: [
      '<emotion value="calm"/><volume ratio="0.68"/>Mm.',
      '<emotion value="calm"/><volume ratio="0.68"/>Mmm.',
    ],
  },
  'joel-dickson': {
    personaId: 'joel-dickson',
    renderSource: 'voice_rendered',
    targetRmsDbfs: -21,
    maxCallsInterval: 5,
    takes: [
      '<volume ratio="0.75"/>Huh, hold on a second.',
      '<volume ratio="0.75"/>Let\'s see how that adds up.',
    ],
  },
  'john-bogle': {
    personaId: 'john-bogle',
    renderSource: 'voice_rendered',
    targetRmsDbfs: -22,
    maxCallsInterval: 5,
    takes: [
      '<emotion value="calm"/><volume ratio="0.7"/>Now let\'s see.',
      '<emotion value="calm"/><volume ratio="0.7"/>Mm, steady on.',
    ],
  },
  seth: {
    personaId: 'seth',
    renderSource: 'voice_rendered',
    targetRmsDbfs: -21,
    maxCallsInterval: 5,
    takes: [
      '<volume ratio="0.75"/>Give me one second here.',
      '<volume ratio="0.75"/>Hmm, pulling that up.',
    ],
  },
};

/**
 * MOMENT_SOUNDS candidate takes (moment-sounds.ts), rendered per voice only
 * while that flag is on (voicedTakeTexts). Not yet rated: Seth hears them on
 * dev and keeps or drops each, as he did for VOICED_TAKES. `win`: a short
 * cheer or victory hum for news they're proud of; `story`: leaning in when a
 * story turns ("ooooh", a mock gasp, a playful "dun dun dunnn"); `birthday`:
 * a sung line of the (public-domain) song when it's theirs today. Emotion
 * values from Cartesia's sonic-3 list (triumphant, elated, amazed, surprised,
 * curious).
 */
// prettier-ignore
export const MOMENT_TAKES = {
  win: ['<emotion value="triumphant"/>Ayyy!', '<emotion value="excited"/>Woo!',
    '<emotion value="elated"/>Ohhh, yes!', '<emotion value="happy"/><speed ratio="1.1"/>Hm-hm-hmmm!'],
  story: ['<emotion value="curious"/><speed ratio="0.8"/>Ooooh.', '<emotion value="surprised"/>Oh!',
    '<emotion value="amazed"/>No way.', '<emotion value="curious"/><speed ratio="0.85"/>Dun, dun, dunnn.'],
  birthday: ['<emotion value="happy"/><speed ratio="0.85"/>Happy birthday to youuu!',
    '<emotion value="excited"/>Ohh, happy birthday!'],
} as const satisfies Record<string, readonly string[]>;
