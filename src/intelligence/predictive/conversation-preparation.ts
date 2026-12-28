/**
 * Conversation Preparation Intelligence - Better Than Human v4
 *
 * Predicts what users will need to discuss in their next conversation (topics,
 * emotional state, needs, proactive topics, warmup path, and pacing) and renders
 * prompt context for upcoming turns.
 *
 * @module intelligence/predictive/conversation-preparation
 */

import { createLogger } from '../../utils/safe-logger.js';
import {
  formatConversationPrepContext,
  updateRecurringPattern,
} from './conversation-prep/prep-formatting.js';
import {
  PREP_CONFIG,
  calculateOverallConfidence,
  predictEmotionalState,
  predictNeeds,
  predictTopics,
} from './conversation-prep/prep-predictors.js';
import {
  determinePacing,
  gatherRelevantContext,
  generateOpening,
  identifyProactiveTopics,
  identifyTopicsToAvoid,
  identifyWarmupTopics,
} from './conversation-prep/prep-strategy.js';

const log = createLogger({ module: 'ConversationPreparation' });

export type ConversationNeed =
  | 'validation'
  | 'advice'
  | 'challenge'
  | 'celebration'
  | 'presence'
  | 'processing'
  | 'venting'
  | 'planning'
  | 'reflection'
  | 'connection'
  | 'reassurance'
  | 'accountability';

export interface PredictedTopic {
  topic: string;
  category: TopicCategory;
  probability: number;
  emotionalIntensity: number;
  reasoning: string[];
  preparationNeeded: string[];
  likelyToMinimize: boolean;
  lastDiscussed?: Date;
  unresolvedAspects: string[];
}

export type TopicCategory =
  | 'work'
  | 'relationships'
  | 'health'
  | 'family'
  | 'goals'
  | 'habits'
  | 'emotions'
  | 'decisions'
  | 'events'
  | 'self_development'
  | 'finances'
  | 'creativity'
  | 'spirituality'
  | 'social'
  | 'past'
  | 'future';

export interface ConversationPreparation {
  userId: string;
  generatedAt: Date;
  predictedTopics: PredictedTopic[];
  predictedEmotionalState: {
    primaryEmotion: string;
    intensity: number;
    stability: 'stable' | 'volatile' | 'unknown';
    confidence: number;
  };
  predictedNeeds: Array<{
    need: ConversationNeed;
    probability: number;
    reasoning: string;
  }>;
  suggestedOpening: {
    phrase: string;
    rationale: string;
    alternatives: string[];
  };
  topicsToProactivelyRaise: Array<{
    topic: string;
    why: string;
    approach: string;
    timing: 'early' | 'middle' | 'when_ready' | 'end';
    sensitivity: 'low' | 'moderate' | 'high';
  }>;
  warmupTopics: string[];
  topicsToAvoid: Array<{
    topic: string;
    reason: string;
  }>;
  relevantContext: Array<{
    fact: string;
    importance: number;
    shouldMention: boolean;
  }>;
  pacing: {
    recommendedLength: 'brief' | 'normal' | 'extended';
    energyLevel: 'calm' | 'moderate' | 'energetic';
    depthLevel: 'surface' | 'moderate' | 'deep';
  };
  overallConfidence: number;
}

export interface TopicHistoryEntry {
  topic: string;
  category: TopicCategory;
  timestamp: number;
  emotionalIntensity: number;
  resolved: boolean;
  unresolvedAspects: string[];
  followUpNeeded: boolean;
  userInitiated: boolean;
}

interface ConversationOutcome {
  timestamp: number;
  topicsDiscussed: string[];
  needsMet: ConversationNeed[];
  emotionalStateObserved: string;
  satisfactionLevel: number;
  predictedTopicsHit: string[];
  unexpectedTopics: string[];
}

interface RecurringTopicPattern {
  topic: string;
  frequency: number;
  avgIntensity: number;
  typicalDayOfWeek: number[];
  typicalFollowUp: string[];
  resolutionRate: number;
}

interface TemporalPattern {
  dayOfWeek?: number;
  timeOfDay?: 'morning' | 'afternoon' | 'evening' | 'night';
  weekOfMonth?: number;
  likelyTopics: string[];
  likelyNeeds: ConversationNeed[];
  confidence: number;
}

interface EventPattern {
  eventType: string;
  likelyTopics: string[];
  likelyNeeds: ConversationNeed[];
  typicalEmotionalState: string;
  confidence: number;
}

export interface UserPreparationProfile {
  userId: string;
  topicHistory: TopicHistoryEntry[];
  needsHistory: Array<{
    timestamp: number;
    dayOfWeek: number;
    hourOfDay: number;
    primaryNeed: ConversationNeed;
    context?: string;
  }>;
  outcomes: ConversationOutcome[];
  recurringTopics: Map<string, RecurringTopicPattern>;
  topicSequences: Map<string, string[]>;
  temporalPatterns: TemporalPattern[];
  eventPatterns: EventPattern[];
  lastUpdated: number;
}

const userProfiles = new Map<string, UserPreparationProfile>();

function getOrCreateProfile(userId: string): UserPreparationProfile {
  let profile = userProfiles.get(userId);
  if (!profile) {
    profile = {
      userId,
      topicHistory: [],
      needsHistory: [],
      outcomes: [],
      recurringTopics: new Map(),
      topicSequences: new Map(),
      temporalPatterns: [],
      eventPatterns: [],
      lastUpdated: Date.now(),
    };
    userProfiles.set(userId, profile);
  }
  return profile;
}

