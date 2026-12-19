/**
 * DJ-style crossfade transition engine.
 *
 * Pre-downloads the incoming track while notifying `'changing'` so the agent
 * can deliver a short DJ transition phrase before swapping playback handles.
 *
 * @module MusicPlayer/CrossfadeEngine
 */

import { createLogger } from '../../utils/safe-logger.js';
import { startPlayWithMixerRecovery } from './mixer-recovery.js';
import { scheduleTrackLifecycle } from './track-timers.js';
import type { MusicPlayerRuntime, MusicTrack } from './types.js';

const log = createLogger({ module: 'MusicPlayer' });

/** DJ-style crossfade to a new track while pre-downloading it. */
export async function executeCrossfadeTo(
  ctx: MusicPlayerRuntime,
  url: string,
  track: MusicTrack,
  isAmbient = false
): Promise<{ success: boolean; previousTrack: MusicTrack | null }> {
  if (ctx.getIsDisposed()) {
    log.warn(
      { track: track.name, sessionId: ctx.getSessionId() },
      '🚨 [RACE-FIX] Cannot crossfade - player is disposed (mixer closed)'
    );
    return { success: false, previousTrack: ctx.state.currentTrack };
  }

  const room = ctx.getRoom();
  if (room && !room.isConnected) {
    log.error(
      {
        timestamp: new Date().toISOString(),
        track: track.name,
        sessionId: ctx.getSessionId(),
        roomIsConnected: room.isConnected,
      },
      '🚨 [CRASH-FIX] Cannot crossfade - LiveKit room is disconnected! Aborting.'
    );
    return { success: false, previousTrack: ctx.state.currentTrack };
  }

  if (ctx.state.isChangingTrack) {
    log.warn(
      { currentTrack: ctx.state.currentTrack?.name, requestedTrack: track.name },
      '🎧 Crossfade already in progress - rejecting concurrent request'
    );
    return { success: false, previousTrack: ctx.state.currentTrack };
  }

  const previousTrack = ctx.state.currentTrack;
  const previousAudioPath = ctx.getCurrentAudioPath();
  if (!ctx.state.isPlaying || !previousTrack) {
    const success = await ctx.playFromUrl(url, track, isAmbient);
    return { success, previousTrack: null };
  }

  ctx.state.isChangingTrack = true;
  ctx.notifyStateChange('changing');
  log.info(
    { fromTrack: previousTrack.name, toTrack: track.name },
    '🎧 DJ crossfade starting - agent should speak transition phrase'
  );

  const downloadResult = await ctx.downloadAudio(url, track.name, track.duration);
  if (!downloadResult) {
    log.error('Failed to download new track for crossfade - keeping current playback');
    ctx.state.isChangingTrack = false;
    log.warn(
      { fromTrack: previousTrack.name, toTrack: track.name },
      '🎧 Crossfade download failed - keeping current track'
    );
    return { success: false, previousTrack };
  }

  await new Promise<void>((resolve) => {
    setTimeout(resolve, 500);
  });

  const currentHandle = ctx.getCurrentPlayHandle();
  if (currentHandle && !currentHandle.done()) currentHandle.stop();

  const { path: audioPath, actualDurationMs } = downloadResult;
  ctx.state.currentTrack = track;
  ctx.state.isPlaying = true;
  ctx.state.isAmbientMode = isAmbient;
  ctx.state.isChangingTrack = false;
  ctx.setCurrentAudioPath(audioPath);

  const volume = ctx.state.isDucked ? ctx.state.duckingVolume : ctx.state.volume;
  if (ctx.getIsDisposed() || !ctx.getBackgroundPlayer()) {
    log.warn(
      {
        track: track.name,
        isDisposed: ctx.getIsDisposed(),
        hasPlayer: !!ctx.getBackgroundPlayer(),
      },
      '🚨 [RACE-FIX] Aborting crossfade - player disposed or not initialized'
    );
    ctx.cleanupTempFile(audioPath);
    ctx.state.isPlaying = false;
    ctx.state.currentTrack = null;
    ctx.events.emit('stateChange', 'stopped', track, isAmbient);
    return { success: false, previousTrack };
  }

  const handle = await startPlayWithMixerRecovery(ctx, audioPath, volume, track, isAmbient, true);
  if (!handle) return { success: false, previousTrack };
  ctx.setCurrentPlayHandle(handle);

  if (previousAudioPath && previousAudioPath !== audioPath) {
    ctx.cleanupTempFile(previousAudioPath);
  }

  log.info(
    { track: track.name, artist: track.artist, volume, isAmbient },
    '🎧 Crossfade complete - new track playing!'
  );
  ctx.notifyStateChange('playing');
  if (!isAmbient) ctx.addToSessionHistory(track, true);

  scheduleTrackLifecycle(ctx, { track, audioPath, actualDurationMs, context: 'crossfade' });
  return { success: true, previousTrack };
}
