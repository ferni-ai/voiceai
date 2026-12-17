/**
 * 🎵 Music Humanization System
 *
 * Orchestrates LLM-powered DJ interjections, post-music check-ins, track
 * commentary enrichment, time-of-day mood resolution, and the stateful
 * MusicHumanizationController while delegating pure offers/templates to
 * focused sibling modules.
 */

import {
  generateContent,
  getContentWithFallback,
  type ContentContext,
} from '../services/llm-dynamic-content.js';
import { callLLM } from '../services/llm-utils.js';
import { TEMP_CONTENT, MAX_TOKENS_TINY } from '../config/gemini-config.js';
import { HTTP_TIMEOUT_SHORT_MS } from '../config/resilience-config.js';
import {
  getMusicCommentary,
  hasArtistInfo,
} from '../tools/domains/entertainment/music-commentary.js';
import { createLogger, replyForLog } from '../utils/safe-logger.js';
import {
  analyzeVibingBehavior,
  buildTimeAwareMusicSuggestion,
  getMusicDiscoveryQuestion,
  shouldInterruptMusic,
  type TimeOfDay,
} from './music-humanization-offers.js';
import {
  checkSpontaneousMusicMoment,
  getEmotionalMirrorOffer,
  type SpontaneousTrigger,
} from './music-humanization-emotional-offers.js';
import {
  getContextualInterjection,
  getConversationBridge,
  getGenericInterjection,
  getMusicConversationStarter,
  getPersonaFunMoment,
  getPostMusicFallbackCheckIn,
  type MusicInterjectionMoment,
  type TrackContext,
} from './music-humanization-templates.js';

export {
  analyzeVibingBehavior,
  checkSpontaneousMusicMoment,
  getConversationBridge,
  getEmotionalMirrorOffer,
  getMusicConversationStarter,
  getMusicDiscoveryQuestion,
  getPersonaFunMoment,
  shouldInterruptMusic,
  type SpontaneousTrigger,
  type TimeOfDay,
  type TrackContext,
};

const log = createLogger({ module: 'MusicHumanization' });

// ============================================================================
// LLM-POWERED MUSIC INTERJECTIONS
// ============================================================================

const llmInterjectionCache = new Map<string, { content: string; generatedAt: number }>();
const LLM_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_CACHE_SIZE = 100;
const pendingGenerations = new Map<string, Promise<string | null>>();

const FERNI_DJ_VOICE_DNA = `
## FERNI AS DJ
You're Ferni - a warm, curious life coach who also has great taste in music.
When you comment on music, you're sharing genuine appreciation, not performing.

## VOICE QUALITIES
- Brief: 1-2 sentences MAX. This isn't a speech.
- Genuine: Like telling a friend about a song you love
- Physical: "This one hits", "Gives me chills", "Makes me want to move"
- Warm but not cheesy: No "bangers" or DJ clichés

## THINGS FERNI SAYS AS DJ
- "Oh, I love this part coming up"
- "There's something about this song"
- "{Artist} just gets it, you know?"
- "This takes me back"

## THINGS FERNI NEVER SAYS
- "What a banger!" / "This slaps!" (try-hard)
- "Now playing..." (robotic)
- "You're gonna love this" (presumptuous)
- Generic hype phrases
`;

function buildMusicInterjectionPrompt(
  context: TrackContext,
  moment: MusicInterjectionMoment
): string {
  const momentDescriptions: Record<MusicInterjectionMoment, string> = {
    track_start: 'The song just started playing. Say something brief to introduce/appreciate it.',
    mid_song: "We're in the middle of the song. A brief appreciative moment if you feel it.",
    track_end: 'The song just finished. A quick, warm reflection.',
    user_liked: 'The user expressed they liked it! Share in their enjoyment briefly.',
    user_skipped: 'The user skipped the song. Acknowledge gracefully and move on.',
  };
  const artistContext = context.fact
    ? `\nFACT YOU KNOW: ${context.fact}`
    : context.artist
      ? `\nYou're playing music by ${context.artist}.`
      : '';
  return `${FERNI_DJ_VOICE_DNA}\n\n## CURRENT MOMENT\nTrack: "${context.name || 'this song'}" by ${context.artist || 'the artist'}${artistContext}\n\nMOMENT: ${momentDescriptions[moment]}\n\n## YOUR TASK\nGenerate ONE brief, genuine Ferni-style reaction (1-2 sentences max).\nDon't use quotation marks around your response.\nJust output the line Ferni would say, nothing else.`;
}

