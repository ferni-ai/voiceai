/**
 * Meaningful Silence System
 *
 * When the user pauses, don't just say "Still there?"
 * Make those quiet moments feel like genuine human connection.
 *
 * The silence becomes an opportunity to:
 * - Reference something meaningful they shared
 * - Offer a relevant memory or story snippet
 * - Ask a thoughtful follow-up question
 * - Share a tiny, human micro-story
 * - Offer to play some music while they think
 * - Use gentle humor (for appropriate personas)
 * - Acknowledge the time of day
 * - Simply sit with them in comfortable quiet
 *
 * This transforms awkward silence into relationship building.
 */

import {
  playAmbientMusic as playAmbient,
  stopAmbientMusic as stopAmbient,
} from '../audio/ambient-music.js';
import { getMusicPlayer } from '../audio/index.js';
import { getMusicConversationStarter, getSpontaneousMusicOffer } from '../services/dj-service.js';
import type { PersonaConfig, StoryConfig } from './types.js';
import { getCanonicalPersonaId } from './voice-registry.js';
// Dynamic question generation - Better than Human approach
import {
  generateQuestion,
  type GeneratedQuestion,
  type QuestionContext,
} from '../intelligence/coaching/dynamic-questions.js';
// Coaching-level questions - memory-grounded, pattern-surfacing, anticipatory
import { getCoachingQuestion } from '../intelligence/coaching-questions.js';
import { getLogger } from '../utils/safe-logger.js';
// Dynamic persona content loading
import { loadSilenceResponses, type SilenceResponses } from '../services/persona-content-loader.js';
// Trait-based dynamic responses (usage-tracked, avoids repetition)
import { getDynamicSilenceResponseByPersonaId } from './dynamic-responses.js';
import { GENTLE_HUMOR, GENTLE_OBSERVATIONS, MICRO_STORIES } from './meaningful-silence-lines.js';
import {
  COMFORTABLE_PRESENCE,
  MEMORY_CALLBACK_TEMPLATES,
  MUSIC_OFFERINGS,
  STORY_OFFERING_TEMPLATES,
  THINKING_OUT_LOUD,
  THOUGHTFUL_QUESTIONS,
  TIME_AWARE_RESPONSES,
  TOPIC_SPECIFIC_RESPONSES,
} from './meaningful-silence-phrases.js';
import { buildSmartFallbackWithRecency } from './meaningful-silence-fallbacks.js';
export { extractMemorableMoments, mergeMemorableMoments } from './meaningful-silence-moments.js';
// Dynamic presence expressions (replaces static "sitting with" phrases)
import {
  generatePresenceExpression,
  isSittingWithCliche,
  type PresenceContext,
} from '../conversation/superhuman/dynamic-presence.js';

const log = getLogger();

// ============================================================================
// DYNAMIC CONTENT CACHE
// ============================================================================

/** Cache for loaded silence responses per persona */
const silenceContentCache = new Map<string, SilenceResponses | null>();

/** Track recently used phrases to avoid repetition */
const recentlyUsedPhrases = new Map<string, Set<string>>();
const MAX_RECENT_PHRASES = 10;

/** Track phrase usage for recency */
function trackPhraseUsage(sessionId: string, phrase: string): void {
  if (!sessionId) return;
  if (!recentlyUsedPhrases.has(sessionId)) {
    recentlyUsedPhrases.set(sessionId, new Set());
  }
  const used = recentlyUsedPhrases.get(sessionId)!;
  used.add(phrase);
  // Keep only recent phrases
  if (used.size > MAX_RECENT_PHRASES) {
    const arr = Array.from(used);
    arr.shift();
    recentlyUsedPhrases.set(sessionId, new Set(arr));
  }
}

/** Check if phrase was recently used */
function wasRecentlyUsed(sessionId: string, phrase: string): boolean {
  if (!sessionId) return false;
  return recentlyUsedPhrases.get(sessionId)?.has(phrase) ?? false;
}

/** Clear recency tracking for session */
export function clearSilenceRecency(sessionId: string): void {
  recentlyUsedPhrases.delete(sessionId);
}

/**
 * Load silence responses for a persona with caching
 * Falls back to hardcoded content if loading fails
 */
async function getSilenceContent(personaId: string): Promise<SilenceResponses | null> {
  const canonicalId = getCanonicalPersonaId(personaId);

  // Check cache first
  if (silenceContentCache.has(canonicalId)) {
    return silenceContentCache.get(canonicalId) || null;
  }

  try {
    const content = await loadSilenceResponses(canonicalId);
    silenceContentCache.set(canonicalId, content);
    if (content) {
      log.debug({ personaId: canonicalId }, 'Loaded dynamic silence content');
    }
    return content;
  } catch (error) {
    log.warn({ error: String(error), personaId: canonicalId }, 'Failed to load silence content');
    silenceContentCache.set(canonicalId, null);
    return null;
  }
}

/**
 * Get a random item from an array with fallback
 */
function _randomFromDynamic<T>(arr: T[] | undefined, fallback: T[]): T {
  const source = arr && arr.length > 0 ? arr : fallback;
  return source[Math.floor(Math.random() * source.length)];
}

// ============================================================================
// TYPES
// ============================================================================

export interface SilenceContext {
  /** How many seconds of silence */
  silenceDurationSeconds: number;
  /** Turn count in the conversation */
  turnCount: number;
  /** Topics discussed this session */
  topicsDiscussed: string[];
  /** Last thing the user said (to reference back) */
  lastUserMessage?: string;
  /** Last thing the agent said */
  lastAgentMessage?: string;
  /** Emotional tone of recent conversation */
  recentEmotionalTone?: 'heavy' | 'light' | 'neutral';
  /** User's name if known */
  userName?: string;
  /** Were we in the middle of something? */
  wasDiscussingTopic?: string;
  /** Key moments or details the user shared */
  memorableMoments?: string[];
  /** Current hour (0-23) for time-aware responses */
  currentHour?: number;
  /** Is it a weekend? */
  isWeekend?: boolean;
  /** How many silence responses have we already given? */
  silenceResponseCount?: number;
  /** 🎮 Is a game currently active? If so, silence means "thinking" not "disengaged" */
  isGameActive?: boolean;
  /** 🎮 What game type is active? */
  activeGameType?: string;
  /** Session ID for usage tracking (avoids repetition) */
  sessionId?: string;
  /** 🎵 Is music currently playing? */
  isMusicPlaying?: boolean;
}

export type SilenceResponseType =
  | 'comfortable_presence' // Just let them know you're here
  | 'memory_callback' // Reference something they shared
  | 'story_offering' // Offer to share a relevant story
  | 'micro_story' // Share a tiny, human moment (1-2 sentences)
  | 'thoughtful_question' // Ask something meaningful
  | 'music_offering' // Offer to play some music
  | 'music_conversation' // Start a conversation about music taste
  | 'game_suggestion' // Suggest a fun music game
  | 'gentle_observation' // Share an observation about life
  | 'gentle_humor' // Light humor (persona-appropriate)
  | 'thinking_out_loud' // Share a thought that just surfaced
  | 'time_aware' // Acknowledge the time of day
  | 'topic_specific' // Response related to what they were discussing
  | 'warm_check_in'; // Genuine "how are you" energy

export interface SilenceResponse {
  type: SilenceResponseType;
  text: string;
  /** Whether this response invites a reply or just offers presence */
  invitesReply: boolean;
}

function getSmartFallbackWithRecency(context: SilenceContext, invitesReply: boolean): string {
  return buildSmartFallbackWithRecency(context, invitesReply, {
    generateDynamicPresence: (ctx) => generatePresenceExpression(ctx as PresenceContext),
    isCliche: isSittingWithCliche,
    trackUsage: trackPhraseUsage,
    wasRecentlyUsed,
  });
}

// ============================================================================
// MAIN FUNCTION - Get Meaningful Silence Response
// ============================================================================

/**
 * Generate a meaningful response to silence
 *
 * Instead of generic "still there?" this creates genuine moments of connection
 */
