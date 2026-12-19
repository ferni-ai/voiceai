/**
 * Shared types for Intelligent Music Transitions.
 */

import type { MusicCallbackPhrase } from '../music-memory-integration.js';
import type { MusicSessionContext } from '../music-session-context.js';

export type TransitionType =
  | 'silence'
  | 'presence'
  | 'gentle_return'
  | 'topic_callback'
  | 'celebration_close'
  | 'acknowledgment'
  | 'check_in'
  | 'invitation'
  | 'persona_specific'
  | 'dj_vibes';

export interface TransitionResult {
  /** Whether to speak at all */
  shouldSpeak: boolean;
  /** The phrase to say (if shouldSpeak is true) */
  phrase?: string;
  /** Why we chose this response */
  reasoning: string;
  /** How confident we are this is the right response (0-1) */
  confidence: number;
  /** The type of transition for logging/analytics */
  transitionType: TransitionType;
}

export interface TransitionInput {
  /** The music session context */
  musicContext: MusicSessionContext | null;
  /** Current persona ID */
  personaId: string;
  /** Current relationship stage (from intelligence system) */
  relationshipStage?: 'stranger' | 'acquaintance' | 'friend' | 'close_friend';
  /** Current time context */
  isLateNight?: boolean;
  isEarlyMorning?: boolean;
  /** User ID for per-user learning (optional) */
  userId?: string;
  /** Session ID for analytics (optional) */
  sessionId?: string;
  /** Enable enhanced features (analytics, learning, memory) */
  enableEnhancements?: boolean;
}

export interface EnhancedTransitionResult extends TransitionResult {
  /** Event ID for tracking engagement (if analytics enabled) */
  eventId?: string;
  /** Exploration rate for this decision (0-1, higher = more exploration) */
  explorationRate?: number;
  /** Music memory callback (if available and relevant) */
  musicCallback?: MusicCallbackPhrase;
  /** A/B test variant this user is in */
  experimentVariant?: string;
  /** Whether this was influenced by user learning */
  usedUserLearning: boolean;
}
