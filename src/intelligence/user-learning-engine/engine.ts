/**
 * User Learning Engine - Main Implementation
 *
 * Orchestrates per-session learning state while delegating pattern detection,
 * preference inference, dynamic context formatting, proactive insight selection,
 * profile application, and community-learning bridging to cohesive sibling modules.
 *
 * @module intelligence/user-learning-engine/engine
 */

import { getLogger } from '../../utils/safe-logger.js';
import * as teammate from './teammate-moment.js';
import type { UserProfile, KeyMoment, EmotionalPattern } from '../../types/user-profile.js';
import type { EmotionResult } from '../emotion-detector.js';
import type { IntentResult } from '../intent-classifier.js';
import type { ConversationState } from '../conversation-state.js';
import {
  extractSmallDetails,
  type SmallDetail,
  type FarewellSummary,
  generateFarewellSummary,
} from '../conversation-quality.js';
import type { LearningInsight, ConversationLearningData, DynamicUserContext } from './types.js';
import {
  detectStoryTelling,
  extractStoryTheme,
  detectKeyMoment,
} from './story-and-moment-detector.js';
import {
  inferPreferenceInsights,
  extractExplicitTurnInsights,
  buildPreferenceUpdatesFromInsights,
} from './preference-and-insight-extractor.js';
import { buildDynamicUserContext } from './dynamic-context-builder.js';
import { selectProactiveInsight } from './proactive-insight-selector.js';
import {
  contributeSessionToCommunityLearning,
  fetchCommunityContext,
  type CommunityContextResult,
  type CommunitySessionData,
} from './community-learning-bridge.js';
import { applySessionLearningFields } from './profile-learning-applier.js';

// Re-export types for backward compatibility
export type { LearningInsight, ConversationLearningData, DynamicUserContext } from './types.js';

const VOICE_TO_TEXT_EMOTION_MAP: Record<string, string[]> = {
  happy: ['joy', 'anticipation'],
  sad: ['sadness', 'grief'],
  angry: ['anger', 'frustration'],
  fearful: ['fear', 'anxiety'],
  anxious: ['anxiety', 'fear', 'worry'],
  excited: ['anticipation', 'joy'],
  stressed: ['anxiety', 'frustration'],
  neutral: ['neutral'],
};

export class UserLearningEngine {
  private sessionInsights: LearningInsight[] = [];
  private sessionKeyMoments: KeyMoment[] = [];
  private sessionSmallDetails: SmallDetail[] = [];
  private sessionEmotions: EmotionalPattern[] = [];
  private sessionStoriesTold: Array<{ storyId: string; theme: string; sharedAt: Date }> = [];
  private conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  private topicsDiscussed: string[] = [];
  private turnsSinceLastCapture = 0;

  // Voice emotion validation tracking
  private lastVoiceEmotion: { emotion: string; confidence: number; timestamp: number } | null =
    null;
  private voiceEmotionValidations: Array<{
    predicted: string;
    confirmed: boolean;
    timestamp: Date;
  }> = [];
  private voiceEmotionAccuracy = 0.5;

  /** Process a user turn and extract learning opportunities; `logsWords: false` logs no words. */
  processUserTurn(
    message: string,
    analysis: {
      emotion: EmotionResult;
      intent: IntentResult;
      state: ConversationState;
    },
    profile: UserProfile | null,
    { logsWords = true }: { logsWords?: boolean } = {}
  ): void {
    this.conversationHistory.push({ role: 'user', content: message });
    this.turnsSinceLastCapture++;

    // 1. Extract small details (names, places, amounts)
    const details = extractSmallDetails(message);
    this.sessionSmallDetails.push(...details);

    const userNameDetail = details.find((d) => d.type === 'user_name');
    if (userNameDetail && profile && !profile.name) {
      profile.name = userNameDetail.value;
      getLogger().info(
        { name: userNameDetail.value, context: userNameDetail.context },
        '🎉 Learned user name!'
      );
    }

    // 2. Track emotional patterns
    if (analysis.emotion.intensity > 0.5) {
      this.sessionEmotions.push({
        timestamp: new Date(),
        emotion: analysis.emotion.primary,
        intensity: analysis.emotion.intensity,
        context: message.slice(0, 100),
      });
    }

    // 3. Capture topics
    if (
      analysis.state.currentTopic &&
      !this.topicsDiscussed.includes(analysis.state.currentTopic)
    ) {
      this.topicsDiscussed.push(analysis.state.currentTopic);
    }

    // 4. Detect key moments
    const keyMoment = detectKeyMoment(
      message,
      analysis,
      this.conversationHistory,
      this.topicsDiscussed
    );
    if (keyMoment) {
      this.sessionKeyMoments.push(keyMoment);
      const { type, summary } = keyMoment;
      getLogger().info(logsWords ? { type, len: summary.length } : { type }, 'Captured key moment');
    }

    // 5. Learn preferences every 5 turns
    if (this.turnsSinceLastCapture >= 5) {
      this.sessionInsights.push(...inferPreferenceInsights(this.conversationHistory, profile));
      this.turnsSinceLastCapture = 0;
    }

    // 6. Extract explicit insights
    this.sessionInsights.push(
      ...extractExplicitTurnInsights(message, analysis.intent, this.topicsDiscussed)
    );

    // 7. Validate voice emotion predictions against text emotion
    this.validateVoiceEmotionPrediction(analysis.emotion);
  }

