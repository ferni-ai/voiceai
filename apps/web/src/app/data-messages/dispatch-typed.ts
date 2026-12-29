/**
 * Typed Data Message Dispatch
 *
 * Routes remaining data messages by their discriminant `message.type`.
 */

import type { DataMessage, EngagementDataEvent } from '../../types/events.js';
import { messageUI } from '../../ui/message.ui.js';
import { showSpeakerCheck } from '../../ui/speaker-change-indicator.ui.js';
import { createLogger } from '../../utils/logger.js';
import {
  handleAvatarCue,
  handleTrustSignal,
  type AvatarCueEvent,
  type TrustSignalEvent,
} from '../live-signal-handlers.js';
import { handleCinematicExperience, handleEngagementData } from './celebration-handlers.js';
import {
  handleHumanizationSignal,
  handlePersonalitySignals,
  handleQualityMetrics,
} from './humanization-handlers.js';
import {
  handleFeedbackPrompt,
  handleGameEnded,
  handleGameStarted,
  handleGameState,
  handleSemanticRouting,
} from './interactive-handlers.js';
import {
  handleAnticipationSignal,
  handleLaughterDetected,
  handleSpeechState,
} from './listening-handlers.js';
import {
  handleBreathingExercise,
  handleBreathSync,
  handleVoiceBiomarkers,
  handleVoiceProsody,
} from './prosody-handlers.js';
import { handleCameoUnlock, handleSetLanguage } from './session-handlers.js';
import {
  handleAgentUtterance,
  handleInsightMessage,
  handlePartialSpeech,
  handleTopicMessage,
  handleUserUtterance,
} from './speech-handlers.js';
import {
  handleActionResolved,
  handleBackgroundResultComplete,
  handleOutboundCallComplete,
  handlePendingAction,
} from './task-handlers.js';
import type {
  ActionResolvedEvent,
  AnticipationSignalEvent,
  BackgroundResultCompleteEvent,
  BreathSyncEvent,
  CameoUnlockMessage,
  CinematicExperienceEvent,
  DataMessageDeps,
  GameEndedEvent,
  GameStartedEvent,
  GameStateEvent,
  HumanizationSignalEvent,
  LaughterDetectedEvent,
  OutboundCallCompleteEvent,
  PartialSpeechEvent,
  PendingActionEvent,
  PersonalitySignalsEvent,
  QualityMetricsEvent,
  SemanticRoutingEvent,
  SetLanguageMessage,
  SpeechStateEvent,
  VoiceProsodyEvent,
} from './types.js';

const log = createLogger('DataMessageHandlers');

function dispatchActionSafely(label: string, run: () => void): void {
  try {
    run();
  } catch (err) {
    log.error({ error: String(err) }, label);
  }
}

/**
 * Route remaining data messages by their discriminant `message.type`.
 */
export function dispatchTypedMessage(message: DataMessage, deps: DataMessageDeps): void {
  switch (message.type) {
    case 'speaker_changed':
      showSpeakerCheck();
      break;
    case 'status':
      if (typeof message['text'] === 'string') messageUI.show(message['text'], 'info');
      break;
    case 'set_language':
      void handleSetLanguage(message as SetLanguageMessage, deps.notices.switchingLanguage);
      break;
    case 'cameo_unlock':
      handleCameoUnlock(message as CameoUnlockMessage);
      break;
    case 'transcript':
    case 'agent_transcript':
      handleAgentUtterance(message);
      break;
    case 'user_transcript':
      handleUserUtterance(message);
      break;
    case 'insight':
    case 'memory':
      handleInsightMessage(message);
      break;
    case 'topic':
      handleTopicMessage(message);
      break;
    case 'voice_prosody':
      handleVoiceProsody(message as VoiceProsodyEvent);
      break;
    case 'partial_transcript':
      handlePartialSpeech(message as PartialSpeechEvent);
      break;
    case 'avatar_cue':
      handleAvatarCue(message as AvatarCueEvent);
      break;
    case 'trust_signal':
      handleTrustSignal(message as TrustSignalEvent);
      break;
    case 'vision_ready': // Ferni can see what they show on this call (ui/show-ferni)
      document.dispatchEvent(new CustomEvent('ferni:vision-ready'));
      break;
    case 'crisis_detected':
      deps.onLiveDistress(message);
      break;
    case 'emotional_intervention':
      deps.onLiveIntervention(message);
      break;
    case 'breath_sync':
      handleBreathSync(message as BreathSyncEvent);
      break;
    case 'breathing_exercise':
      handleBreathingExercise(message);
      break;
    case 'cinematic_experience':
      handleCinematicExperience(message as CinematicExperienceEvent);
      break;
    case 'humanization_signal':
      handleHumanizationSignal(message as HumanizationSignalEvent, deps);
      break;
    case 'speech_state':
      handleSpeechState(message as SpeechStateEvent);
      break;
    case 'anticipation_signal':
      handleAnticipationSignal(message as AnticipationSignalEvent);
      break;
    case 'laughter_detected':
      handleLaughterDetected(message as LaughterDetectedEvent);
      break;
    case 'qualityMetrics':
      handleQualityMetrics(message as QualityMetricsEvent);
      break;
    case 'personalitySignals':
      handlePersonalitySignals(message as PersonalitySignalsEvent, deps);
      break;
    case 'semantic_routing':
      handleSemanticRouting(message as SemanticRoutingEvent);
      break;
    case 'on_behalf_call_complete':
      handleOutboundCallComplete(message as OutboundCallCompleteEvent, deps.notices);
      break;
    case 'game_started':
      handleGameStarted(message as GameStartedEvent);
      break;
    case 'game_state':
      handleGameState(message as GameStateEvent);
      break;
    case 'game_ended':
      handleGameEnded(message as GameEndedEvent);
      break;
    case 'background_result_complete':
      handleBackgroundResultComplete(
        message as BackgroundResultCompleteEvent,
        deps.notices.followUp
      );
      break;
    case 'feedback_prompt':
      handleFeedbackPrompt(message);
      break;
    case 'pending_action':
      dispatchActionSafely('🎯 Failed to handle pending action', () =>
        handlePendingAction(message as PendingActionEvent)
      );
      break;
    case 'action_resolved':
      dispatchActionSafely('🎯 Failed to handle action resolved', () =>
        handleActionResolved(message as ActionResolvedEvent)
      );
      break;
    case 'engagement_data':
      handleEngagementData(message as EngagementDataEvent);
      break;
    case 'voice_biomarkers':
      handleVoiceBiomarkers(message, deps.emitBthSignal);
      break;
    default:
  }
}
