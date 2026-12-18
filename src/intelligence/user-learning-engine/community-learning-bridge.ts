/**
 * Community Learning Bridge
 *
 * Contributes anonymized session signals to `communityInsights` and retrieves
 * cross-user strategy/story/adjustment recommendations.
 *
 * @module intelligence/user-learning-engine/community-learning-bridge
 */

import { getLogger } from '../../utils/safe-logger.js';
import type { EmotionalPattern, KeyMoment } from '../../types/user-profile.js';
import { getCommunityInsights } from '../community-insights.js';
import { getAgentEvolution } from '../agent-evolution.js';

export interface CommunityContributionState {
  conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>;
  sessionEmotions: EmotionalPattern[];
  sessionKeyMoments: KeyMoment[];
  sessionStoriesTold: Array<{ storyId: string; theme: string; sharedAt: Date }>;
  topicsDiscussed: string[];
}

export interface CommunitySessionData {
  engagementScores: number[];
  userSatisfaction: 'positive' | 'neutral' | 'negative';
  breakthoughQuestions?: Array<{ question: string; engagementLift: number }>;
}

export interface CommunityContextResult {
  suggestedStrategy?: string;
  recommendedStories?: string[];
  effectiveQuestions?: string[];
  adjustments?: string[];
}

function detectResponseType(
  content: string
): 'story' | 'advice' | 'question' | 'empathy' | 'humor' | 'explanation' {
  const lower = content.toLowerCase();

  if (
    /\b(i remember|when i|back in|years ago|let me tell you|there was a time)\b/.test(lower) &&
    content.length > 150
  ) {
    return 'story';
  }
  if (/\b(understand|hear you|that must|feel|sorry to hear)\b/.test(lower)) {
    return 'empathy';
  }
  if (/\b(should|recommend|suggest|consider|try|important|make sure)\b/.test(lower)) {
    return 'advice';
  }
  if (content.includes('?') && content.length < 100) {
    return 'question';
  }
  if (/\b(haha|joke|kidding|😄|😂|!.*!)\b/.test(lower)) {
    return 'humor';
  }
  return 'explanation';
}

function getResponseLength(content: string): 'brief' | 'moderate' | 'lengthy' {
  const wordCount = content.split(/\s+/).length;
  if (wordCount < 30) return 'brief';
  if (wordCount > 100) return 'lengthy';
  return 'moderate';
}

function detectStoryReaction(
  userResponse: string
): 'moved' | 'inspired' | 'connected' | 'curious' | 'indifferent' {
  const lower = userResponse.toLowerCase();

  if (/\b(wow|amazing|incredible|beautiful|touching)\b/.test(lower)) return 'moved';
  if (/\b(inspired|motivat|encourage|excit)\b/.test(lower)) return 'inspired';
  if (/\b(me too|same|i also|i remember when|my|mine)\b/.test(lower)) return 'connected';
  if (/\b(tell me more|what happened|then what|how did)\b/.test(lower) || lower.includes('?')) {
    return 'curious';
  }
  return 'indifferent';
}

function recordTurnResponseSignals(params: {
  communityInsights: ReturnType<typeof getCommunityInsights>;
  personaId: string;
  sessionData: CommunitySessionData;
  state: CommunityContributionState;
  avgEngagement: number;
  timeOfDay: string;
}): void {
  const { communityInsights, personaId, sessionData, state, avgEngagement, timeOfDay } = params;
  for (let i = 0; i < state.conversationHistory.length - 1; i += 2) {
    const userMsg = state.conversationHistory[i];
    const assistantMsg = state.conversationHistory[i + 1];

    if (userMsg?.role === 'user' && assistantMsg?.role === 'assistant') {
      const emotion = state.sessionEmotions[Math.floor(i / 2)]?.emotion || 'neutral';
      const topic = state.topicsDiscussed[0] || 'general';
      const responseType = detectResponseType(assistantMsg.content);

      communityInsights.recordResponseSignal({
        context: {
          userEmotion: emotion,
          topic,
          relationshipStage: 'acquaintance',
          personaId,
          timeOfDay,
          turnInConversation: i,
        },
        strategy: {
          type: responseType,
          hadPersonalShare: /\bi\s+(remember|recall|had|was|felt|think)\b/i.test(
            assistantMsg.content
          ),
          hadQuirk: false,
          hadTeamReference: /\b(Maya|Jordan|Alex|Peter|Ferni)\b/.test(assistantMsg.content),
          responseLength: getResponseLength(assistantMsg.content),
        },
        outcome: {
          engagementScore: sessionData.engagementScores[Math.floor(i / 2)] || avgEngagement,
          userContinued: i + 2 < state.conversationHistory.length,
          emotionalShift:
            sessionData.userSatisfaction === 'positive'
              ? 'positive'
              : sessionData.userSatisfaction === 'negative'
                ? 'negative'
                : 'neutral',
          topicDepthened: state.topicsDiscussed.length < 3,
          askFollowUp:
            i + 2 < state.conversationHistory.length &&
            state.conversationHistory[i + 2].content.includes('?'),
        },
        recordedAt: new Date(),
      });
    }
  }
}