export function getMeaningfulSilenceResponse(
  persona: PersonaConfig,
  context: SilenceContext
): SilenceResponse {
  const {
    silenceDurationSeconds,
    turnCount,
    topicsDiscussed,
    recentEmotionalTone,
    wasDiscussingTopic,
    memorableMoments,
    currentHour = new Date().getHours(),
    isWeekend = [0, 6].includes(new Date().getDay()),
    silenceResponseCount = 0,
    isGameActive = false,
    activeGameType,
    isMusicPlaying = false,
    sessionId = 'default-silence-session',
  } = context;

  // Get canonical persona ID for dynamic responses
  const canonicalPersonaId = getCanonicalPersonaId(persona.id);

  // -----------------------------------------------
  // 🎮 GAME ACTIVE - Handle differently!
  // During games, silence means "user is thinking" not "user is disengaged"
  // -----------------------------------------------
  if (isGameActive) {
    // During games, be much more patient with silence
    // Only respond after extended silence (30s+) with gentle encouragement
    if (silenceDurationSeconds < 30) {
      // Don't interrupt! User is thinking about their answer
      return {
        type: 'comfortable_presence',
        text: '', // Empty = don't say anything
        invitesReply: false,
      };
    }

    // After 30s, give a gentle hint or encouragement
    const gameEncouragements = getGameSilenceResponse(activeGameType);
    return {
      type: 'comfortable_presence',
      text: gameEncouragements,
      invitesReply: true,
    };
  }

  // -----------------------------------------------
  // 🎵 MUSIC PLAYING - Don't talk over it
  // -----------------------------------------------
  if (isMusicPlaying && silenceDurationSeconds < 25) {
    // Music is playing - let it play! Don't interrupt
    return {
      type: 'comfortable_presence',
      text: '', // Empty = don't say anything
      invitesReply: false,
    };
  }

  // -----------------------------------------------
  // FIRST SILENCE (10-15s) - Comfortable presence or time-aware
  // -----------------------------------------------
  if (silenceDurationSeconds < 15) {
    // After heavy topics, ALWAYS be extra gentle
    if (recentEmotionalTone === 'heavy') {
      return {
        type: 'comfortable_presence',
        text: randomFrom(COMFORTABLE_PRESENCE.afterHeavyTopic),
        invitesReply: false,
      };
    }

    // If discussing a specific heavy topic, acknowledge it
    if (wasDiscussingTopic) {
      const topicResponse = getTopicSpecificResponse(wasDiscussingTopic);
      if (topicResponse) {
        return {
          type: 'topic_specific',
          text: topicResponse,
          invitesReply: false,
        };
      }
    }

    // Late night or early morning - be time-aware (30% chance)
    if (Math.random() < 0.3) {
      const timeResponse = getTimeAwareResponse(currentHour, isWeekend);
      if (timeResponse) {
        return {
          type: 'time_aware',
          text: timeResponse,
          invitesReply: false,
        };
      }
    }

    // Otherwise, simple presence - use dynamic system for trait-based variation
    return {
      type: 'comfortable_presence',
      text: getDynamicSilenceResponseByPersonaId(canonicalPersonaId, sessionId, 'presence'),
      invitesReply: false,
    };
  }

  // -----------------------------------------------
  // SECOND SILENCE (15-25s) - Memory callback, question, or micro-story
  // -----------------------------------------------
  if (silenceDurationSeconds < 25) {
    // If they shared memorable moments, reference them (priority)
    if (memorableMoments && memorableMoments.length > 0) {
      const moment = randomFrom(memorableMoments);
      return {
        type: 'memory_callback',
        text: randomFrom(MEMORY_CALLBACK_TEMPLATES).replace('{topic}', moment),
        invitesReply: true,
      };
    }

    // Reference a topic they discussed (40% chance)
    if (topicsDiscussed.length > 0 && Math.random() < 0.4) {
      const topic = selectBestTopicForCallback(topicsDiscussed);
      if (topic) {
        return {
          type: 'memory_callback',
          text: randomFrom(MEMORY_CALLBACK_TEMPLATES).replace('{topic}', topic),
          invitesReply: true,
        };
      }
    }

    // Share a micro-story if we're past surface level (30% chance)
    if (turnCount > 3 && Math.random() < 0.3) {
      const microStory = getPersonaMicroStory(persona);
      if (microStory) {
        return {
          type: 'micro_story',
          text: microStory,
          invitesReply: false,
        };
      }
    }

    // Ask a thoughtful question - persona-grounded, context-aware
    // Uses dynamic generation with persona voice filtering
    return {
      type: 'thoughtful_question',
      text: getThoughtfulQuestionSync(context, persona),
      invitesReply: true,
    };
  }

  // -----------------------------------------------
  // THIRD SILENCE (25-40s) - Thinking out loud, observation, music, or micro-story
  // HUMANIZATION FIX: Prefer "thinking out loud" over jokes - feels more real
  // -----------------------------------------------
  if (silenceDurationSeconds < 40) {
    // PRIORITY 1: "Thinking out loud" moment (40% chance for deep conversations)
    // This is what real humans do - process out loud, not tell jokes
    if (turnCount > 3 && Math.random() < 0.4) {
      const thinkingMoment = getThinkingOutLoudMoment(context, persona);
      if (thinkingMoment) {
        return {
          type: 'gentle_observation', // Using this type but with new content
          text: thinkingMoment,
          invitesReply: false,
        };
      }
    }

    // PRIORITY 2: Self-deprecating humor that's about THEM, not checking on user (10% chance)
    // Much lower chance than before - humor during silence often feels forced
    if (Math.random() < 0.1 && recentEmotionalTone !== 'heavy') {
      const humor = getPersonaHumor(persona);
      if (humor) {
        return {
          type: 'gentle_humor',
          text: humor,
          invitesReply: false,
        };
      }
    }

    // Offer music (30% chance) - only if music is potentially available
    // Uses DJ service for persona-specific and mood-aware offers
    const musicMasterEnabled = process.env.MUSIC_ENABLED !== 'false';
    const ambientEnabled = process.env.AMBIENT_MUSIC_ENABLED !== 'false';
    const hasAmbientTracks = !!(
      process.env.AMBIENT_TRACK_1 ||
      process.env.AMBIENT_MUSIC_URLS ||
      process.env.SPOTIFY_CLIENT_ID
    );

    if (Math.random() < 0.3 && musicMasterEnabled && ambientEnabled && hasAmbientTracks) {
      // Use DJ service for persona-specific and mood-aware offers
      const currentHour = context.currentHour ?? new Date().getHours();
      const timeOfDay =
        currentHour < 12
          ? 'morning'
          : currentHour < 17
            ? 'afternoon'
            : currentHour < 21
              ? 'evening'
              : 'night';

      const djOffer = getSpontaneousMusicOffer(getCanonicalPersonaId(persona.id), {
        silenceDurationSec: context.silenceDurationSeconds,
        recentMood:
          context.recentEmotionalTone === 'heavy'
            ? 'stressed'
            : context.recentEmotionalTone === 'light'
              ? 'happy'
              : undefined,
        isAfterEmotionalMoment: context.recentEmotionalTone === 'heavy',
        timeOfDay,
      });

      return {
        type: 'music_offering',
        text: djOffer || randomFrom(MUSIC_OFFERINGS),
        invitesReply: true,
      };
    }

    // 🎮 Offer a music game (15% chance) - only if mood is light/neutral
    if (Math.random() < 0.15 && recentEmotionalTone !== 'heavy' && musicMasterEnabled) {
      const gameSuggestion = getGameSuggestion(getCanonicalPersonaId(persona.id));
      if (gameSuggestion) {
        return {
          type: 'game_suggestion',
          text: gameSuggestion,
          invitesReply: true,
        };
      }
    }

    // 🎵 Music conversation starter (10% chance) - if we recently played music
    // This engages them about their taste and builds musical rapport
    if (Math.random() < 0.1 && musicMasterEnabled) {
      try {
        const musicPlayer = getMusicPlayer();
        const sessionHistory = musicPlayer.getSessionHistory();

        // Only if we've played music this session
        if (sessionHistory && sessionHistory.length > 0) {
          const conversationStarter = getMusicConversationStarter(
            getCanonicalPersonaId(persona.id),
            {
              track: sessionHistory[sessionHistory.length - 1]?.track,
              sessionHistory,
            }
          );

          if (conversationStarter) {
            return {
              type: 'music_conversation',
              text: conversationStarter,
              invitesReply: true,
            };
          }
        }
      } catch {
        // Music player not available - that's fine
      }
    }

    // Share a micro-story if we haven't yet
    if (silenceResponseCount < 2 && Math.random() < 0.4) {
      const microStory = getPersonaMicroStory(persona);
      if (microStory) {
        return {
          type: 'micro_story',
          text: microStory,
          invitesReply: false,
        };
      }
    }

    // Share a gentle observation from the persona
    // Try dynamic trait-based observation first for variety
    const dynamicObservation = getDynamicSilenceResponseByPersonaId(
      canonicalPersonaId,
      sessionId,
      'observation'
    );
    if (dynamicObservation && Math.random() < 0.5) {
      return {
        type: 'gentle_observation',
        text: dynamicObservation,
        invitesReply: false,
      };
    }
    // Fall back to persona-specific observations
    const observations = getPersonaObservations(persona);
    return {
      type: 'gentle_observation',
      text: randomFrom(observations),
      invitesReply: false,
    };
  }

  // -----------------------------------------------
  // EXTENDED SILENCE (40s+) - Story offering, micro-story, or warm presence
  // -----------------------------------------------

  // If we have a relevant story to offer
  if (persona.stories && persona.stories.length > 0 && wasDiscussingTopic) {
    const relevantStory = findRelevantStoryForSilence(persona.stories, wasDiscussingTopic);
    if (relevantStory) {
      return {
        type: 'story_offering',
        text: randomFrom(STORY_OFFERING_TEMPLATES),
        invitesReply: true,
      };
    }
  }

  // Share another micro-story (these are gold)
  if (Math.random() < 0.5) {
    const microStory = getPersonaMicroStory(persona);
    if (microStory) {
      return {
        type: 'micro_story',
        text: microStory,
        invitesReply: false,
      };
    }
  }

  // Late conversation warm presence
  if (turnCount > 10) {
    return {
      type: 'comfortable_presence',
      text: randomFrom(COMFORTABLE_PRESENCE.late_conversation),
      invitesReply: false,
    };
  }

  // Default to thoughtful question - persona-grounded
  return {
    type: 'thoughtful_question',
    text: getThoughtfulQuestionSync(context, persona),
    invitesReply: true,
  };
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

function randomFrom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

// ============================================================================
// DYNAMIC QUESTION GENERATION
// ============================================================================

/**
 * Convert SilenceContext to QuestionContext for dynamic question generation
 */
function silenceContextToQuestionContext(
  context: SilenceContext,
  persona: PersonaConfig,
  sessionId: string
): QuestionContext {
  // Determine relationship stage from turn count (rough heuristic)
  let relationshipStage: 'new' | 'building' | 'established' | 'deep' = 'new';
  if (context.turnCount > 50) relationshipStage = 'deep';
  else if (context.turnCount > 20) relationshipStage = 'established';
  else if (context.turnCount > 5) relationshipStage = 'building';

  // Infer silence reason
  let silenceReason: 'processing' | 'distracted' | 'emotional' | 'thinking' | 'unknown' = 'unknown';
  if (context.recentEmotionalTone === 'heavy') silenceReason = 'emotional';
  else if (context.isGameActive) silenceReason = 'thinking';
  else if (context.silenceDurationSeconds > 30) silenceReason = 'processing';

  return {
    personaId: getCanonicalPersonaId(persona.id),
    userId: sessionId, // Use sessionId as userId proxy
    sessionId,
    knownFacts: context.memorableMoments || [],
    recentTopics: context.topicsDiscussed,
    relationshipStage,
    conversationDepth: Math.min(10, context.turnCount / 5),
    emotionalState:
      context.recentEmotionalTone === 'heavy'
        ? { primary: 'processing', intensity: 0.7 }
        : undefined,
    recentEmotionalTone: context.recentEmotionalTone,
    hourOfDay: context.currentHour ?? new Date().getHours(),
    isWeekend: context.isWeekend ?? false,
    lastUserMessage: context.lastUserMessage,
    silenceReason,
    turnCount: context.turnCount,
    // User's conversation boundaries (topics to avoid)
    // Future: Load from user preferences at bogle_users/{userId}/preferences.conversationBoundaries
    boundaries: [],
  };
}

/**
 * Get a thoughtful question using COACHING-LEVEL generation
 *
 * This is the "Better than Human" approach:
 * 1. Memory-grounded (references past conversations)
 * 2. Pattern-surfacing (notices recurring themes)
 * 3. Mirror (reflects their words back meaningfully)
 * 4. Anticipatory (senses what they need before they ask)
 *
 * Falls back to standard dynamic questions if coaching fails
 */
async function getDynamicThoughtfulQuestion(
  context: SilenceContext,
  persona: PersonaConfig,
  sessionId: string,
  options?: {
    memories?: Array<{ topic: string; daysAgo: number; summary: string }>;
    lastTranscript?: string;
    voiceSignals?: {
      pauseBeforeSpeaking?: boolean;
      voiceDropped?: boolean;
      shortAnswers?: boolean;
      changedSubject?: boolean;
    };
  }
): Promise<{ text: string; intent?: string; coachingType?: string }> {
  try {
    const questionContext = silenceContextToQuestionContext(context, persona, sessionId);

    // Use coaching-level question generation with full context
    const coachingQuestion = await getCoachingQuestion(questionContext, {
      memories: options?.memories,
      transcript: options?.lastTranscript || context.lastUserMessage,
      signals: options?.voiceSignals,
    });

    log.info(
      {
        personaId: persona.id,
        method: coachingQuestion.generationMethod,
        intent: coachingQuestion.intent.seekingToUnderstand,
        groundedIn: (coachingQuestion as { groundedIn?: { memory?: string } }).groundedIn?.memory
          ?.length,
      },
      '🧠 COACHING: Generated thoughtful question'
    );

    // Determine coaching type for tracking
    let coachingType = 'standard';
    if ((coachingQuestion as { groundedIn?: unknown }).groundedIn) {
      coachingType = 'memory_grounded';
    } else if (coachingQuestion.intent.timingReason?.includes('pattern')) {
      coachingType = 'pattern_surfacing';
    } else if (coachingQuestion.intent.timingReason?.includes('signal')) {
      coachingType = 'anticipatory';
    } else if (coachingQuestion.intent.timingReason?.includes('Observed')) {
      coachingType = 'mirror';
    }

    return {
      text: coachingQuestion.ssml,
      intent: coachingQuestion.intent.seekingToUnderstand,
      coachingType,
    };
  } catch (error) {
    log.warn(
      { error: String(error) },
      'Coaching question generation failed, using standard dynamic'
    );

    // Fall back to standard dynamic question
    try {
      const questionContext = silenceContextToQuestionContext(context, persona, sessionId);
      let questionType: 'deepening' | 'checking_in' | 'curious' | 'supportive' | 'silence_break' =
        'silence_break';

      if (context.recentEmotionalTone === 'heavy') {
        questionType = 'supportive';
      } else if (context.topicsDiscussed.length > 0 && context.turnCount > 5) {
        questionType = 'deepening';
      } else if (context.turnCount < 3) {
        questionType = 'curious';
      }

      const generated = await generateQuestion(questionContext, questionType);
      return {
        text: generated.ssml,
        intent: generated.intent.seekingToUnderstand,
        coachingType: 'fallback_dynamic',
      };
    } catch {
      // Final fallback to static questions
      const questions = getRelevantQuestions(context.topicsDiscussed);
      return { text: randomFrom(questions), coachingType: 'fallback_static' };
    }
  }
}

/**
 * Get a thoughtful question synchronously (for backward compatibility)
 * Uses cached/pre-generated questions when available
 */
function getThoughtfulQuestionSync(context: SilenceContext, persona: PersonaConfig): string {
  // Use persona's cognitive profile to filter questions
  const canonicalId = getCanonicalPersonaId(persona.id);
  const sessionId = context.sessionId || 'default-silence-session';

  // Select questions based on persona voice
  const questions = getRelevantQuestions(context.topicsDiscussed);

  // Persona-specific questions with SSML pauses for natural voice delivery
  // These are carefully crafted per-persona and include voice timing
  const personaQuestionStyle: Record<string, string[]> = {
    ferni: [
      '<break time="400ms"/>What\'s underneath that?',
      '<break time="300ms"/>What would it mean if this worked out?',
      '<break time="400ms"/>What\'s the story you\'re telling yourself here?',
    ],
    'peter-john': [
      '<break time="300ms"/>What does the data tell you?',
      '<break time="400ms"/>What\'s the pattern you\'re seeing?',
      '<break time="300ms"/>What would make you change your mind?',
    ],
    'maya-santos': [
      '<break time="400ms"/>What\'s one small thing that might help right now?',
      '<break time="300ms"/>What does showing up look like for you today?',
      '<break time="400ms"/>What habit is serving you well?',
    ],
    'alex-chen': [
      '<break time="300ms"/>What\'s the next action here?',
      '<break time="400ms"/>What would make this easier to handle?',
      '<break time="300ms"/>What\'s blocking progress?',
    ],
    'jordan-taylor': [
      '<break time="400ms"/>What are you looking forward to?',
      '<break time="300ms"/>What would make this memorable?',
      '<break time="400ms"/>What\'s worth celebrating here?',
    ],
    'nayan-patel': [
      '<break time="500ms"/>What\'s the deeper truth here?',
      '<break time="400ms"/>What does your intuition say?',
      '<break time="500ms"/>Where is the wisdom in this?',
    ],
  };

  // Use persona-specific SSML questions (60% chance for natural persona voice)
  const personaQuestions = personaQuestionStyle[canonicalId];
  if (personaQuestions && Math.random() < 0.6) {
    return randomFrom(personaQuestions);
  }

  // Use dynamic trait-based questions (20% chance - avoids repetition via usage tracking)
  if (Math.random() < 0.5) {
    const dynamicQuestion = getDynamicSilenceResponseByPersonaId(
      canonicalId,
      sessionId,
      'question'
    );
    if (dynamicQuestion) {
      return dynamicQuestion;
    }
  }

  // Fall back to topic-based questions
  return randomFrom(questions);
}

/**
 * 🎮 Get encouragement during game silence
 * When user is quiet during a game, they're thinking - be patient!
 */
function getGameSilenceResponse(gameType?: string): string {
  const responses: Record<string, string[]> = {
    'name-that-tune': [
      "Take your time... it's a tricky one!",
      'Want a hint?',
      'No rush - really listen to it.',
      "The answer's on the tip of your tongue, I can feel it!",
    ],
    'one-word-song': [
      'Any word will do!',
      "Try something simple like 'love' or 'night'...",
      "I'm ready when you are!",
    ],
    'desert-island-discs': [
      'This is a big decision - take your time.',
      'Think about what songs have been there for you...',
      'No wrong answers here.',
    ],
    'this-or-that': [
      'Tough choice, right?',
      'Go with your gut!',
      "They're both good - which one speaks to you?",
    ],
    'mood-dj-challenge': [
      'What kind of mood are you in?',
      'Picture a scenario... driving? Relaxing? Working?',
      'Describe any feeling or moment!',
    ],
    default: ['Take your time!', "No rush - I'm here.", 'Want a hint?'],
  };

  const gameResponses = responses[gameType || 'default'] || responses.default;
  return gameResponses[Math.floor(Math.random() * gameResponses.length)];
}

/**
 * 🎮 Get a persona-specific game suggestion for silence breaks
 */
function getGameSuggestion(personaId: string): string | null {
  const gameSuggestions: Record<string, string[]> = {
    ferni: [
      'Hey, want to play a game? We could do Name That Tune - I play a song, you guess it!',
      "You know what might be fun? Desert Island Discs. Pick 5 songs you'd bring to an island.",
      "I have an idea - let's play One Word Song! You say a word, I find a song with it.",
      "Want to test my DJ skills? Give me a mood and I'll find the perfect song.",
      'How about a quick game? I bet I can stump you with Name That Tune!',
    ],
    jack: [
      'We could play a music game if you want. Desert Island Discs - what 5 songs would you bring?',
      "Got time for Name That Tune? I'll play some classics.",
    ],
    alex: [
      "Want to do something fun? Name That Tune - I'll test your music knowledge!",
      "How about a quick game? Say a word, I'll find a song with it.",
    ],
    maya: [
      "Want to play Desert Island Discs? It's a great way to think about what music really matters to you.",
      "Let's play a game! I'll describe a mood, you rate how well I match it with a song.",
    ],
    peter: [
      'Fancy a music game? Name That Tune could be interesting.',
      'We could do This or That - I play two songs, you pick your favorite.',
    ],
    jordan: [
      "Hey! Want to play Name That Tune? I've got some good ones ready!",
      "Let's have some fun - One Word Song! Give me any word!",
    ],
  };

  const suggestions = gameSuggestions[personaId] || gameSuggestions.ferni;
  return randomFrom(suggestions);
}

/**
 * Select the most interesting/personal topic to call back to
 */
function selectBestTopicForCallback(topics: readonly string[]): string | null {
  // Prioritize personal/emotional topics
  const personalTopics = [
    'family',
    'kids',
    'spouse',
    'wife',
    'husband',
    'parent',
    'mom',
    'dad',
    'children',
    'daughter',
    'son',
    'health',
    'career',
    'retirement',
    'dream',
    'goal',
    'fear',
  ];

  // topics is the session's live list, newest-first ([lastTopic, ...older])
  for (const topic of topics) {
    const lowerTopic = topic.toLowerCase();
    if (personalTopics.some((p) => lowerTopic.includes(p))) {
      return topic;
    }
  }

  // Fall back to the most recent topic
  return topics.length > 0 ? topics[0] : null;
}

/**
 * Get relevant questions based on topics discussed
 */
function getRelevantQuestions(topics: string[]): string[] {
  const topicLower = topics.map((t) => t.toLowerCase()).join(' ');

  if (
    topicLower.includes('family') ||
    topicLower.includes('kid') ||
    topicLower.includes('parent')
  ) {
    return THOUGHTFUL_QUESTIONS.family;
  }

  if (topicLower.includes('work') || topicLower.includes('job') || topicLower.includes('career')) {
    return THOUGHTFUL_QUESTIONS.work;
  }

  if (
    topicLower.includes('money') ||
    topicLower.includes('invest') ||
    topicLower.includes('save') ||
    topicLower.includes('budget')
  ) {
    return THOUGHTFUL_QUESTIONS.money;
  }

  return THOUGHTFUL_QUESTIONS.general;
}

/**
 * Get persona-specific gentle observations
 * Uses canonical ID resolution for consistent persona matching
 */
function getPersonaObservations(persona: PersonaConfig): string[] {
  // Use voice registry to get canonical ID
  const canonicalId = getCanonicalPersonaId(persona.id);

  // Map canonical IDs to observation sets
  const observationMap: Record<string, string[]> = {
    'nayan-patel': GENTLE_OBSERVATIONS.nayan,
    'peter-john': GENTLE_OBSERVATIONS.peterLynch,
    ferni: GENTLE_OBSERVATIONS.jackB,
    'alex-chen': GENTLE_OBSERVATIONS.alex,
    'maya-santos': GENTLE_OBSERVATIONS.maya,
    'jordan-taylor': GENTLE_OBSERVATIONS.jordan,
  };

  return observationMap[canonicalId] || GENTLE_OBSERVATIONS.jackB;
}

/**
 * Find a story relevant to the topic being discussed
 */
function findRelevantStoryForSilence(stories: StoryConfig[], topic: string): StoryConfig | null {
  const topicLower = topic.toLowerCase();

  for (const story of stories) {
    if (story.triggers.some((t) => topicLower.includes(t.toLowerCase()))) {
      return story;
    }
  }

  return null;
}

/**
 * Get time-aware response based on hour
 *
 * HUMANIZATION FIX: Removed weekend injection entirely.
 * Random "weekend time moves differently" comments felt forced and robotic.
 * The LLM naturally knows what day it is and can reference it contextually.
 */
function getTimeAwareResponse(hour: number, _isWeekend: boolean): string | null {
  // REMOVED: Weekend awareness injection (30% random)
  // This was causing robotic "consistent quotes about the weekend"
  // Let the LLM handle weekend context naturally instead of injecting static phrases.

  // Late night (10pm - 5am) - still useful for presence
  if (hour >= 22 || hour < 5) {
    return randomFrom(TIME_AWARE_RESPONSES.lateNight);
  }

  // Early morning (5am - 8am)
  if (hour >= 5 && hour < 8) {
    return randomFrom(TIME_AWARE_RESPONSES.earlyMorning);
  }

  // Evening (6pm - 10pm)
  if (hour >= 18 && hour < 22) {
    return randomFrom(TIME_AWARE_RESPONSES.evening);
  }

  return null;
}

/**
 * Get topic-specific silence response
 */
function getTopicSpecificResponse(topic: string): string | null {
  const topicLower = topic.toLowerCase();

  // Check each topic category
  for (const [key, responses] of Object.entries(TOPIC_SPECIFIC_RESPONSES)) {
    if (topicLower.includes(key)) {
      return randomFrom(responses);
    }
  }

  // Additional pattern matching
  if (topicLower.match(/\b(mom|dad|parent|kid|child|son|daughter|wife|husband|spouse)\b/)) {
    return randomFrom(TOPIC_SPECIFIC_RESPONSES.family);
  }

  if (topicLower.match(/\b(die|death|died|passed|funeral|grief|mourn)\b/)) {
    return randomFrom(TOPIC_SPECIFIC_RESPONSES.loss);
  }

  if (topicLower.match(/\b(invest|stock|portfolio|401k|ira|save|budget)\b/)) {
    return randomFrom(TOPIC_SPECIFIC_RESPONSES.money);
  }

  return null;
}

/**
 * Get a persona-specific micro-story
 * Uses canonical ID resolution for consistent persona matching
 */
function getPersonaMicroStory(persona: PersonaConfig): string | null {
  const canonicalId = getCanonicalPersonaId(persona.id);

  const storyMap: Record<string, string[]> = {
    'nayan-patel': MICRO_STORIES.nayan,
    'peter-john': MICRO_STORIES.peterLynch,
    ferni: MICRO_STORIES.jackB,
    'alex-chen': MICRO_STORIES.alex,
    'maya-santos': MICRO_STORIES.maya,
    'jordan-taylor': MICRO_STORIES.jordan,
  };

  const stories = storyMap[canonicalId] || MICRO_STORIES.jackB;
  return randomFrom(stories);
}

/**
 * Get persona-appropriate gentle humor
 * Only some personas should use humor in silence
 * Uses canonical ID resolution for consistent persona matching
 */
function getPersonaHumor(persona: PersonaConfig): string | null {
  const canonicalId = getCanonicalPersonaId(persona.id);

  // Only humorous personas get humor
  const humorMap: Record<string, string[]> = {
    'peter-john': GENTLE_HUMOR.peterLynch,
    ferni: GENTLE_HUMOR.jackB,
    'jordan-taylor': GENTLE_HUMOR.jordan,
  };

  const humor = humorMap[canonicalId];
  if (humor) {
    return randomFrom(humor);
  }

  // Henry, Maya, Alex - no humor during silence (stay warm/professional)
  return null;
}

/**
 * HUMANIZATION FIX: Get a "thinking out loud" moment
 *
 * Real humans don't tell jokes during silence - they process out loud.
 * This creates genuine connection by showing visible thought process.
 *
 * Prioritizes content that connects to what the user just said.
 */
function getThinkingOutLoudMoment(context: SilenceContext, _persona: PersonaConfig): string | null {
  const { lastUserMessage, memorableMoments, recentEmotionalTone, wasDiscussingTopic } = context;

  // After a personal share - reference what they said
  if (recentEmotionalTone === 'heavy' || (memorableMoments && memorableMoments.length > 0)) {
    const templates = THINKING_OUT_LOUD.afterPersonalShare;
    let response = randomFrom(templates);

    // Substitute {topic} with something specific they mentioned
    if (memorableMoments && memorableMoments.length > 0) {
      response = response.replace('{topic}', memorableMoments[memorableMoments.length - 1]);
    } else if (wasDiscussingTopic) {
      response = response.replace('{topic}', wasDiscussingTopic);
    } else {
      // Remove the {topic} reference if we don't have anything specific
      response = response.replace(/<break time="[^"]+"\/>About \{topic\}\./, '');
    }

    return response;
  }

  // After a question from user - show we're genuinely thinking
  if (lastUserMessage && lastUserMessage.trim().endsWith('?')) {
    return randomFrom(THINKING_OUT_LOUD.afterQuestion);
  }

  // Generic thinking moment
  return randomFrom(THINKING_OUT_LOUD.general);
}

// ============================================================================
// ASYNC DYNAMIC CONTENT HELPERS
// ============================================================================

/**
 * Get a micro-story using dynamic content if available
 */
export async function getMicroStoryAsync(persona: PersonaConfig): Promise<string | null> {
  const canonicalId = getCanonicalPersonaId(persona.id);
  const dynamicContent = await getSilenceContent(canonicalId);

  if (dynamicContent?.micro_stories && dynamicContent.micro_stories.length > 0) {
    return randomFrom(dynamicContent.micro_stories);
  }

  // Fall back to static
  return getPersonaMicroStory(persona);
}

/**
 * Get a thoughtful question using dynamic content if available
 */
export async function getThoughtfulQuestionAsync(
  persona: PersonaConfig,
  topics: string[]
): Promise<string> {
  const canonicalId = getCanonicalPersonaId(persona.id);
  const dynamicContent = await getSilenceContent(canonicalId);

  // Try persona-specific voice questions first
  if (dynamicContent?.thoughtful_questions?.persona_voice) {
    const questions = dynamicContent.thoughtful_questions.persona_voice;
    if (questions.length > 0 && Math.random() < 0.6) {
      return randomFrom(questions);
    }
  }

  // Try topic-specific questions
  const topicLower = topics.map((t) => t.toLowerCase()).join(' ');

  if (
    topicLower.includes('family') ||
    topicLower.includes('kid') ||
    topicLower.includes('parent')
  ) {
    const familyQuestions =
      dynamicContent?.thoughtful_questions?.family || THOUGHTFUL_QUESTIONS.family;
    return randomFrom(familyQuestions);
  }

  if (topicLower.includes('work') || topicLower.includes('job') || topicLower.includes('career')) {
    const workQuestions = dynamicContent?.thoughtful_questions?.work || THOUGHTFUL_QUESTIONS.work;
    return randomFrom(workQuestions);
  }

  // Fall back to general
  const generalQuestions =
    dynamicContent?.thoughtful_questions?.general || THOUGHTFUL_QUESTIONS.general;
  return randomFrom(generalQuestions);
}

/**
 * Get a music offering using dynamic content if available
 */
export async function getMusicOfferingAsync(persona: PersonaConfig): Promise<string> {
  const canonicalId = getCanonicalPersonaId(persona.id);
  const dynamicContent = await getSilenceContent(canonicalId);

  if (dynamicContent?.music_offerings && dynamicContent.music_offerings.length > 0) {
    return randomFrom(dynamicContent.music_offerings);
  }

  return randomFrom(MUSIC_OFFERINGS);
}

/**
 * Get time-aware response using dynamic content if available
 *
 * HUMANIZATION FIX: Removed weekend injection entirely.
 * Let the LLM handle weekend context naturally instead of injecting static phrases.
 */
export async function getTimeAwareResponseAsync(
  persona: PersonaConfig,
  hour: number,
  _isWeekend: boolean
): Promise<string | null> {
  const canonicalId = getCanonicalPersonaId(persona.id);
  const dynamicContent = await getSilenceContent(canonicalId);

  // REMOVED: Weekend awareness injection (30% random)
  // This was causing robotic "consistent quotes about the weekend"

  // Late night (10pm - 5am)
  if (hour >= 22 || hour < 5) {
    const lateNight = dynamicContent?.time_aware?.late_night || TIME_AWARE_RESPONSES.lateNight;
    return randomFrom(lateNight);
  }

  // Early morning (5am - 8am)
  if (hour >= 5 && hour < 8) {
    const earlyMorning =
      dynamicContent?.time_aware?.early_morning || TIME_AWARE_RESPONSES.earlyMorning;
    return randomFrom(earlyMorning);
  }

  // Evening (6pm - 10pm)
  if (hour >= 18 && hour < 22) {
    const evening = dynamicContent?.time_aware?.evening || TIME_AWARE_RESPONSES.evening;
    return randomFrom(evening);
  }

  return null;
}

// ============================================================================
// PROGRESSIVE SILENCE HANDLER
// ============================================================================

/**
 * Track silence and provide progressive, meaningful responses
 *
 * Call this periodically during silence to get the right response
 * for the current duration
 */
export class SilenceHandler {
  private silenceStartTime: number | null = null;
  private responsesSent: SilenceResponseType[] = [];
  private context: SilenceContext;
  private persona: PersonaConfig;

  constructor(persona: PersonaConfig) {
    this.persona = persona;
    this.context = {
      silenceDurationSeconds: 0,
      turnCount: 0,
      topicsDiscussed: [],
    };
  }

  /**
   * Call when silence begins
   */
  startSilence(): void {
    this.silenceStartTime = Date.now();
    this.responsesSent = [];
  }

  /**
   * Call when user speaks
   */
  endSilence(): void {
    this.silenceStartTime = null;
    this.responsesSent = [];
  }

  /**
   * Update context with conversation info
   */
  updateContext(updates: Partial<SilenceContext>): void {
    this.context = { ...this.context, ...updates };
  }

  /**
   * Get the next silence response if appropriate
   * Returns null if it's too early or we've already responded at this interval
   */
  getNextResponse(): SilenceResponse | null {
    if (!this.silenceStartTime) return null;

    const silenceDuration = (Date.now() - this.silenceStartTime) / 1000;
    this.context.silenceDurationSeconds = silenceDuration;

    // Determine what response type we'd give at this duration
    const response = getMeaningfulSilenceResponse(this.persona, this.context);

    // Don't repeat the same type of response
    if (this.responsesSent.includes(response.type)) {
      return null;
    }

    // Check if we should respond at this duration
    // First response at 10s, then 20s, then 35s
    const shouldRespond =
      (silenceDuration >= 10 && !this.responsesSent.includes('comfortable_presence')) ||
      (silenceDuration >= 20 &&
        !this.responsesSent.includes('memory_callback') &&
        !this.responsesSent.includes('thoughtful_question')) ||
      (silenceDuration >= 35 &&
        !this.responsesSent.includes('music_offering') &&
        !this.responsesSent.includes('gentle_observation'));

    if (!shouldRespond) return null;

    this.responsesSent.push(response.type);
    return response;
  }

  /**
   * Check if silence is currently active
   */
  isInSilence(): boolean {
    return this.silenceStartTime !== null;
  }

  /**
   * Get current silence duration in seconds
   */
  getSilenceDuration(): number {
    if (!this.silenceStartTime) return 0;
    return (Date.now() - this.silenceStartTime) / 1000;
  }
}

// ============================================================================
// AMBIENT MUSIC DURING SILENCE
// ============================================================================

/**
 * Play ambient music during extended silence
 * Returns true if music started playing
 *
 * Configuration via environment:
 * - AMBIENT_MUSIC_ENABLED: Set to 'false' to disable
 * - AMBIENT_MUSIC_URLS: Comma-separated list of audio URLs
 * - AMBIENT_TRACK_1, AMBIENT_TRACK_2, AMBIENT_TRACK_3: Individual track URLs
 */
export async function playAmbientMusicDuringSilence(): Promise<boolean> {
  return playAmbient();
}

/**
 * Stop ambient music (when user starts speaking again)
 */
export function stopAmbientMusic(): void {
  stopAmbient();
}

// ============================================================================
// ASYNC VERSION WITH FULL LLM GENERATION
// ============================================================================

/**
 * Get a meaningful silence response with full LLM-powered question generation
 *
 * This is the "Better than Human" version that:
 * - Uses LLM to generate truly contextual questions
 * - Grounds questions in persona voice
 * - Tracks question intent (knows WHY it's asking)
 * - Provides follow-up strategies for any response
 *
 * @param persona - The active persona
 * @param context - Silence context
 * @param sessionId - Session ID for deduplication
 * @returns Promise<SilenceResponse> with dynamically generated content
 */
export async function getMeaningfulSilenceResponseAsync(
  persona: PersonaConfig,
  context: SilenceContext,
  sessionId: string
): Promise<SilenceResponse & { intent?: string }> {
  const { silenceDurationSeconds, recentEmotionalTone, turnCount } = context;

  // For short silences or heavy topics, use sync version (presence, not questions)
  if (silenceDurationSeconds < 15 || recentEmotionalTone === 'heavy') {
    return getMeaningfulSilenceResponse(persona, context);
  }

  // For longer silences, try dynamic question generation
  if (silenceDurationSeconds >= 15 && silenceDurationSeconds < 40) {
    try {
      const { text, intent } = await getDynamicThoughtfulQuestion(context, persona, sessionId);
      return {
        type: 'thoughtful_question',
        text,
        invitesReply: true,
        intent, // Expose intent so agent knows WHY it asked
      };
    } catch (error) {
      log.warn({ error: String(error) }, 'Async question generation failed');
    }
  }

  // Fall back to sync version
  return getMeaningfulSilenceResponse(persona, context);
}

// ============================================================================
// LLM-DRIVEN SILENCE RESPONSES (NEW!)
// Instead of static phrases, let the LLM generate contextual responses
// ============================================================================

/**
 * LLM instructions for silence responses
 */
export interface LLMSilenceInstructions {
  /** Instructions for generateReply() */
  instructions: string;
  /** Whether to allow interruptions */
  allowInterruptions: boolean;
  /** Fallback text if LLM fails */
  fallback: string;
  /** Type of silence response */
  type: SilenceResponseType;
  /** Whether this invites a reply */
  invitesReply: boolean;
}

/**
 * Build LLM instructions for a contextual silence response
 *
 * Instead of picking from static phrases, let the LLM generate
 * something that feels genuine and responsive to the moment.
 *
 * This is the sync version that uses fallback guidance. For dynamic
 * persona-specific guidance, use buildLLMSilenceInstructionsAsync.
 *
 * @deprecated Instructions are now framed as inner monologue to prevent LLM echoing.
 * Still functional but callers should ensure instructions are never used as imperative
 * directives. See Jan 2026 fix notes in buildLLMSilenceInstructionsInternal().
 */
export function buildLLMSilenceInstructions(
  persona: PersonaConfig,
  context: SilenceContext
): LLMSilenceInstructions {
  return buildLLMSilenceInstructionsInternal(persona, context, null);
}

/**
 * Build LLM instructions with dynamic persona-specific content
 *
 * Loads persona-specific guidance templates from bundles for more
 * natural, persona-voiced responses.
 *
 * @deprecated Instructions are now framed as inner monologue to prevent LLM echoing.
 * Still functional but callers should ensure instructions are never used as imperative
 * directives. See Jan 2026 fix notes in buildLLMSilenceInstructionsInternal().
 */
export async function buildLLMSilenceInstructionsAsync(
  persona: PersonaConfig,
  context: SilenceContext
): Promise<LLMSilenceInstructions> {
  const canonicalId = getCanonicalPersonaId(persona.id);
  const dynamicContent = await getSilenceContent(canonicalId);
  return buildLLMSilenceInstructionsInternal(persona, context, dynamicContent);
}

/**
 * Sample a random example phrase from the persona's silence bundle for style inspiration.
 * The example is included in instructions as a "vibe" cue, not a script to copy.
 */
function sampleBundleExample(
  type: SilenceResponseType,
  dynamicContent: SilenceResponses | null
): string | null {
  if (!dynamicContent) return null;

  switch (type) {
    case 'thinking_out_loud': {
      const pool = [
        ...(dynamicContent.thinking_out_loud?.general ?? []),
        ...(dynamicContent.thinking_out_loud?.after_personal_share ?? []),
      ];
      return pool.length > 0 ? randomFrom(pool) : null;
    }
    case 'gentle_observation':
      return dynamicContent.gentle_observations?.length
        ? randomFrom(dynamicContent.gentle_observations)
        : null;
    case 'micro_story':
      return dynamicContent.micro_stories?.length ? randomFrom(dynamicContent.micro_stories) : null;
    case 'gentle_humor':
      return dynamicContent.gentle_humor?.length ? randomFrom(dynamicContent.gentle_humor) : null;
    case 'thoughtful_question': {
      const pool = [
        ...(dynamicContent.thoughtful_questions?.persona_voice ?? []),
        ...(dynamicContent.thoughtful_questions?.general ?? []),
      ];
      return pool.length > 0 ? randomFrom(pool) : null;
    }
    case 'memory_callback':
      return dynamicContent.memory_callback_templates?.length
        ? randomFrom(dynamicContent.memory_callback_templates)
        : null;
    default:
      return null;
  }
}

/**
 * Response vibe definition for weighted random selection.
 */
interface SilenceVibe {
  type: SilenceResponseType;
  guidance: string;
  invitesReply: boolean;
  /** Base weight (higher = more likely to be picked) */
  baseWeight: number;
}

/**
 * All available response vibes with base weights and inner-monologue-framed guidance.
 */
const SILENCE_VIBES: SilenceVibe[] = [
  {
    type: 'thoughtful_question',
    guidance:
      'I want to gently re-engage with a thoughtful question about something specific they mentioned — curious, not generic',
    invitesReply: true,
    baseWeight: 3,
  },
  {
    type: 'thinking_out_loud',
    guidance:
      'Something just occurred to me — I want to think out loud about it briefly, like a genuine thought that just surfaced',
    invitesReply: false,
    baseWeight: 3,
  },
  {
    type: 'gentle_observation',
    guidance:
      'I want to share a small observation about life or this moment — something honest and unhurried, no questions',
    invitesReply: false,
    baseWeight: 2,
  },
  {
    type: 'micro_story',
    guidance:
      'A brief personal moment or memory just came to mind — I want to share it naturally, just 1-2 sentences, something real from my life',
    invitesReply: false,
    baseWeight: 2,
  },
  {
    type: 'gentle_humor',
    guidance:
      'Something light just occurred to me — I want to share it, nothing forced, just a small human moment',
    invitesReply: false,
    baseWeight: 1,
  },
  {
    type: 'memory_callback',
    guidance:
      'Something they said earlier is still resonating with me — I want to reflect on it briefly, just acknowledging it',
    invitesReply: false,
    baseWeight: 2,
  },
];

/**
 * For established conversations with longer silences, use weighted random selection
 * influenced by conversation context and escalating silence probability.
 *
 * Three "Better than Human" behaviors:
 * 1. Weighted random — unpredictable like a real person, not a fixed playlist
 * 2. Context-sensitive — emotional conversations weight toward presence/thinking,
 *    casual conversations allow humor and stories
 * 3. Escalating silence — the more you've spoken during quiet, the more likely
 *    you should just stay quiet (returns null = "don't speak")
 */
function getVariedLongSilenceResponse(
  silenceNum: number,
  dynamicContent: SilenceResponses | null,
  context: SilenceContext
): { type: SilenceResponseType; guidance: string; invitesReply: boolean } | null {
  // --- Escalating silence probability ---
  // A real friend doesn't fill every silence. The more times we've already spoken
  // during quiet moments, the more likely we should just be present.
  //   silenceNum 0: 0% chance of staying silent (first response always speaks)
  //   silenceNum 1: 15% chance of staying silent
  //   silenceNum 2: 35% chance
  //   silenceNum 3+: 55% chance
  const silenceProbability =
    silenceNum === 0 ? 0 : silenceNum === 1 ? 0.15 : silenceNum === 2 ? 0.35 : 0.55;

  if (Math.random() < silenceProbability) {
    return null; // Stay quiet — the most human response
  }

  // --- Context-sensitive weighting ---
  // Clone base weights and adjust based on what's actually happening
  const weights = SILENCE_VIBES.map((v) => ({ ...v, weight: v.baseWeight }));

  const tone = context.recentEmotionalTone;
  const hasTopics =
    (context.topicsDiscussed && context.topicsDiscussed.length > 0) ||
    context.wasDiscussingTopic ||
    context.lastUserMessage;

  for (const w of weights) {
    // After emotional/heavy conversation: boost presence-oriented types, suppress humor
    if (tone === 'heavy') {
      if (w.type === 'thinking_out_loud' || w.type === 'memory_callback') w.weight += 3;
      if (w.type === 'gentle_humor' || w.type === 'micro_story') w.weight = 0;
      if (w.type === 'thoughtful_question') w.weight = 1; // gentle, not probing
    }

    // Light/casual tone: humor and stories become viable
    if (tone === 'light') {
      if (w.type === 'gentle_humor' || w.type === 'micro_story') w.weight += 2;
    }

    // No topics to reference: suppress memory_callback, boost observation/story
    if (!hasTopics) {
      if (w.type === 'memory_callback') w.weight = 0;
      if (w.type === 'thoughtful_question') w.weight = 1;
      if (w.type === 'gentle_observation' || w.type === 'micro_story') w.weight += 2;
    }

    // Suppress thoughtful_question after first silence (prevents "how's your week" repeat)
    if (silenceNum >= 1 && w.type === 'thoughtful_question') {
      w.weight = Math.max(0, w.weight - 2);
    }
  }

  // --- Weighted random selection ---
  const totalWeight = weights.reduce((sum, w) => sum + w.weight, 0);
  if (totalWeight === 0) {
    // All weights zeroed out — fall back to thinking_out_loud
    return {
      type: 'thinking_out_loud',
      guidance: 'Something just occurred to me — I want to share a brief genuine thought',
      invitesReply: false,
    };
  }

  let roll = Math.random() * totalWeight;
  let selected = weights[0];
  for (const w of weights) {
    roll -= w.weight;
    if (roll <= 0) {
      selected = w;
      break;
    }
  }

  // --- Sample a style example from the persona bundle ---
  let { guidance } = selected;
  const example = sampleBundleExample(selected.type, dynamicContent);
  if (example) {
    const cleanExample = context.wasDiscussingTopic
      ? example.replace(/\{topic\}/g, context.wasDiscussingTopic)
      : example.replace(/\{topic\}/g, 'what they shared');
    guidance += `. Something in this vibe: "${cleanExample}"`;
  }

  return { type: selected.type, guidance, invitesReply: selected.invitesReply };
}

/**
 * Internal implementation for building LLM silence instructions
 */
function buildLLMSilenceInstructionsInternal(
  persona: PersonaConfig,
  context: SilenceContext,
  dynamicContent: SilenceResponses | null
): LLMSilenceInstructions {
  const {
    silenceDurationSeconds,
    lastUserMessage,
    recentEmotionalTone,
    wasDiscussingTopic,
    topicsDiscussed,
    turnCount,
    userName,
    currentHour = new Date().getHours(),
    isMusicPlaying,
  } = context;

  // Build context hints as inner monologue (safe if echoed as speech).
  // NOTE: lastUserMessage and wasDiscussingTopic are handled in innerThoughts
  // below (lines 2316-2327) — do NOT duplicate them here.
  const contextHints: string[] = [];

  if (!wasDiscussingTopic && topicsDiscussed && topicsDiscussed.length > 0) {
    contextHints.push(`We've been talking about ${topicsDiscussed.slice(-3).join(', ')}`);
  }

  if (recentEmotionalTone === 'heavy') {
    contextHints.push('This has been a heavy conversation, I should be gentle');
  }

  if (userName) {
    contextHints.push(`I know their name is ${userName}`);
  }

  // CRITICAL: Tell the LLM when music is playing!
  // Without this, the LLM doesn't know music was already started and may say
  // "I can't play music" or offer to play music when it's already playing.
  if (isMusicPlaying) {
    contextHints.push(
      'I already put on some music for us — I should just enjoy this moment together ' +
        'and not offer to play anything else'
    );
  }

  // Time of day awareness (inner monologue framing)
  const timeHint =
    currentHour >= 22 || currentHour < 6
      ? "It's late at night, I should keep things gentle and soft"
      : currentHour >= 6 && currentHour < 12
        ? "It's morning, a calm steady energy feels right"
        : '';

  // Get usage rules from dynamic content or use defaults
  const rules = dynamicContent?.usage_rules;
  const firstThreshold = rules?.first_silence_threshold_sec ?? 12;
  const secondThreshold = rules?.second_silence_threshold_sec ?? 25;
  const questionMinTurns = rules?.thoughtful_question_min_turn_count ?? 5;

  // Determine response type based on silence duration
  let responseType: SilenceResponseType;
  let responseGuidance: string;
  let invitesReply = false;

  // Check if we have content for a memory callback
  const hasTopicsToReference =
    (topicsDiscussed && topicsDiscussed.length > 0) || wasDiscussingTopic || lastUserMessage;

  // Get dynamic guidance templates if available
  const llmGuidance = dynamicContent?.llm_guidance;

  // CRITICAL (Jan 2026): generateReply(instructions) sends instructions as a MODEL ROLE turn
  // in Gemini Live (not as system instructions). This means Gemini sees them as its own prior
  // output and can echo them as speech. Instructions MUST be phrased as inner monologue
  // ("I should..." / "I want to...") so if echoed they still sound natural, and must NEVER
  // contain imperative directives like "Say X" or "Ask Y" which get spoken verbatim.

  if (silenceDurationSeconds < firstThreshold || recentEmotionalTone === 'heavy') {
    // Short silence or heavy topic - just presence
    responseType = 'comfortable_presence';
    responseGuidance =
      llmGuidance?.presence?.instruction_template?.replace(
        '{duration}',
        String(Math.round(silenceDurationSeconds))
      ) || 'I want to offer a brief warm presence — just a few words, under 5, no questions.';
    invitesReply = false;
  } else if (silenceDurationSeconds < secondThreshold && hasTopicsToReference) {
    // Medium silence WITH something to reference - use memory callback
    responseType = 'memory_callback';
    responseGuidance =
      llmGuidance?.memory_callback?.instruction_template?.replace(
        '{duration}',
        String(Math.round(silenceDurationSeconds))
      ) ||
      'I should reference something specific they shared — just acknowledging it, not asking a question.';
    invitesReply = false;
  } else if (silenceDurationSeconds < secondThreshold) {
    // Medium silence but NO topics to reference - fall back to presence
    responseType = 'comfortable_presence';
    responseGuidance =
      llmGuidance?.presence?.instruction_template?.replace(
        '{duration}',
        String(Math.round(silenceDurationSeconds))
      ) || 'I want to be present without pressure — something warm, under 8 words.';
    invitesReply = false;
  } else if (turnCount >= questionMinTurns) {
    // Longer silence, established conversation — weighted random selection with
    // context-sensitive weighting and escalating silence probability (BTH strategy)
    const silenceNum = context.silenceResponseCount ?? 0;
    const varied = getVariedLongSilenceResponse(silenceNum, dynamicContent, context);
    if (!varied) {
      // Escalating silence: decided to stay quiet — the most human response
      return {
        instructions: '',
        allowInterruptions: true,
        fallback: '',
        type: 'comfortable_presence',
        invitesReply: false,
      };
    }
    responseType = varied.type;
    responseGuidance = varied.guidance;
    invitesReply = varied.invitesReply;
  } else {
    // Early conversation, long silence - gentle check-in
    responseType = 'warm_check_in';
    responseGuidance =
      llmGuidance?.check_in?.instruction_template?.replace(
        '{duration}',
        String(Math.round(silenceDurationSeconds))
      ) || 'I should check in gently — under 10 words, curious not concerned.';
    invitesReply = true;
  }

  // Don't speak if music is playing and silence is short
  const musicMinimumSec = rules?.music_playing_minimum_sec ?? 20;
  if (isMusicPlaying && silenceDurationSeconds < musicMinimumSec) {
    return {
      instructions: '',
      allowInterruptions: true,
      fallback: '',
      type: 'comfortable_presence',
      invitesReply: false,
    };
  }

  // FIX (Jan 2026): generateReply(instructions) sends as a MODEL ROLE turn in Gemini Live.
  // The model sees these as its own prior output and ECHOES them as speech!
  //
  // CRITICAL FIX (Jan 2026 v2): DO NOT include context hints, inner thoughts, or metadata
  // in the instructions. Gemini Live echoes EVERYTHING sent via generateReply().
  // Only send the minimal response guidance - the context should be in system instructions.
  //
  // The "Speaking now:" cue tells Gemini its next output IS the spoken words.

  // REMOVED: All innerThoughts that were being echoed as speech:
  // - "I know their name is X"
  // - "It's late at night, I should..."
  // - "We were talking about X"
  // - "I remember they were saying..."
  // These were all being spoken aloud by Gemini!

  // CRITICAL FIX (Feb 2026 v4): DO NOT pass any instruction text to generateReply.
  // In Gemini Live, generateReply(instructions) sends instructions as a MODEL ROLE turn,
  // meaning the model treats them as its own prior output and ECHOES them verbatim.
  //
  // History of failed attempts:
  //   v1: Full context hints + inner thoughts → Gemini echoed all of them
  //   v2: Stripped to minimal responseGuidance → Still echoed meta-instructions
  //   v3: Stripped to "Speaking now:" → Gemini literally said "Speaking now" aloud!
  //   v4 (current): Pass empty string. Let system prompt + conversation history guide
  //       the response. The silence context is already in the system instructions.
  //       Fallback selection is handled by getSmartFallbackWithRecency() below.
  const instructions = '';

  // Generate smart fallback instead of random static selection
  const smartFallback = getSmartFallbackWithRecency(context, invitesReply);

  return {
    instructions,
    allowInterruptions: true,
    fallback: smartFallback,
    type: responseType,
    invitesReply,
  };
}

/**
 * Get LLM-driven silence response instructions (sync version)
 *
 * Use this with session.generateReply() for natural, contextual responses
 * that feel genuinely responsive to the moment.
 *
 * @deprecated Instructions are now framed as inner monologue to prevent LLM echoing.
 * Still functional but callers should ensure instructions are never used as imperative
 * directives. See Jan 2026 fix notes in buildLLMSilenceInstructionsInternal().
 *
 * @example
 * const silenceInstructions = getLLMSilenceInstructions(persona, context);
 * if (silenceInstructions.instructions) {
 *   await session.generateReply({
 *     instructions: silenceInstructions.instructions,
 *     allowInterruptions: silenceInstructions.allowInterruptions
 *   });
 * }
 */
export function getLLMSilenceInstructions(
  persona: PersonaConfig,
  context: SilenceContext
): LLMSilenceInstructions {
  return buildLLMSilenceInstructions(persona, context);
}

/**
 * Get LLM-driven silence response instructions (async version)
 *
 * This version loads persona-specific content from bundles for
 * more natural, persona-voiced responses.
 *
 * @deprecated Instructions are now framed as inner monologue to prevent LLM echoing.
 * Still functional but callers should ensure instructions are never used as imperative
 * directives. See Jan 2026 fix notes in buildLLMSilenceInstructionsInternal().
 *
 * @example
 * const silenceInstructions = await getLLMSilenceInstructionsAsync(persona, context);
 * if (silenceInstructions.instructions) {
 *   await session.generateReply({
 *     instructions: silenceInstructions.instructions,
 *     allowInterruptions: silenceInstructions.allowInterruptions
 *   });
 * }
 */
export async function getLLMSilenceInstructionsAsync(
  persona: PersonaConfig,
  context: SilenceContext
): Promise<LLMSilenceInstructions> {
  return buildLLMSilenceInstructionsAsync(persona, context);
}

/**
 * Preload silence content for a persona (call during initialization)
 * This warms the cache so subsequent calls are fast.
 */
export async function preloadSilenceContent(personaId: string): Promise<void> {
  await getSilenceContent(personaId);
}

/**
 * Clear the silence content cache (for testing)
 */
export function clearSilenceContentCache(): void {
  silenceContentCache.clear();
}

// Export types and utilities for other modules
export { getDynamicThoughtfulQuestion, getSilenceContent, silenceContextToQuestionContext };
export type { GeneratedQuestion, QuestionContext };

export default getMeaningfulSilenceResponse;
