/**
 * Interactive Game Board, Feedback Prompt & Semantic Routing Handlers
 *
 * Bridges voice game board events, contextual feedback prompts, and dev panel routing observability.
 */

import type { DataMessage } from '../../types/events.js';
import { ferni } from '../../ui/better-than-human.ui.js';
import { ferniExpressions } from '../../ui/ferni-expressions.ui.js';
import { messageUI } from '../../ui/message.ui.js';
import { routingStatsUI, type SemanticRoutingData } from '../../ui/routing-stats.ui.js';
import { soundUI } from '../../ui/sound.ui.js';
import { createLogger } from '../../utils/logger.js';
import type {
  GameEndedEvent,
  GameStartedEvent,
  GameStateEvent,
  SemanticRoutingEvent,
} from './types.js';

const log = createLogger('DataMessageHandlers');

/**
 * Handle game started events to open the visual game board.
 */
export function handleGameStarted(event: GameStartedEvent): void {
  log.info('🎮 Game started!', {
    gameId: event.gameId,
    gameType: event.gameType,
    gameName: event.gameName,
  });

  soundUI.play('message');
  ferniExpressions.setExpression('excited', 400, 1500);

  document.dispatchEvent(
    new CustomEvent('ferni:game-started', {
      detail: {
        gameId: event.gameId,
        gameType: event.gameType,
        gameName: event.gameName,
      },
    })
  );
}

/**
 * Handle game state updates (moves, turns, scores).
 */
export function handleGameState(event: GameStateEvent): void {
  log.debug('🎮 Game state update', {
    gameType: event.gameType,
    status: event.status,
  });

  const gameState = {
    gameType: event.gameType,
    status: event.status,
    ...event.gameData,
  };

  document.dispatchEvent(
    new CustomEvent('ferni:game-state-update', {
      detail: gameState,
    })
  );

  if (event.status === 'completed') {
    ferni.playMicroExpression('delight_flash');
    ferniExpressions.setExpression('pleased', 400, 2000);
  }
}

/**
 * Handle game ended events to close the visual game board.
 */
export function handleGameEnded(event: GameEndedEvent): void {
  log.info('🎮 Game ended!', {
    gameType: event.gameType,
    result: event.result,
  });

  ferniExpressions.setExpression('happy', 400, 2000);

  document.dispatchEvent(
    new CustomEvent('ferni:game-ended', {
      detail: {
        gameType: event.gameType,
        result: event.result,
      },
    })
  );

  if (event.result) {
    messageUI.show(event.result, 'info', 4000);
  }
}

/**
 * Handle contextual feedback prompts from the backend.
 */
export function handleFeedbackPrompt(message: DataMessage): void {
  const record = message as Record<string, unknown>;
  log.info('📊 Feedback prompt received', {
    feedbackId: record['feedbackId'],
    trigger: record['trigger'],
  });

  window.dispatchEvent(
    new CustomEvent('ferni:data-message', {
      detail: message,
    })
  );
}

/**
 * Handle semantic routing events for dev panel observability.
 */
export function handleSemanticRouting(event: SemanticRoutingEvent): void {
  log.debug('Semantic routing event received', {
    toolId: event.toolId,
    confidence: event.confidence,
    bypassedLlm: event.bypassed_llm,
    routingPath: event.routing_path,
  });

  routingStatsUI.handleRoutingData({
    toolId: event.toolId,
    confidence: event.confidence,
    bypassed_llm: event.bypassed_llm,
    routing_path: event.routing_path as SemanticRoutingData['routing_path'],
  });
}