  /** Record a voice emotion detection for later validation. */
  recordVoiceEmotion(emotion: string, confidence: number): void {
    this.lastVoiceEmotion = {
      emotion,
      confidence,
      timestamp: Date.now(),
    };
  }

  private validateVoiceEmotionPrediction(textEmotion: EmotionResult): void {
    if (!this.lastVoiceEmotion) return;

    if (Date.now() - this.lastVoiceEmotion.timestamp > 30000) {
      this.lastVoiceEmotion = null;
      return;
    }

    const expectedTextEmotions = VOICE_TO_TEXT_EMOTION_MAP[this.lastVoiceEmotion.emotion] ?? [];
    const confirmed =
      expectedTextEmotions.includes(textEmotion.primary) ||
      (this.lastVoiceEmotion.emotion === 'stressed' && (textEmotion.distressLevel || 0) > 0.5);

    this.voiceEmotionValidations.push({
      predicted: this.lastVoiceEmotion.emotion,
      confirmed,
      timestamp: new Date(),
    });

    const recent = this.voiceEmotionValidations.slice(-20);
    const correctCount = recent.filter((v) => v.confirmed).length;
    this.voiceEmotionAccuracy = correctCount / recent.length;

    if (this.voiceEmotionValidations.length % 10 === 0) {
      getLogger().debug(
        {
          accuracy: this.voiceEmotionAccuracy,
          totalValidations: this.voiceEmotionValidations.length,
        },
        'Voice emotion accuracy updated'
      );
    }

    this.lastVoiceEmotion = null;
  }

  /** Get current voice emotion detection accuracy. */
  getVoiceEmotionAccuracy(): number {
    return this.voiceEmotionAccuracy;
  }

  /** Process an assistant turn and track stories told to avoid repetition. */
  processAssistantTurn(message: string): void {
    this.conversationHistory.push({ role: 'assistant', content: message });

    const storyId = detectStoryTelling(message);
    if (storyId) {
      this.sessionStoriesTold.push({
        storyId,
        theme: extractStoryTheme(message),
        sharedAt: new Date(),
      });
      getLogger().debug({ storyId }, 'Story told by Jack tracked');
    }
  }

  /** Build dynamic context for prompt enrichment. */
  buildDynamicContext(profile: UserProfile | null): DynamicUserContext {
    return buildDynamicUserContext(profile, {
      sessionInsights: this.sessionInsights,
      sessionKeyMoments: this.sessionKeyMoments,
      sessionSmallDetails: this.sessionSmallDetails,
      sessionEmotions: this.sessionEmotions,
      conversationHistory: this.conversationHistory,
      topicsDiscussed: this.topicsDiscussed,
    });
  }

  /** Finalize session and return all learning data. */
  finalizeSession(profile: UserProfile | null): ConversationLearningData {
    let farewellSummary: FarewellSummary | undefined;
    if (this.conversationHistory.length > 2) {
      const startEmotion = this.sessionEmotions[0]?.emotion || 'neutral';
      const endEmotion =
        this.sessionEmotions[this.sessionEmotions.length - 1]?.emotion || 'neutral';

      farewellSummary = generateFarewellSummary(
        this.conversationHistory,
        this.topicsDiscussed,
        profile as {
          name?: string;
          goals?: Array<{ type: string; status: string }>;
          familyMembers?: Array<{ name: string; relationship: string }>;
        } | null,
        { start: startEmotion, end: endEmotion }
      );
    }

    const uniqueInsights = new Map<string, LearningInsight>();
    for (const insight of this.sessionInsights) {
      const existing = uniqueInsights.get(insight.key);
      if (!existing || insight.confidence > existing.confidence) {
        uniqueInsights.set(insight.key, insight);
      }
    }

    return {
      insights: Array.from(uniqueInsights.values()),
      keyMoments: this.sessionKeyMoments,
      smallDetails: this.sessionSmallDetails,
      emotionalPatterns: this.sessionEmotions,
      storiesTold: this.sessionStoriesTold,
      preferenceUpdates: buildPreferenceUpdatesFromInsights(this.sessionInsights),
      followUps: farewellSummary?.followUps || [],
      farewellSummary,
    };
  }

