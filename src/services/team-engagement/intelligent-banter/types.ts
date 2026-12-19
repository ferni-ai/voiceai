/**
 * Shared types for the Intelligent Banter service.
 */

export interface BanterContext {
  /** Current conversation topic if detected */
  currentTopic?: string;
  /** User's detected emotional state */
  userEmotion?: 'positive' | 'neutral' | 'negative' | 'stressed' | 'excited';
  /** Number of handoffs in this session (use for brevity) */
  handoffCountThisSession?: number;
  /** Is this a first-time user? */
  isFirstTimeUser?: boolean;
  /** Time of day */
  timeOfDay?: 'morning' | 'afternoon' | 'evening' | 'night';
  /** User's name if known */
  userName?: string;
  /** Reason for handoff if known */
  handoffReason?: string;
  /** Total sessions with this user (relationship depth) */
  totalSessions?: number;
  /** Relationship stage */
  relationshipStage?: 'new' | 'building' | 'established' | 'deep';
}

export interface IntelligentBanterResult {
  /** Banter for departing persona (soft open) */
  softOpenBanter: string;
  /** Banter for arriving persona */
  arrivingBanter: string;
  /** Whether intelligent banter was used (vs fallback) */
  wasIntelligent: boolean;
  /** Debug info about what context was used */
  contextUsed?: {
    topic?: string;
    emotion?: string;
    timeOfDay?: string;
    relationshipDepth?: string;
    handoffReason?: string;
  };
}

export interface LLMBanterInstructions {
  /** Instructions for generateReply() */
  instructions: string;
  /** Whether to allow interruptions */
  allowInterruptions: boolean;
  /** Fallback text if LLM generation fails or times out */
  fallback: string;
  /** Type of banter */
  type: 'soft_open' | 'arriving';
}

export interface TimeEnergyProfile {
  greeting: string;
  energy: 'high' | 'medium' | 'low';
  style: 'bright' | 'steady' | 'calm' | 'gentle';
}

export interface RelationshipProfile {
  warmth: 'formal' | 'friendly' | 'warm' | 'intimate';
  canUseNicknames: boolean;
  callbacks: boolean;
}

export interface PersonaBanterTrait {
  style: string;
  topicPhrases: Record<string, string>;
  emotionModifiers: Record<string, string>;
  timeModifiers: Record<string, string>;
  relationshipWarmth: Record<string, string>;
  reasonPhrases: Record<string, string>;
}
