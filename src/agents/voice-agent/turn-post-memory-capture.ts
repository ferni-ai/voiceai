/**
 * Post-turn rhythm learning, relational milestone recording, semantic
 * intelligence ingestion, and dynamic memory capture for the voice turn handler.
 * Extracted from turn-handler.ts to keep the main pipeline modular.
 *
 * @module agents/voice-agent/turn-post-memory-capture
 */

import { getRhythmIntelligence } from '../../conversation/rhythm-intelligence/engine.js';
import { fastCapture } from '../../memory/dynamic/index.js';
import type { PersonaConfig } from '../../personas/index.js';
import { diag } from '../../services/diagnostic-logger.js';
import { getRelationalMemory } from '../../services/superhuman/relational-memory/engine.js';
import {
  processSemanticIntelligence,
  type TurnSemanticData,
} from '../../services/superhuman/semantic-intelligence/integration.js';
import { getPrimaryPersonName } from '../../services/superhuman/semantic-intelligence/person-extractor.js';
import { fireAndForget } from '../../utils/safe-fire-and-forget.js';
import type { UserData } from '../shared/types.js';
import { writeInBackground, type TurnHold } from './crisis-turn-memory.js';

interface RhythmRelationalInput {
  userId?: string;
  sessionId: string;
  turnNumber: number;
  userText: string;
  distressLevel: number;
  hold: TurnHold;
}

/**
 * Record user conversation rhythm and relational milestones (gratitude,
 * vulnerability) without blocking turn completion.
 */
export function scheduleRhythmAndRelationalUpdates(input: RhythmRelationalInput): void {
  const { userId, sessionId, turnNumber, userText, distressLevel, hold } = input;
  if (!userId) return;

  fireAndForget(async () => {
    try {
      const rhythmEngine = getRhythmIntelligence();
      const wordCount = userText.split(/\s+/).filter(Boolean).length;
      const sentenceCount = (userText.match(/[.!?]+/g) || []).length || 1;
      const turnAnalysis = rhythmEngine.analyzeTurn(userText);

      await rhythmEngine.recordTurn(
        userId,
        {
          wordCount,
          sentenceCount,
          avgWordsPerSentence: wordCount / sentenceCount,
          energy: turnAnalysis.energy,
          timeOfDay: turnAnalysis.timeOfDay,
        },
        true
      );

      diag.debug('🎵 BTH v4: Rhythm recorded for learning', {
        wordCount,
        energy: turnAnalysis.energy,
      });
    } catch {
      // Non-critical
    }
  }, 'bth-v4-rhythm-recording');

  fireAndForget(async () => {
    try {
      if (await hold()) return;
      const relMem = getRelationalMemory();
      if (/thank(s| you)|grateful|appreciate/i.test(userText)) {
        await relMem.addMilestone(userId, {
          type: 'expressed-gratitude',
          description: `User expressed gratitude during turn ${turnNumber}`,
          occurredAt: new Date(),
          sessionId,
          impactScore: 0.7,
        });
      }

      if (
        /i('m| am) (scared|afraid|worried|nervous|anxious)/i.test(userText) ||
        distressLevel > 0.5
      ) {
        await relMem.addMilestone(userId, {
          type: 'first-vulnerability',
          description: `User shared vulnerability during turn ${turnNumber}`,
          occurredAt: new Date(),
          sessionId,
          impactScore: 0.8,
        });
      }
    } catch {
      // Non-critical
    }
  }, 'bth-v4-relational-memory');
}

interface PostTurnMemoryCaptureInput {
  userId?: string;
  sessionId: string;
  personaId: PersonaConfig['id'];
  turnNumber: number;
  userText: string;
  topic?: string;
  topics?: string[];
  textEmotion: string;
  textEmotionIntensity: number;
  analysisEmotionPrimary?: string;
  ctxVoiceEmotion?: { primary?: string; confidence?: number };
  userData: UserData;
  totalConversations?: number;
  relationshipStage?: TurnSemanticData['relationshipStage'];
  hold: TurnHold;
}

/**
 * Feed semantic intelligence and run dynamic fast memory capture + STM turn
 * recording in the background (held closed on crisis turns).
 */
export function schedulePostTurnMemoryCapture(input: PostTurnMemoryCaptureInput): void {
  const {
    userId,
    sessionId,
    personaId,
    turnNumber,
    userText,
    topic,
    topics,
    textEmotion,
    textEmotionIntensity,
    analysisEmotionPrimary,
    ctxVoiceEmotion,
    userData,
    totalConversations,
    relationshipStage,
    hold,
  } = input;

  if (!userId) return;

  const mentionedPerson = getPrimaryPersonName(userText);
  const now = new Date();
  const semanticData: TurnSemanticData = {
    userId,
    sessionId,
    personaId,
    turnNumber,
    userText,
    topic,
    topics,
    textEmotion,
    textEmotionIntensity,
    voiceEmotion: ctxVoiceEmotion?.primary,
    voiceEmotionConfidence: ctxVoiceEmotion?.confidence,
    voiceEmotionIntensity: ctxVoiceEmotion?.confidence,
    speechRate: typeof userData.speechRateWPM === 'number' ? userData.speechRateWPM : undefined,
    timestamp: now,
    dayOfWeek: now.getDay(),
    hourOfDay: now.getHours(),
    turnsSinceStart: turnNumber,
    sessionCount: totalConversations,
    relationshipStage,
    mentionedPerson,
    crisisTurn: hold.read,
  };

  writeInBackground(hold, semanticData, processSemanticIntelligence, 'semantic-intelligence');

  const voiceEmotionForCapture = userData.voiceEmotion;
  diag.info('🧠 [MEMORY-AUDIT] turn-handler triggering memory capture', {
    userId,
    sessionId,
    turnNumber,
    transcriptLen: userText.length,
  });

  fireAndForget(async () => {
    if (await hold()) return void diag.info('🧠 Turn memory held', { site: 'turn-handler' });
    const captureResult = await fastCapture({
      userId,
      sessionId,
      turnNumber,
      transcript: userText,
      voiceEmotion: analysisEmotionPrimary ?? voiceEmotionForCapture?.primary,
      personaId,
    });

    const voiceEmotionSnapshot =
      voiceEmotionForCapture && typeof voiceEmotionForCapture.primary === 'string'
        ? {
            primary: voiceEmotionForCapture.primary,
            confidence: voiceEmotionForCapture.confidence ?? 0.5,
            stressLevel: voiceEmotionForCapture.stressLevel ?? 0.3,
            valence: voiceEmotionForCapture.valence ?? 0,
            arousal: voiceEmotionForCapture.arousal ?? 0.5,
          }
        : undefined;

    const { recordTurn } = await import('../../memory/dynamic/index.js');
    recordTurn(
      sessionId,
      userId,
      captureResult,
      userText,
      turnNumber,
      personaId,
      voiceEmotionSnapshot
    );

    diag.info('🧠 [MEMORY-AUDIT] turn-handler memory capture DONE', {
      userId,
      sessionId,
      turnNumber,
      entityCount: captureResult.mentionedEntities.length,
      topicCount: captureResult.topicHints.length,
      emotionCount: captureResult.emotionSignals.length,
      asyncJobId: captureResult.asyncJobId,
      captureTimeMs: captureResult.captureTimeMs,
    });
  }, 'dynamic-memory-capture');
}
