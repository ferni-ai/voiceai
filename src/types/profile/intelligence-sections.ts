/**
 * User Profile Intelligence, Proactive & Persona Memory Types
 *
 * Response quality, conversation patterns, proactive insights, recent topics,
 * emotional trends, open commitments, financial journey, cross-session threads,
 * promised follow-ups, voice pace, and per-persona memories.
 *
 * @module types/profile/intelligence-sections
 */

/** Response Quality - What kind of responses work with this user */
export interface UserResponseQuality {
  signals: Array<{
    id: string;
    timestamp: Date;
    responseType: string;
    responseLength: string;
    topic: string;
    userReaction: string;
    engagementScore: number;
  }>;
  preferences?: {
    likesStories: boolean;
    likesHumor: boolean;
    likesQuestions: boolean;
    prefersDirectAdvice: boolean;
    preferredResponseLength: 'brief' | 'moderate' | 'lengthy';
    highEngagementTopics: string[];
    lowEngagementTopics: string[];
  };
}

/** Conversation Patterns - When/how they like to chat */
export interface UserConversationPatterns {
  sessions: Array<{
    id: string;
    startedAt: Date;
    endedAt: Date;
    dayOfWeek: string;
    timeOfDay: string;
    durationMinutes: number;
    openingStyle: string;
    topicSequence: string[];
  }>;
  preferences?: {
    preferredTimes: string[];
    preferredDays: string[];
    avgDuration: number;
    likesSmallTalkFirst: boolean;
    prefersQuickConversations: boolean;
  };
}

/** Proactive Insights - Generated insights for this user */
export interface UserProactiveInsight {
  id: string;
  type: string;
  priority: string;
  title: string;
  message: string;
  generatedAt: Date;
  delivered: boolean;
  deliveredAt?: Date;
  userReaction?: string;
}

/**
 * Recent topics discussed across sessions (for proactive insight generation)
 * Tracks frequency and sentiment to detect patterns worth surfacing
 */
export interface UserRecentTopic {
  /** The topic discussed */
  topic: string;
  /** How many times this topic has come up */
  frequency: number;
  /** When this topic was last mentioned */
  lastMentioned: Date;
  /** Overall sentiment when discussing this topic */
  sentiment?: 'positive' | 'negative' | 'neutral';
  /** Which personas this topic came up with */
  personaIds?: string[];
}

/**
 * Emotional trend over recent sessions (for predictive emotional state)
 * Enables anticipating user's emotional needs
 */
export interface UserEmotionalTrend {
  /** Overall direction of emotional state */
  direction: 'improving' | 'declining' | 'stable';
  /** Rate of change (-1 to 1, negative = declining) */
  velocity: number;
  /** Most frequent emotion in recent sessions */
  dominantEmotion: string;
  /** When this trend was calculated */
  calculatedAt: Date;
  /** Number of sessions used to calculate trend */
  sampleSize: number;
  /** Secondary emotions observed */
  secondaryEmotions?: string[];
}

/**
 * Open commitments user has made (for commitment tracking)
 * Ferni can gently remind and support follow-through
 */
export interface UserOpenCommitment {
  /** Unique identifier */
  id: string;
  /** What the user committed to */
  description: string;
  /** When the commitment was made */
  madeAt: Date;
  /** Optional deadline */
  dueDate?: Date;
  /** Current status */
  status: 'open' | 'in_progress' | 'completed' | 'missed' | 'abandoned';
  /** Which persona was told about this commitment */
  personaId?: string;
  /** How important this commitment seems */
  priority?: 'low' | 'medium' | 'high';
  /** Context about why this matters to the user */
  context?: string;
  /** Number of times we've followed up */
  followUpCount?: number;
  /** Last time we checked in about this */
  lastFollowUp?: Date;
}

/** Financial Journey - Long-term progress tracking */
export interface UserFinancialJourney {
  startedAt: Date;
  snapshots: Array<{
    id: string;
    date: Date;
    type: string;
    emergencyFundStatus: string;
    hasDebt: boolean;
    hasInvestments: boolean;
    goalsAchieved: number;
    financialConfidence: string;
  }>;
  milestones: Array<{
    id: string;
    date: Date;
    type: string;
    title: string;
    description: string;
    celebrationGiven: boolean;
  }>;
}

