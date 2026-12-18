/**
 * Shared Data Message Types & Handler Dependencies
 *
 * Internal event shapes and dependency contracts for data message handler modules.
 */

import type { BetterThanHumanSignal, BetterThanHumanSignalType } from '../../eq/index.js';
import type { DataMessage } from '../../types/events.js';
import type { CallFollowUp } from '../call-follow-up.js';

export interface AgentNoticeFormatters {
  readonly switchingLanguage: (language: string) => string;
  readonly seeYou: () => string;
  readonly callVoicemail: (name: string) => string;
  readonly callNoAnswer: (name: string) => string;
  readonly callFailed: (name: string) => string;
  readonly callBack: (name: string) => string;
  readonly followUp: (name: string) => string;
}

export interface DataMessageDeps {
  readonly canPlayCelebrationHaptic: () => boolean;
  readonly setLuxoExpression: (
    expression: string,
    opts: { duration: number; hold: number }
  ) => void;
  readonly emitBthSignal: (signal: BetterThanHumanSignal) => void;
  readonly toBthSignalType: (signalType: string) => BetterThanHumanSignalType;
  readonly notices: AgentNoticeFormatters;
  readonly onLiveDistress: (message: DataMessage) => void;
  readonly onLiveIntervention: (message: DataMessage) => void;
}

export interface PartialSpeechEvent extends DataMessage {
  type: 'partial_transcript';
  text: string;
  isFinal: boolean;
}

export interface VoiceProsodyEvent extends DataMessage {
  type: 'voice_prosody';
  stressLevel: number;
  anxietyMarkers: boolean;
  valence: number;
  arousal: number;
  dominance: number;
  pitchVariance?: number;
  pauseDuration?: number;
  speechRate?: number;
  voiceQuality?: number;
  breathiness?: number;
}

export interface BreathSyncEvent extends DataMessage {
  type: 'breath_sync';
  syncQuality: number;
  pacing: number;
  hasBreathMarkers: boolean;
  adjustedBreaks: number;
}

export type HumanizationSignalType =
  | 'concern_detected'
  | 'voice_state_detected'
  | 'emotional_trajectory'
  | 'vulnerability'
  | 'breakthrough'
  | 'high_engagement'
  | 'disengagement'
  | 'emotional_bond_deepen'
  | 'protective_instinct'
  | 'spontaneous_delight'
  | 'inside_joke_callback'
  | 'superhuman_observation'
  | 'visible_vulnerability'
  | 'temporal_insight'
  | 'meta_relationship_moment'
  | 'somatic_presence'
  | 'anticipatory_presence'
  | 'silence_analyzed';

export interface HumanizationSignalEvent extends DataMessage {
  type: 'humanization_signal';
  signalType: HumanizationSignalType;
  intensity?: number;
  concernLevel?: 'none' | 'mild' | 'moderate' | 'elevated' | 'crisis';
  concernType?: string;
  voiceState?: string;
  emotionalTrajectory?: 'de_escalating' | 'escalating' | 'volatile';
  mismatchType?: string;
  timestamp: number;
  bondType?: string;
  bondLevel?: number;
  trigger?: string;
  memoryReference?: string;
  observationType?: string;
  observationContent?: string;
  vulnerabilityType?: string;
  timeSpan?: string;
  relationshipContext?: string;
  somaticType?: 'breathing' | 'settling' | 'grounding' | 'pause';
  timeContext?: 'late_night' | 'early_morning' | 'weekend' | 'monday' | 'evening';
  silenceType?:
    | 'processing'
    | 'emotional'
    | 'resistant'
    | 'confused'
    | 'reflective'
    | 'contemplative'
    | 'disconnection'
    | 'unknown';
  silenceDurationMs?: number;
  suggestedBehavior?: string;
}

export interface QualityMetricsEvent extends DataMessage {
  type: 'qualityMetrics';
  qualityMetrics?: {
    averageDepth?: number;
    engagementTrend?: number;
    emotionalRange?: number;
    turnsSinceDeepMoment?: number;
  };
}

export interface PersonalitySignalsEvent extends DataMessage {
  type: 'personalitySignals';
  personalityContext?: unknown;
}