export function recordTopicDiscussion(
  userId: string,
  entry: Omit<TopicHistoryEntry, 'timestamp'>
): void {
  const profile = getOrCreateProfile(userId);
  const now = Date.now();

  profile.topicHistory.push({ ...entry, timestamp: now });
  if (profile.topicHistory.length > PREP_CONFIG.MAX_TOPIC_HISTORY) {
    profile.topicHistory = profile.topicHistory.slice(-PREP_CONFIG.MAX_TOPIC_HISTORY);
  }

  updateRecurringPattern(profile, entry.topic, entry);

  if (profile.topicHistory.length >= 2) {
    const prevTopic = profile.topicHistory[profile.topicHistory.length - 2].topic;
    const sequences = profile.topicSequences.get(prevTopic) ?? [];
    sequences.push(entry.topic);
    profile.topicSequences.set(prevTopic, sequences.length > 20 ? sequences.slice(-20) : sequences);
  }

  profile.lastUpdated = now;
  log.debug(
    {
      userId,
      topic: entry.topic,
      category: entry.category,
      intensity: entry.emotionalIntensity,
    },
    '📝 Recorded topic discussion'
  );
}

export function recordConversationNeed(
  userId: string,
  need: ConversationNeed,
  context?: string
): void {
  const profile = getOrCreateProfile(userId);
  const now = new Date();

  profile.needsHistory.push({
    timestamp: now.getTime(),
    dayOfWeek: now.getDay(),
    hourOfDay: now.getHours(),
    primaryNeed: need,
    context,
  });

  if (profile.needsHistory.length > PREP_CONFIG.MAX_TOPIC_HISTORY) {
    profile.needsHistory = profile.needsHistory.slice(-PREP_CONFIG.MAX_TOPIC_HISTORY);
  }

  profile.lastUpdated = now.getTime();
}

export function recordConversationOutcome(
  userId: string,
  outcome: Omit<ConversationOutcome, 'timestamp'>
): void {
  const profile = getOrCreateProfile(userId);
  profile.outcomes.push({ ...outcome, timestamp: Date.now() });
  if (profile.outcomes.length > PREP_CONFIG.MAX_OUTCOMES) {
    profile.outcomes = profile.outcomes.slice(-PREP_CONFIG.MAX_OUTCOMES);
  }

  const hitRate =
    outcome.predictedTopicsHit.length /
    Math.max(1, outcome.predictedTopicsHit.length + outcome.unexpectedTopics.length);

  log.debug(
    {
      userId,
      hitRate: hitRate.toFixed(2),
      topicsDiscussed: outcome.topicsDiscussed.length,
      satisfaction: outcome.satisfactionLevel.toFixed(2),
    },
    '📊 Recorded conversation outcome'
  );
  profile.lastUpdated = Date.now();
}

export function recordTemporalPattern(
  userId: string,
  pattern: Omit<TemporalPattern, 'confidence'>
): void {
  const profile = getOrCreateProfile(userId);
  const existingIdx = profile.temporalPatterns.findIndex(
    (p) =>
      p.dayOfWeek === pattern.dayOfWeek &&
      p.timeOfDay === pattern.timeOfDay &&
      p.weekOfMonth === pattern.weekOfMonth
  );

  if (existingIdx >= 0) {
    const existing = profile.temporalPatterns[existingIdx];
    existing.likelyTopics = [...new Set([...existing.likelyTopics, ...pattern.likelyTopics])];
    existing.likelyNeeds = [...new Set([...existing.likelyNeeds, ...pattern.likelyNeeds])];
    existing.confidence = Math.min(0.9, existing.confidence + 0.1);
  } else {
    profile.temporalPatterns.push({ ...pattern, confidence: 0.5 });
  }

  profile.lastUpdated = Date.now();
}

export function prepareForConversation(
  userId: string,
  context: {
    scheduledTime?: Date;
    knownTopic?: string;
    previousConversationEnd?: string;
    userMood?: string;
    externalEvents?: string[];
  } = {}
): ConversationPreparation {
  const profile = getOrCreateProfile(userId);
  const now = context.scheduledTime || new Date();

  const predictedTopics = predictTopics(profile, now, context);
  const predictedEmotionalState = predictEmotionalState(profile, now, context);
  const predictedNeeds = predictNeeds(profile, now, context);
  const suggestedOpening = generateOpening(predictedEmotionalState, predictedNeeds, context);
  const topicsToProactivelyRaise = identifyProactiveTopics(profile, predictedTopics, context);
  const warmupTopics = identifyWarmupTopics(profile);
  const topicsToAvoid = identifyTopicsToAvoid(profile);
  const relevantContext = gatherRelevantContext(profile, predictedTopics);
  const pacing = determinePacing(predictedEmotionalState, predictedNeeds);
  const overallConfidence = calculateOverallConfidence(profile, predictedTopics);

  const preparation: ConversationPreparation = {
    userId,
    generatedAt: now,
    predictedTopics,
    predictedEmotionalState,
    predictedNeeds,
    suggestedOpening,
    topicsToProactivelyRaise,
    warmupTopics,
    topicsToAvoid,
    relevantContext,
    pacing,
    overallConfidence,
  };

  log.info(
    {
      userId,
      topPredictedTopic: predictedTopics[0]?.topic,
      primaryNeed: predictedNeeds[0]?.need,
      emotionalState: predictedEmotionalState.primaryEmotion,
      confidence: overallConfidence.toFixed(2),
    },
    '🎯 Generated conversation preparation'
  );

  return preparation;
}

export function buildConversationPrepContext(userId: string): string {
  return formatConversationPrepContext(prepareForConversation(userId));
}

export const conversationPreparation = {
  recordTopicDiscussion,
  recordConversationNeed,
  recordConversationOutcome,
  recordTemporalPattern,
  prepareForConversation,
  buildConversationPrepContext,
};

export default conversationPreparation;