/** Contribute session learnings to community insights. */
export function contributeSessionToCommunityLearning(
  personaId: string,
  sessionData: CommunitySessionData,
  state: CommunityContributionState,
  timeOfDay: string
): void {
  const communityInsights = getCommunityInsights();

  try {
    const avgEngagement =
      sessionData.engagementScores.length > 0
        ? sessionData.engagementScores.reduce((a, b) => a + b, 0) /
          sessionData.engagementScores.length
        : 0.5;

    recordTurnResponseSignals({
      communityInsights,
      personaId,
      sessionData,
      state,
      avgEngagement,
      timeOfDay,
    });

    if (sessionData.breakthoughQuestions) {
      for (const q of sessionData.breakthoughQuestions) {
        communityInsights.recordBreakthroughQuestion(
          q.question,
          personaId,
          state.topicsDiscussed[0] || 'general',
          'conversation',
          q.engagementLift
        );
      }
    }

    for (const moment of state.sessionKeyMoments) {
      if (moment.type === 'breakthrough') {
        getLogger().debug(
          { personaId, momentType: moment.type },
          'Breakthrough moment contributed to community learning'
        );
      }
    }

    for (const story of state.sessionStoriesTold) {
      const storyIndex = state.conversationHistory.findIndex(
        (m) => m.role === 'assistant' && m.content.includes(story.theme)
      );

      if (storyIndex >= 0 && storyIndex + 1 < state.conversationHistory.length) {
        const userResponse = state.conversationHistory[storyIndex + 1].content;
        communityInsights.recordStoryUsage(
          story.storyId,
          personaId,
          {
            topic: story.theme,
            relationshipStage: 'acquaintance',
            userEmotion: 'neutral',
          },
          detectStoryReaction(userResponse),
          sessionData.engagementScores[Math.floor(storyIndex / 2)] || avgEngagement
        );
      }
    }

    getLogger().info(
      {
        personaId,
        turns: state.conversationHistory.length,
        stories: state.sessionStoriesTold.length,
        keyMoments: state.sessionKeyMoments.length,
      },
      'Session contributed to community learning'
    );
  } catch (error) {
    getLogger().warn({ error }, 'Failed to contribute to community learning');
  }
}

/** Retrieve community-informed strategy, story, and adjustment suggestions. */
export function fetchCommunityContext(
  personaId: string,
  context: {
    userEmotion: string;
    topic: string;
    relationshipStage: string;
  }
): CommunityContextResult {
  const result: CommunityContextResult = {};

  try {
    const communityInsights = getCommunityInsights();
    const evolution = getAgentEvolution();

    const bestStrategy = communityInsights.getBestStrategy({ ...context, personaId });
    if (bestStrategy && bestStrategy.confidence > 0.5) {
      result.suggestedStrategy = bestStrategy.strategy;
    }

    const questions = communityInsights.getEffectiveQuestions(personaId, context.topic, 2);
    if (questions.length > 0) {
      result.effectiveQuestions = questions.map((q) => q.question);
    }

    const stories = evolution.getRecommendedStories(personaId, context, 2);
    if (stories.length > 0) {
      result.recommendedStories = stories.map((s) => s.storyId);
    }

    const adjustments = evolution.getActiveAdjustments(personaId, context);
    if (adjustments.length > 0) {
      result.adjustments = adjustments.map((a) => a.adjustment.content);
    }
  } catch (error) {
    getLogger().debug({ error }, 'Could not get community context');
  }

  return result;
}
