/**
 * Guarded Data Message Dispatch
 *
 * Routes messages handled by service processors and type-guard predicates before switch dispatch.
 */

import { behaviorSignalService } from '../../services/behavior-signal.service.js';
import { cameoService } from '../../services/cameo.service.js';
import { humanizationBridge } from '../../services/humanization-bridge.service.js';
import { engagementService, moodService } from '../../services/index.js';
import { handleVoiceEventDataMessage } from '../../services/voice-events.service.js';
import {
  isCelebrationMessage,
  isConversationEndMessage,
  isEmotionMessage,
  isEngagementTriggerMessage,
  isExpressionMessage,
  isExpressionUpdateMessage,
  isMoodMessage,
  isMusicMessage,
  isWrapUpMessage,
  normalizeMusicMessage,
  type DataMessage,
} from '../../types/events.js';
import { createLogger } from '../../utils/logger.js';
import { handleAgentAckMessage } from '../agent-ack-handlers.js';
import { routeConversationContinue } from '../conversation-continue.js';
import { routeExpressionMessage } from '../expression-routes.js';
import { routeGroupDataMessage } from '../group-data-loader.js';
import { handleMomentMessage } from '../moment-messages.js';
import {
  handleEngagementTrigger,
  handleProactiveOutreach,
  isProactiveOutreachMessage,
  processCelebration,
} from './celebration-handlers.js';
import {
  handleEmotion,
  handleExpression,
  handleMood,
  processExpressionUpdate,
} from './expression-handlers.js';
import { handleMusic } from './music-handlers.js';
import { handleWrapUp, processConversationEnd } from './session-handlers.js';
import type { DataMessageDeps } from './types.js';

const log = createLogger('DataMessageHandlers');

function dispatchMusicIfMatched(message: DataMessage): boolean {
  if ((message as { type?: string }).type === 'music_state') {
    log.info('🎧 [FRONTEND] Received music_state message', {
      rawMessage: JSON.stringify(message).slice(0, 500),
    });
  }
  if (!isMusicMessage(message)) return false;

  log.info('🎧 [FRONTEND] isMusicMessage passed, normalizing...');
  const normalizedMusic = normalizeMusicMessage(message);
  log.info('🎧 [FRONTEND] Normalized music message', {
    hasNormalized: !!normalizedMusic,
    state: normalizedMusic?.state,
    trackName: normalizedMusic?.trackName,
  });
  if (!normalizedMusic) return false;
  handleMusic(normalizedMusic);
  return true;
}

/**
 * Run service routers and type-guarded handlers; returns true if the message was consumed.
 */
export function dispatchGuardedMessage(message: DataMessage, deps: DataMessageDeps): boolean {
  if (cameoService.processDataMessage(message)) {
    log.info('🎬 Cameo message processed:', { type: (message as { type?: string }).type });
    return true;
  }
  if (routeGroupDataMessage(message)) return true;
  if (routeExpressionMessage(message)) return true;
  if (humanizationBridge.processMessage(message) || handleAgentAckMessage(message)) return true;
  if (handleMomentMessage(message)) return true;

  if (behaviorSignalService.isBehaviorSignalMessage(message)) {
    behaviorSignalService.processBehaviorSignal(message);
    return true;
  }
  if (moodService.isMoodUpdate(message)) {
    moodService.processMoodUpdate(message);
    return true;
  }
  if (isCelebrationMessage(message)) {
    processCelebration(message, deps.canPlayCelebrationHaptic);
    return true;
  }
  if (isEmotionMessage(message)) {
    handleEmotion(message);
    return true;
  }
  if (isExpressionMessage(message)) {
    handleExpression(message);
    return true;
  }
  if (isExpressionUpdateMessage(message)) {
    processExpressionUpdate(message, deps.setLuxoExpression);
    return true;
  }
  if (isMoodMessage(message)) {
    handleMood(message);
    return true;
  }
  if (dispatchMusicIfMatched(message)) return true;
  if (engagementService.handleDataMessage(message)) return true;

  const voiceEvent = {
    type: (message as { type?: string }).type,
    data: (message as { data?: unknown }).data ?? message,
    timestamp: (message as { timestamp?: string }).timestamp,
  };
  if (handleVoiceEventDataMessage(voiceEvent)) return true;

  if (isEngagementTriggerMessage(message)) {
    handleEngagementTrigger(message);
    return true;
  }
  if (isProactiveOutreachMessage(message)) {
    handleProactiveOutreach(message);
    return true;
  }
  if (isWrapUpMessage(message)) {
    handleWrapUp(message);
    return true;
  }
  if (isConversationEndMessage(message)) {
    processConversationEnd(message, deps.notices.seeYou);
    return true;
  }
  return routeConversationContinue(message);
}
