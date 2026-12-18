/**
 * Data Message Handlers
 *
 * Thin public facade for incoming data messages from the voice agent.
 * Delegates domain processing to modular handlers under ./data-messages/.
 */

import type { ExpressionId } from '../config/expressions.generated.js';
import { handleBetterThanHumanSignal } from '../eq/bridge/index.js';
import type { BetterThanHumanSignal, BetterThanHumanSignalType } from '../eq/types.js';
import { t } from '../i18n/index.js';
import { handoffService } from '../services/index.js';
import type {
  CelebrationEvent,
  ConversationEndEvent,
  DataMessage,
  ExpressionUpdateEvent,
} from '../types/events.js';
import { crisisAffectAllows } from '../ui/face/crisis-face-hold.js';
import { handleConnectInviteMessage } from '../ui/connect-invite-chip.ui.js';
import * as luxoExpressions from '../ui/luxo-expressions.ui.js';
import { observeListenSignal } from './backchannel-signal.js';
import { observeCrisisSignal } from './crisis-face.js';
import {
  handleEngagementTrigger,
  processCelebration,
} from './data-messages/celebration-handlers.js';
import { dispatchGuardedMessage } from './data-messages/dispatch-guarded.js';
import { dispatchTypedMessage } from './data-messages/dispatch-typed.js';
import {
  handleEmotion,
  handleExpression,
  handleMood,
  processExpressionUpdate,
} from './data-messages/expression-handlers.js';
import { handleMusic } from './data-messages/music-handlers.js';
import { handleBreathingExercise } from './data-messages/prosody-handlers.js';
import {
  handleCameoUnlock,
  handleWrapUp,
  processConversationEnd,
} from './data-messages/session-handlers.js';
import { clearLastAgentResponse, getLastAgentResponse } from './data-messages/speech-handlers.js';
import type { DataMessageDeps } from './data-messages/types.js';
import { handleCrisisDetected, handleEmotionalIntervention } from './live-signal-handlers.js';

const handlerDeps: DataMessageDeps = {
  canPlayCelebrationHaptic: () => crisisAffectAllows('celebration'),
  setLuxoExpression: (expression: string, opts: { duration: number; hold: number }) => {
    luxoExpressions.setExpression(expression as ExpressionId, opts);
  },
  emitBthSignal: (signal: BetterThanHumanSignal) => {
    handleBetterThanHumanSignal(signal);
  },
  toBthSignalType: (signalType: string): BetterThanHumanSignalType =>
    signalType as BetterThanHumanSignalType,
  notices: {
    switchingLanguage: (language: string) => t('agentNotices.switchingLanguage', { language }),
    seeYou: () => t('agentNotices.seeYou'),
    callVoicemail: (name: string) => t('agentNotices.callVoicemail', { name }),
    callNoAnswer: (name: string) => t('agentNotices.callNoAnswer', { name }),
    callFailed: (name: string) => t('agentNotices.callFailed', { name }),
    callBack: (name: string) => t('agentNotices.callBack', { name }),
    followUp: (name: string) => t('agentNotices.followUp', { name }),
  },
  onLiveDistress: handleCrisisDetected,
  onLiveIntervention: handleEmotionalIntervention,
};

/** Handle a data message: every observer sees it, then the first handler that takes it. */
export function handleDataMessage(message: DataMessage): void {
  observeListenSignal(message); // avatar listen nods (ferni:listen-nods); observes, never consumes
  observeCrisisSignal(message); // crisis: calm faces only until the call ends; observes, never consumes
  void handoffService.processDataMessage(message); // handoff: async, fire and forget

  handleConnectInviteMessage(message); // in-call connect chip (#3331); observes, never consumes
  if (dispatchGuardedMessage(message, handlerDeps)) return;
  dispatchTypedMessage(message, handlerDeps);
}

/** Handle celebration events from the agent. */
export function handleCelebration(event: CelebrationEvent): void {
  processCelebration(event, handlerDeps.canPlayCelebrationHaptic);
}

/** Handle Luxo expression update events from the backend. */
export function handleExpressionUpdate(event: ExpressionUpdateEvent): void {
  processExpressionUpdate(event, handlerDeps.setLuxoExpression);
}

/** Handle conversation end events from the agent. */
export function handleConversationEnd(event: ConversationEndEvent): void {
  processConversationEnd(event, handlerDeps.notices.seeYou);
}

export {
  clearLastAgentResponse,
  getLastAgentResponse,
  handleBreathingExercise,
  handleCameoUnlock,
  handleEmotion,
  handleEngagementTrigger,
  handleExpression,
  handleMood,
  handleMusic,
  handleWrapUp,
};