export interface AnticipationSignalEvent extends DataMessage {
  type: 'anticipation_signal';
  intent: string;
  intentConfidence: number;
  emotionTrajectory: 'rising' | 'falling' | 'stable' | 'volatile';
  predictedEmotion: string;
  emotionConfidence: number;
  urgency: 'high' | 'normal' | 'low';
  timestamp: number;
}

export interface SpeechStateEvent extends DataMessage {
  type: 'speech_state';
  innerType: 'speech_start' | 'speech_pause' | 'speech_end' | 'breath_detected';
  durationMs?: number;
  pauseType?: 'breath' | 'thinking' | 'emphasis' | 'hesitation';
  nodType?: 'micro' | 'subtle' | 'visible';
  breathRate?: number;
  speechRateWPM?: number;
  emotion?: string;
  timestamp: number;
}

export interface LaughterDetectedEvent extends DataMessage {
  type: 'laughter_detected';
  laughType: 'chuckle' | 'giggle' | 'laugh' | 'hearty' | 'nervous' | 'polite' | 'unknown';
  socialFunction: 'amusement' | 'relief' | 'affiliation' | 'nervous' | 'polite' | 'unknown';
  confidence: number;
  suggestedResponse: 'join' | 'acknowledge' | 'smile' | 'wait' | 'none';
  timestamp: number;
}

export interface CinematicExperienceEvent extends DataMessage {
  type: 'cinematic_experience';
  experience: 'winter-solstice' | 'new-year';
  context?: {
    userName?: string;
    conversationsThisYear?: number;
    daysSinceFirstChat?: number;
    relationshipStage?: string;
    topTopics?: string[];
    unlockedTeamMembers?: string[];
  };
}

export interface SetLanguageMessage extends DataMessage {
  readonly type: 'set_language';
  readonly language: string;
  readonly timestamp: number;
}

export interface CameoUnlockMessage extends DataMessage {
  readonly type: 'cameo_unlock';
  readonly memberId: string;
  readonly displayName: string;
  readonly role: string;
  readonly spokenIntro: string;
  readonly timestamp: number;
}

export interface OutboundCallCompleteEvent extends DataMessage, CallFollowUp {
  type: 'on_behalf_call_complete';
  callId: string;
  contactName: string;
  status: 'completed' | 'voicemail' | 'no_answer' | 'busy' | 'failed';
  objectiveAchieved: boolean;
  outcome: string;
  actionItems?: string[];
  timestamp: number;
}

export interface BackgroundResultCompleteEvent extends DataMessage {
  type: 'background_result_complete';
  resultId: string;
  resultType:
    | 'on_behalf_call'
    | 'research_complete'
    | 'reservation_made'
    | 'follow_up_sent'
    | 'reminder_triggered'
    | 'commitment_check'
    | 'calendar_update'
    | 'contact_updated'
    | 'email_sent'
    | 'task_completed';
  summary: string;
  status: 'success' | 'partial_success' | 'failed' | 'requires_action' | 'pending';
  priority: 'urgent' | 'high' | 'normal' | 'low';
  contactName?: string;
  requiresCallback?: boolean;
  actionItems?: string[];
  timestamp: number;
}

export interface GameStartedEvent extends DataMessage {
  type: 'game_started';
  gameId: string;
  gameType: string;
  gameName: string;
  timestamp: number;
}

export interface GameStateEvent extends DataMessage {
  type: 'game_state';
  gameType: string;
  status: 'active' | 'completed' | 'abandoned';
  gameData: Record<string, unknown>;
  timestamp: number;
}

export interface GameEndedEvent extends DataMessage {
  type: 'game_ended';
  gameType: string;
  result?: string;
  timestamp: number;
}

export interface SemanticRoutingEvent extends DataMessage {
  type: 'semantic_routing';
  toolId?: string;
  confidence?: number;
  bypassed_llm?: boolean;
  routing_path?: string;
}

export interface PendingActionEvent extends DataMessage {
  type: 'pending_action';
  action: {
    id: string;
    actionType: string;
    category: string;
    title: string;
    summary: string;
    details: string[];
    canUndo: boolean;
    estimatedCost?: number;
    affectedParties?: string[];
    expiresAt: string;
  };
}

export interface ActionResolvedEvent extends DataMessage {
  type: 'action_resolved';
  actionId: string;
  status: 'approved' | 'rejected' | 'expired' | 'executed';
}