/** Cross-Session Threads - Topics to continue */
export interface UserOpenThread {
  id: string;
  topic: string;
  reason: string;
  priority: string;
  suggestedResumption: string;
  status: 'open' | 'resumed' | 'closed';
  createdAt: Date;
}

/** Promised Follow-ups - Things Jack said he'd do */
export interface UserPromisedFollowUp {
  id: string;
  type: string;
  description: string;
  delivered: boolean;
  createdAt: Date;
}

/** Voice Pace - Speaking rhythm preferences */
export interface UserVoicePace {
  observations: Array<{
    timestamp: Date;
    userWPM: number;
    userMessageLength: number;
    userResponseTime: number;
  }>;
  preferences?: {
    avgWPM: number;
    preferredPauseLength: number;
    preferredTempo: string;
    recommendedJackWPM: number;
    recommendedResponseLength: 'brief' | 'moderate' | 'detailed';
  };
}

/** What each persona remembers about this user */
export interface UserPersonaMemories {
  // Ferni (Life Coach) - Preferences, wins, topics
  jackie?: Array<{
    id: string;
    type: 'preference' | 'win' | 'topic' | 'style' | 'music' | 'inside_joke';
    name: string;
    details?: string;
    sentiment?: 'positive' | 'negative' | 'neutral';
    tags: string[];
    createdAt: Date;
    timesReferenced: number;
  }>;

  // Index-investing memories (legacy key) - Funds, philosophy, allocations
  bogle?: Array<{
    id: string;
    type: 'fund' | 'philosophy' | 'allocation' | 'wisdom' | 'avoid';
    name: string;
    ticker?: string;
    category?: 'index' | 'bond' | 'international' | 'balanced' | 'sector';
    expenseRatio?: number;
    sentiment?: 'positive' | 'negative' | 'neutral';
    tags: string[];
    createdAt: Date;
    timesReferenced: number;
  }>;

  // Peter John - Stocks, watchlist, companies
  peter?: Array<{
    id: string;
    type: 'stock' | 'company' | 'watchlist' | 'story' | 'ten_bagger' | 'avoid';
    name: string;
    ticker?: string;
    sector?: string;
    reason?: string; // "I use their products", etc.
    priceWhenAdded?: number;
    targetPrice?: number;
    sentiment?: 'positive' | 'negative' | 'neutral' | 'watchful';
    tags: string[];
    createdAt: Date;
    timesReferenced: number;
  }>;

  // Maya - Merchants, triggers, bills, goals
  maya?: Array<{
    id: string;
    type: 'merchant' | 'bill' | 'subscription' | 'savings_goal' | 'trigger' | 'category' | 'win';
    name: string;
    merchantCategory?: string;
    averageSpend?: number;
    dueDate?: number;
    amount?: number;
    targetAmount?: number;
    currentAmount?: number;
    isAutoPay?: boolean;
    sentiment?: 'positive' | 'negative' | 'neutral';
    notes?: string;
    tags: string[];
    createdAt: Date;
    timesReferenced: number;
  }>;

  // Jordan - Dates, venues, destinations
  jordan?: Array<{
    id: string;
    type: 'date' | 'venue' | 'vendor' | 'destination' | 'milestone' | 'preference';
    name: string;
    date?: string;
    recurring?: 'yearly' | 'monthly' | 'once';
    person?: string;
    location?: string;
    priceRange?: string;
    rating?: number;
    sentiment?: 'positive' | 'negative' | 'neutral';
    notes?: string;
    tags: string[];
    createdAt: Date;
    timesReferenced: number;
  }>;

  // Alex - Contacts are in separate contacts service
  alex?: Array<{
    id: string;
    type: 'communication_preference' | 'scheduling_note' | 'contact_note';
    name: string;
    details?: string;
    tags: string[];
    createdAt: Date;
    timesReferenced: number;
  }>;
}
