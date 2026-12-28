/**
 * BackgroundAudioPlayer mixer recovery helpers.
 *
 * Handles proactive mixer recreation after completed tracks and reactive
 * retry when LiveKit's internal AudioMixer closes between playouts.
 *
 * @module MusicPlayer/MixerRecovery
 */

import { createLogger } from '../../utils/safe-logger.js';
import { swapBackgroundPlayer } from '../background-player-swap.js';
import type { AudioPlayHandle, MusicPlayerRuntime, MusicTrack } from './types.js';

const log = createLogger({ module: 'MusicPlayer' });

export async function ensureFreshMixerIfDone(
  ctx: MusicPlayerRuntime,
  track: MusicTrack,
  audioPath: string
): Promise<boolean> {
  const activeRoom = ctx.getRoom();
  if (!activeRoom?.isConnected) return true;
  const prevHandle = ctx.getCurrentPlayHandle();
  if (prevHandle && !prevHandle.done()) return true;

  log.info(
    { track: track.name, hadPreviousHandle: !!prevHandle },
    '🎧 [MIXER-FIX] Previous track done - recreating BackgroundAudioPlayer for fresh mixer'
  );
  try {
    const fresh = await swapBackgroundPlayer(
      ctx.getBackgroundPlayer()!,
      () => ctx.createBackgroundPlayer(),
      { room: activeRoom, agentSession: ctx.getAgentSession() ?? undefined }
    );
    ctx.setBackgroundPlayer(fresh);
    return true;
  } catch (recreateError) {
    log.error(
      { error: String(recreateError), track: track.name },
      '🎧 [MIXER-FIX] Failed to recreate BackgroundAudioPlayer'
    );
    ctx.cleanupTempFile(audioPath);
    ctx.state.isPlaying = false;
    ctx.state.currentTrack = null;
    return false;
  }
}

/**
 * Invoke backgroundPlayer.play() with automatic mixer-closed recovery.
 * Returns the active play handle, or null on failure (cleaning up temp file & state).
 */
export async function startPlayWithMixerRecovery(
  ctx: MusicPlayerRuntime,
  audioPath: string,
  volume: number,
  track: MusicTrack,
  isAmbient: boolean,
  isCrossfade: boolean
): Promise<AudioPlayHandle | null> {
  const player = ctx.getBackgroundPlayer();
  if (!player) return null;

  const failPlayback = (): null => {
    ctx.cleanupTempFile(audioPath);
    ctx.state.isPlaying = false;
    ctx.state.currentTrack = null;
    if (isCrossfade) {
      ctx.events.emit('stateChange', 'stopped', track, isAmbient);
    }
    return null;
  };

  try {
    return player.play({ source: audioPath, volume }, false);
  } catch (playError) {
    const errorMsg = String(playError);
    const room = ctx.getRoom();

    if (errorMsg.includes('mixer') && errorMsg.includes('closed') && room?.isConnected) {
      log.info(
        { track: track.name, error: errorMsg },
        isCrossfade
          ? '🎧 [MIXER-FIX] Mixer closed during crossfade - recreating BackgroundAudioPlayer'
          : '🎧 [MIXER-FIX] Mixer closed after previous track - recreating BackgroundAudioPlayer'
      );

      try {
        const freshPlayer = await swapBackgroundPlayer(player, () => ctx.createBackgroundPlayer(), {
          room,
          agentSession: ctx.getAgentSession() ?? undefined,
        });
        ctx.setBackgroundPlayer(freshPlayer);
        const handle = freshPlayer.play({ source: audioPath, volume }, false);
        log.info(
          { track: track.name },
          isCrossfade
            ? '🎧 [MIXER-FIX] ✅ Crossfade: recreated player and started playback'
            : '🎧 [MIXER-FIX] ✅ Recreated player and started playback successfully'
        );
        return handle;
      } catch (retryError) {
        log.error(
          { error: String(retryError), track: track.name },
          isCrossfade
            ? '🎧 [MIXER-FIX] ❌ Crossfade failed even after recreating player'
            : '🎧 [MIXER-FIX] ❌ Failed even after recreating player'
        );
        return failPlayback();
      }
    }

    log.error(
      {
        error: errorMsg,
        track: track.name,
        sessionId: ctx.getSessionId(),
        roomIsConnected: room?.isConnected,
      },
      isCrossfade
        ? '🚨 [CRASH-FIX] backgroundPlayer.play() threw during crossfade - room likely disconnected'
        : '🚨 [CRASH-FIX] backgroundPlayer.play() threw - room likely disconnected mid-operation'
    );
    return failPlayback();
  }
}
