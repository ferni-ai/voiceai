import type { StoredMemory } from '../../../../../src/memory/unified-store/types.js';
import type { TurnContext, UserState } from '../../../../../src/intelligence/memory-intelligence/types.js';
import type { SurfacedMemoryRecord } from '../../../../../src/intelligence/memory-intelligence/learning/response-tracker.js';

export function createTestMemory(overrides: Partial<StoredMemory> = {}): StoredMemory {
  const now = new Date();
  return {
    id: 'mem-timing-1',
    userId: 'test-user',
    type: 'fact',
    content: 'User mentioned wanting to grow in their career',
    embedding: [],
    createdAt: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000),
    lastAccessedAt: now,
    updatedAt: now,
    accessCount: 1,
    emotionalWeight: 0.5,
    strength: 0.9,
    importance: 0.8,
    isProtected: false,
    isActiveCommitment: false,
    topics: ['career', 'goals'],
    personaIds: ['ferni'],
    peopleMentioned: [],
    metadata: {},
    storageLayer: 'memory',
    ...overrides,
  };
}

export const BASE_USER_STATE: UserState = {
  energy: 0.7,
  cognitiveLoad: 0.3,
  timeOfDay: 'afternoon',
  dayOfWeek: 3,
  isRushed: false,
  mood: 'neutral',
};

export function createTurnContext(overrides: {
  userText: string;
  crisisDetected: boolean;
  emotionalIntensity: number;
  turnCount: number;
  turnsSinceLastMemory: number;
  detectedTopics?: string[];
}): TurnContext {
  return {
    userId: 'test-user',
    userText: overrides.userText,
    crisisDetected: overrides.crisisDetected,
    turnCount: overrides.turnCount,
    persona: 'ferni',
    detectedTopics: overrides.detectedTopics,
    emotionalState: {
      primary: overrides.emotionalIntensity > 0.7 ? 'distressed' : 'neutral',
      intensity: overrides.emotionalIntensity,
      valence: overrides.emotionalIntensity > 0.7 ? -0.7 : 0.1,
      isVulnerable: overrides.emotionalIntensity > 0.7,
      trajectory: 'stable',
    },
    conversationContext: {
      recentMessages: [],
      topicsDiscussed: overrides.detectedTopics ?? [],
      trustLevel: 'established',
      turnsSinceLastMemory: overrides.turnsSinceLastMemory,
      memoriesSurfacedThisSession: [],
      sessionStartTime: new Date(),
    },
  };
}

export function createSampleSurfacedRecords(): SurfacedMemoryRecord[] {
  const now = new Date();
  return [
    {
      memoryId: 'mem-1',
      userId: 'test-user',
      sessionId: 'session-1',
      surfacedAt: now,
      trigger: 'topic_connection',
      style: 'warm_recall',
      persona: 'ferni',
      contextSnapshot: { turnCount: 5, emotionalIntensity: 0.4, topics: ['career'] },
      response: { type: 'engaged', intensity: 0.8, timestamp: now, turnsUntilResponse: 1 },
    },
  ];
}
