import { t } from '../../i18n/index.js';
import { GAMES } from './catalog.js';
import type { GameOption } from './types.js';

let gameRequestSeq = 0; // numbers each tap's requestId (unique in this page load)

export interface StartGameHost {
  getContainer: () => HTMLElement | null;
  hide: () => void;
  showStartCallPrompt: (game: GameOption) => void;
  showError: (message: string) => void;
  log: {
    info: (...args: unknown[]) => void;
    error: (...args: unknown[]) => void;
  };
}

export async function startGameSession(
  gameId: string,
  category: string | undefined,
  host: StartGameHost
): Promise<void> {
  const game = GAMES.find((g) => g.id === gameId);
  if (!game) return;

  host.log.info({ gameId, category }, '🎮 Starting game');

  const card = host.getContainer()?.querySelector(`[data-game="${gameId}"]`);
  if (card) {
    card.classList.add('game-card--loading');
  }

  try {
    const { connectionService } = await import('../../services/connection.service.js');
    const roomState = connectionService.getRoomState();
    const room = connectionService.getRoom();

    host.log.info(
      {
        isConnected: roomState.isConnected,
        hasRoom: !!room,
        hasLocalParticipant: !!room?.localParticipant,
      },
      '🎮 Connection state check'
    );

    if (!roomState.isConnected || !room?.localParticipant) {
      host.log.info({ gameId }, '🎮 Not connected - offering to start call and launch game');
      if (card) {
        card.classList.remove('game-card--loading');
      }
      host.showStartCallPrompt(game);
      return;
    }

    // The message type follows the category; reflection games are text games too
    const isTextGame =
      category === 'text' ||
      game.category === 'text' ||
      category === 'reflection' ||
      game.category === 'reflection';

    // Send game start request via data channel; the ack echoes requestId (agent-ack-handlers.ts)
    const requestId = `game-${Date.now().toString(36)}-${++gameRequestSeq}`;
    const message = JSON.stringify({
      type: isTextGame ? 'text_game_start_request' : 'game_start_request',
      gameType: gameId,
      gameCategory: game.category,
      requestId,
      timestamp: Date.now(),
    });

    host.log.info({ gameId, isTextGame, message }, '🎮 Sending game start request');

    await room.localParticipant.publishData(new TextEncoder().encode(message), { reliable: true });

    host.log.info({ gameId }, '🎮 Game start request sent successfully');

    const gameName = t(game.nameKey);
    // 🤲 Sidekick: Dispatch game started event for avatar sidekick
    document.dispatchEvent(
      new CustomEvent('ferni:game-started', {
        detail: {
          gameId,
          gameType: gameId,
          gameName,
          category: game.category,
          awaitsAck: true,
          requestId,
        },
      })
    );

    // 🤲 Sidekick: For reflection games, also dispatch meditation event
    if (game.category === 'reflection') {
      document.dispatchEvent(
        new CustomEvent('ferni:meditation-started', {
          detail: { gameId, gameName },
        })
      );
    }

    // Close the picker; "Starting..." waits for the agent's ack (agent-ack-handlers.ts)
    host.hide();
  } catch (error) {
    host.log.error({ error, gameId }, '🎮 Failed to start game');
    host.showError(t('gamePicker.startFailed'));

    if (card) {
      card.classList.remove('game-card--loading');
    }
  }
}