  /** Apply learning data to user profile. */
  static applyLearningToProfile(
    profile: UserProfile,
    learning: ConversationLearningData
  ): UserProfile {
    const updated = { ...profile };
    const now = new Date();

    applySessionLearningFields(updated, learning);

    if (learning.farewellSummary) {
      updated.lastConversationSummary = learning.farewellSummary.keyThingsToRemember
        .slice(0, 2)
        .join('; ');
    }

    updated.updatedAt = now;
    updated.version++;
    return updated;
  }

  /** Get current session stats. */
  getSessionStats(): {
    turns: number;
    keyMoments: number;
    insights: number;
    detailsCaptured: number;
    storiesTold: number;
    topicsDiscussed: string[];
  } {
    return {
      turns: this.conversationHistory.length,
      keyMoments: this.sessionKeyMoments.length,
      insights: this.sessionInsights.length,
      detailsCaptured: this.sessionSmallDetails.length,
      storiesTold: this.sessionStoriesTold.length,
      topicsDiscussed: [...this.topicsDiscussed],
    };
  }

  getCurrentSessionKeyMoments(): KeyMoment[] {
    return [...this.sessionKeyMoments];
  }

  getCurrentSessionDetails(): SmallDetail[] {
    return [...this.sessionSmallDetails];
  }

  getCurrentSessionTopics(): string[] {
    return [...this.topicsDiscussed];
  }

  captureExternalInsight(insight: Omit<LearningInsight, 'capturedAt'>): void {
    this.sessionInsights.push({
      ...insight,
      capturedAt: new Date(),
    });
    getLogger().debug({ type: insight.type, key: insight.key }, 'Captured external insight');
  }

  captureExternalKeyMoment(moment: KeyMoment): void {
    if (teammate.keepsMoment(moment)) this.sessionKeyMoments.push(moment);
    getLogger().info(
      { type: moment.type, len: moment.summary.length },
      'Captured external key moment'
    );
  }

  /** Generate natural mid-conversation proactive insight suggestions. */
  getProactiveInsight(profile: UserProfile | null, turnCount: number): string | null {
    return selectProactiveInsight(
      profile,
      turnCount,
      this.sessionSmallDetails,
      this.topicsDiscussed,
      this.conversationHistory
    );
  }

  /** Contribute session learnings to community insights at session end. */
  contributeToCommunnityLearning(personaId: string, sessionData: CommunitySessionData): void {
    contributeSessionToCommunityLearning(
      personaId,
      sessionData,
      {
        conversationHistory: this.conversationHistory,
        sessionEmotions: this.sessionEmotions,
        sessionKeyMoments: this.sessionKeyMoments,
        sessionStoriesTold: this.sessionStoriesTold,
        topicsDiscussed: this.topicsDiscussed,
      },
      this.getTimeOfDay()
    );
  }

  /** Get community-informed context suggestions for better responses. */
  getCommunityContext(
    personaId: string,
    context: {
      userEmotion: string;
      topic: string;
      relationshipStage: string;
    }
  ): CommunityContextResult {
    return fetchCommunityContext(personaId, context);
  }

  private getTimeOfDay(): string {
    const hour = new Date().getHours();
    if (hour < 6) return 'night';
    if (hour < 12) return 'morning';
    if (hour < 17) return 'afternoon';
    if (hour < 21) return 'evening';
    return 'night';
  }

  /** Reset for new session. */
  reset(): void {
    this.sessionInsights = [];
    this.sessionKeyMoments = [];
    this.sessionSmallDetails = [];
    this.sessionEmotions = [];
    this.sessionStoriesTold = [];
    this.conversationHistory = [];
    this.topicsDiscussed = [];
    this.turnsSinceLastCapture = 0;
  }
}

let engine: UserLearningEngine | null = null;

/** Get the singleton learning engine. */
export function getLearningEngine(): UserLearningEngine {
  if (!engine) {
    engine = new UserLearningEngine();
  }
  return engine;
}

/** Reset for testing or new session. */
export function resetLearningEngine(): void {
  if (engine) {
    engine.reset();
  }
  engine = null;
}

export default UserLearningEngine;