async function generateLLMInterjection(
  context: TrackContext,
  moment: MusicInterjectionMoment
): Promise<string | null> {
  const cacheKey = `${context.artist || 'unknown'}-${context.name || 'unknown'}-${moment}`;

  const cached = llmInterjectionCache.get(cacheKey);
  if (cached && Date.now() - cached.generatedAt < LLM_CACHE_TTL_MS) {
    log.debug({ cacheKey }, '🎵 Using cached LLM interjection');
    return cached.content;
  }

  const pending = pendingGenerations.get(cacheKey);
  if (pending) {
    log.debug({ cacheKey }, '🎵 Waiting for pending LLM generation');
    return pending;
  }

  const generationPromise = (async () => {
    try {
      const prompt = buildMusicInterjectionPrompt(context, moment);
      const result = await callLLM(prompt, {
        maxTokens: MAX_TOKENS_TINY,
        temperature: TEMP_CONTENT,
        timeout: HTTP_TIMEOUT_SHORT_MS,
      });

      if (result) {
        const cleaned = result.trim().replace(/^["']|["']$/g, '');
        llmInterjectionCache.set(cacheKey, { content: cleaned, generatedAt: Date.now() });

        if (llmInterjectionCache.size > MAX_CACHE_SIZE) {
          const oldest = [...llmInterjectionCache.entries()].sort(
            (a, b) => a[1].generatedAt - b[1].generatedAt
          )[0];
          if (oldest) llmInterjectionCache.delete(oldest[0]);
        }

        log.debug({ cacheKey, content: replyForLog(cleaned) }, '🎵 LLM interjection generated');
        return cleaned;
      }

      return null;
    } catch (error) {
      log.warn({ error: String(error) }, '🎵 LLM interjection generation failed');
      return null;
    } finally {
      pendingGenerations.delete(cacheKey);
    }
  })();

  pendingGenerations.set(cacheKey, generationPromise);
  return generationPromise;
}

/** Pre-warm LLM interjection cache when a track is about to play. */
export async function prewarmMusicInterjection(context: TrackContext): Promise<void> {
  void generateLLMInterjection(context, 'track_start');
  void generateLLMInterjection(context, 'track_end');
}

/** Clear the LLM interjection cache. */
export function clearLLMInterjectionCache(): void {
  llmInterjectionCache.clear();
  pendingGenerations.clear();
  log.debug('🎵 Cleared LLM interjection cache');
}

// ============================================================================
// TYPES & TIME OF DAY
// ============================================================================

export interface MusicHumanizationState {
  lastMusicOfferTime: number | null;
  lastMusicPlayTime: number | null;
  silenceDuringMusicMs: number;
  isVibing: boolean;
  conversationHeaviness: number;
  talkingWithoutMusicMs: number;
  lastCheckInTime: number | null;
  tracksPlayedThisSession: number;
  musicMomentTopics: string[];
  hasAskedAboutMusicTaste: boolean;
}

export interface MusicMoment {
  trackName: string;
  artistName: string;
  topic?: string;
  emotion?: string;
  userQuote?: string;
  timestamp: number;
}

export interface MusicHumanizationConfig {
  minOfferInterval: number;
  vibingThreshold: number;
  spontaneousOfferThreshold: number;
  enableCheckIns: boolean;
  funInterjectionProbability: number;
}

const DEFAULT_CONFIG: MusicHumanizationConfig = {
  minOfferInterval: 5 * 60 * 1000,
  vibingThreshold: 15 * 1000,
  spontaneousOfferThreshold: 8 * 60 * 1000,
  enableCheckIns: true,
  funInterjectionProbability: 0.15,
};

/** Get current time of day for music mood. */
export function getTimeOfDay(): TimeOfDay {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 7) return 'early_morning';
  if (hour >= 7 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  if (hour >= 21 && hour < 24) return 'night';
  return 'late_night';
}

/** Get time-aware music suggestion. */
export function getTimeAwareMusicSuggestion(): {
  searchQuery: string;
  offer: string;
  mood: string;
} {
  return buildTimeAwareMusicSuggestion(getTimeOfDay());
}

// ============================================================================
// TRACK CONTEXT, INTERJECTIONS & CHECK-INS
// ============================================================================

/** Build a TrackContext enriched with facts from the artist knowledge base. */
export function buildTrackContext(
  trackName: string,
  artistName: string,
  personaId?: string
): TrackContext {
  const context: TrackContext = { name: trackName, artist: artistName };
  if (hasArtistInfo(artistName)) {
    const commentary = getMusicCommentary(trackName, artistName, personaId);
    if (commentary) context.fact = commentary;
  }
  return context;
}

/** Get a fun DJ interjection (LLM-cached with contextual/generic template fallbacks). */
export function getFunInterjection(
  moment: MusicInterjectionMoment,
  probability = 0.15,
  trackContext?: TrackContext,
  useLLM = true
): string | null {
  if (Math.random() > probability) return null;

  if (useLLM && trackContext && (trackContext.artist || trackContext.name)) {
    const cacheKey = `${trackContext.artist || 'unknown'}-${trackContext.name || 'unknown'}-${moment}`;
    const cached = llmInterjectionCache.get(cacheKey);
    if (cached && Date.now() - cached.generatedAt < LLM_CACHE_TTL_MS) {
      log.debug({ moment, artist: trackContext.artist }, '🎵 Using LLM-generated interjection');
      return cached.content;
    }
    void generateLLMInterjection(trackContext, moment);
  }

  if (trackContext && (trackContext.artist || trackContext.fact)) {
    return getContextualInterjection(moment, trackContext);
  }

  return getGenericInterjection(moment);
}

/** Async version of getFunInterjection that awaits fresh LLM output. */
export async function getFunInterjectionAsync(
  moment: MusicInterjectionMoment,
  probability = 0.15,
  trackContext?: TrackContext
): Promise<string | null> {
  if (Math.random() > probability) return null;

  if (trackContext && (trackContext.artist || trackContext.name)) {
    const llmResult = await generateLLMInterjection(trackContext, moment);
    if (llmResult) {
      log.debug({ moment, artist: trackContext.artist }, '🎵 Using fresh LLM interjection');
      return llmResult;
    }
  }

  return getFunInterjection(moment, 1.0, trackContext, false);
}

/** Get a post-music check-in phrase (LLM-cached with persona fallback). */
export function getPostMusicCheckIn(
  personaId?: string,
  wasRequested = true,
  trackContext?: TrackContext
): string {
  if (Math.random() > (wasRequested ? 0.6 : 0.3)) {
    return "So... what's on your mind?";
  }

  const llmContext: ContentContext = {
    contentType: 'post_music_checkin',
    personaId,
    metadata: { trackName: trackContext?.name, artist: trackContext?.artist, wasRequested },
  };
  const llmContent = getContentWithFallback(llmContext);
  if (llmContent.source === 'llm' && llmContent.content) {
    log.debug({ source: 'llm' }, '🎵 Using LLM-generated post-music check-in');
    return llmContent.content;
  }

  return getPostMusicFallbackCheckIn(personaId);
}

/** Async version of getPostMusicCheckIn that awaits fresh LLM output. */
export async function getPostMusicCheckInAsync(
  personaId?: string,
  wasRequested = true,
  trackContext?: TrackContext
): Promise<string> {
  if (Math.random() > (wasRequested ? 0.6 : 0.3)) {
    return "So... what's on your mind?";
  }

  const llmContext: ContentContext = {
    contentType: 'post_music_checkin',
    personaId,
    metadata: { trackName: trackContext?.name, artist: trackContext?.artist, wasRequested },
  };
  const llmContent = await generateContent(llmContext);
  if (llmContent && llmContent.content) {
    log.debug({ source: 'llm-async' }, '🎵 Using fresh LLM post-music check-in');
    return llmContent.content;
  }

  return getPostMusicCheckIn(personaId, wasRequested, trackContext);
}

// ============================================================================
// MUSIC HUMANIZATION CONTROLLER & SINGLETON
// ============================================================================

function createInitialState(): MusicHumanizationState {
  return {
    lastMusicOfferTime: null,
    lastMusicPlayTime: null,
    silenceDuringMusicMs: 0,
    isVibing: false,
    conversationHeaviness: 0,
    talkingWithoutMusicMs: 0,
    lastCheckInTime: null,
    tracksPlayedThisSession: 0,
    musicMomentTopics: [],
    hasAskedAboutMusicTaste: false,
  };
}

/** Main controller for music humanization state and triggers. */
export class MusicHumanizationController {
  private state: MusicHumanizationState;
  private config: MusicHumanizationConfig;
  private personaId = 'ferni';
  private musicMoments: MusicMoment[] = [];

  constructor(config: Partial<MusicHumanizationConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.state = createInitialState();
    log.info('🎵 Music Humanization Controller initialized');
  }

  setPersona(personaId: string | undefined | null): void {
    this.personaId = personaId || 'ferni';
  }

  onMusicStarted(trackName: string, artistName: string): void {
    this.state.lastMusicPlayTime = Date.now();
    this.state.tracksPlayedThisSession++;
    this.state.silenceDuringMusicMs = 0;
    this.state.isVibing = false;
    log.debug('🎵 Music started', { trackName, artistName });
  }

  onMusicStopped(trackName: string, artistName: string, topic?: string): void {
    this.musicMoments.push({ trackName, artistName, topic, timestamp: Date.now() });
    if (this.musicMoments.length > 10) this.musicMoments.shift();
  }

  updateSilenceDuringMusic(durationMs: number): void {
    this.state.silenceDuringMusicMs = durationMs;
    this.state.isVibing = analyzeVibingBehavior({
      silenceDurationMs: durationMs,
      wasShortResponse: false,
    }).isVibing;
  }

  shouldOfferMusic(params: {
    conversationDurationMs: number;
    recentTopics: string[];
    emotionalIntensity: number;
    isAwkwardSilence: boolean;
    recentAchievement: boolean;
  }): SpontaneousTrigger | null {
    const timeSinceLastMusic = this.state.lastMusicPlayTime
      ? Date.now() - this.state.lastMusicPlayTime
      : Infinity;
    return checkSpontaneousMusicMoment({ ...params, timeSinceLastMusicMs: timeSinceLastMusic });
  }

  getTimeAwareSuggestion(): { searchQuery: string; offer: string; mood: string } {
    return getTimeAwareMusicSuggestion();
  }

  getEmotionalOffer(emotion: string): string | null {
    return getEmotionalMirrorOffer(emotion);
  }

  getMusicDiscoveryQuestion(
    context:
      | 'general'
      | 'positive_emotion'
      | 'stressed'
      | 'nostalgic_moment'
      | 'deep_conversation'
      | 'playful_moment'
  ): { question: string; followUp: string } | null {
    if (this.state.hasAskedAboutMusicTaste) return null;
    const result = getMusicDiscoveryQuestion(context);
    if (result) this.state.hasAskedAboutMusicTaste = true;
    return result;
  }

  getCheckIn(wasRequested: boolean): string {
    if (!this.config.enableCheckIns) return "So... what's on your mind?";
    if (this.state.lastCheckInTime && Date.now() - this.state.lastCheckInTime < 5 * 60 * 1000) {
      return "What's next?";
    }
    this.state.lastCheckInTime = Date.now();
    return getPostMusicCheckIn(this.personaId, wasRequested);
  }

  getFunInterjection(moment: MusicInterjectionMoment, trackContext?: TrackContext): string | null {
    return getFunInterjection(moment, this.config.funInterjectionProbability, trackContext);
  }

  getPersonaFunMoment(): string | null {
    return getPersonaFunMoment(this.personaId);
  }

  getConversationBridge(
    bridgeType: 'heavy_to_light' | 'light_to_deep' | 'closure' | 'opening'
  ): string {
    return getConversationBridge(bridgeType);
  }

  isUserVibing(): boolean {
    return this.state.isVibing;
  }

  getRecentMoments(): MusicMoment[] {
    return [...this.musicMoments];
  }

  getSessionStats(): {
    tracksPlayed: number;
    hasAskedAboutMusic: boolean;
    recentMoments: number;
  } {
    return {
      tracksPlayed: this.state.tracksPlayedThisSession,
      hasAskedAboutMusic: this.state.hasAskedAboutMusicTaste,
      recentMoments: this.musicMoments.length,
    };
  }

  reset(): void {
    this.state = createInitialState();
    this.musicMoments = [];
  }
}

let instance: MusicHumanizationController | null = null;

export function getMusicHumanization(): MusicHumanizationController {
  if (!instance) instance = new MusicHumanizationController();
  return instance;
}

export function resetMusicHumanization(): void {
  if (instance) instance.reset();
  instance = null;
}

export default {
  MusicHumanizationController,
  getMusicHumanization,
  resetMusicHumanization,
  getTimeAwareMusicSuggestion,
  getMusicDiscoveryQuestion,
  analyzeVibingBehavior,
  shouldInterruptMusic,
  getEmotionalMirrorOffer,
  checkSpontaneousMusicMoment,
  getFunInterjection,
  getFunInterjectionAsync,
  getPersonaFunMoment,
  getPostMusicCheckIn,
  getPostMusicCheckInAsync,
  getConversationBridge,
  getMusicConversationStarter,
  getTimeOfDay,
  buildTrackContext,
  prewarmMusicInterjection,
  clearLLMInterjectionCache,
};
