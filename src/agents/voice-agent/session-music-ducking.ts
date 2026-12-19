/**
 * Music and game audio ducking helpers for voice agent session state transitions.
 *
 * Handles fallback background-music ducking/unducking when the agent speaks or
 * stops speaking, and game-music ducking when the user speaks or finishes.
 *
 * @module voice-agent/session-music-ducking
 */

import { diag } from '../../services/diagnostic-logger.js';
import { fireAndForget } from '../../utils/safe-fire-and-forget.js';

/** Fallback ducking for background music when the agent starts speaking. */
export function duckMusicForAgentSpeech(
  sessionId: string,
  onDebugError: (error: unknown, message: string) => void
): void {
  import('../session/event-cleanup-registry.js')
    .then(async ({ isSessionCleaningUp }) => {
      if (isSessionCleaningUp(sessionId)) {
        diag.debug('Skipping music ducking - session is cleaning up');
        return null;
      }
      const { isMusicEnabled } = await import('../../config/environment.js');
      if (!isMusicEnabled()) return null;
      return import('../../audio/index.js');
    })
    .then((audioModule) => {
      if (!audioModule) return;
      const player = audioModule.getMusicPlayer();
      if (player.isPlaying()) {
        player.duck();
        diag.state('Ducked background music for agent speech (basic)');
      }
    })
    .catch((e) => onDebugError(String(e), 'Music ducking (non-critical)'));
}

/** Fallback unducking for background music after the agent stops speaking. */
export function unduckMusicAfterAgentSpeech(
  sessionId: string,
  onDebugError: (error: unknown, message: string) => void
): void {
  import('../session/event-cleanup-registry.js')
    .then(async ({ isSessionCleaningUp }) => {
      if (isSessionCleaningUp(sessionId)) {
        diag.debug('Skipping music unducking - session is cleaning up');
        return null;
      }
      const { isMusicEnabled } = await import('../../config/environment.js');
      if (!isMusicEnabled()) return null;
      return import('../../audio/index.js');
    })
    .then(async (audioModule) => {
      if (!audioModule) return;
      const { isSessionCleaningUp: recheck } = await import('../session/event-cleanup-registry.js');
      if (recheck(sessionId)) {
        diag.debug('Skipping music unducking - session cleanup started during import');
        return;
      }
      const player = audioModule.getMusicPlayer();
      if (player.getState().isDucked) {
        player.unduck();
        diag.state('Unducked background music after agent speech (basic)');
      }
    })
    .catch((e) => onDebugError(String(e), 'Music unducking (non-critical)'));
}

/** Lower music volume when the user speaks during an active game. */
export function duckGameMusicOnUserSpeak(): void {
  fireAndForget(async () => {
    const { isGameCurrentlyActive, duckForUserGuess, updateGameActivity } =
      await import('../../services/games/index.js');
    if (isGameCurrentlyActive()) {
      duckForUserGuess();
      updateGameActivity();
    }
  }, 'game-ducking-on-user-speak');
}

/** Restore game music volume after the user finishes speaking. */
export function unduckGameMusicOnUserFinish(): void {
  fireAndForget(async () => {
    const { isGameCurrentlyActive, unduckAfterGuess } =
      await import('../../services/games/index.js');
    if (isGameCurrentlyActive()) {
      unduckAfterGuess();
    }
  }, 'game-unduck-on-user-finish');
}
