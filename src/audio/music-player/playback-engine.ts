/**
 * Playback execution engine for `CallMusicPlayer.playFromUrl`.
 *
 * @module MusicPlayer/PlaybackEngine
 */

import { createLogger } from '../../utils/safe-logger.js';
import { ensureFreshMixerIfDone, startPlayWithMixerRecovery } from './mixer-recovery.js';
import { scheduleTrackLifecycle } from './track-timers.js';
import type { MusicPlayerRuntime, MusicTrack } from './types.js';

const log = createLogger({ module: 'MusicPlayer' });

function clearPreviousPlaybackForPlay(ctx: MusicPlayerRuntime, track: MusicTrack): void {
  const currentHandle = ctx.getCurrentPlayHandle();
  const handleDone = currentHandle ? currentHandle.done() : true;

  if (currentHandle && !handleDone) {
    log.info(
      { track: track.name, wasExplicitlyStoppedBefore: ctx.state.wasExplicitlyStopped },
      '🎵 [PLAY-TRACE] Step 1: Stopping active playback before starting new track'
    );
    ctx.stop(true);
    log.info(
      { track: track.name },
      '🎵 [PLAY-TRACE] Step 2: Active playback stopped (queue preserved)'
    );
    return;
  }

  log.info(
    {
      track: track.name,
      previousTrack: ctx.state.currentTrack?.name,
      handleDone,
      hasHandle: !!currentHandle,
    },
    '🎵 [PLAY-TRACE] Step 1: Previous track handle already done - clearing state without stop() to preserve mixer'
  );
  ctx.setCurrentPlayHandle(null);
  ctx.state.isPlaying = false;
  ctx.state.currentTrack = null;
  ctx.state.isAmbientMode = false;
  ctx.setCurrentAudioPath(null);
  ctx.clearTrackTimers();
  log.info(
    { track: track.name },
    '🎵 [PLAY-TRACE] Step 2: State cleared (mixer preserved for next track)'
  );
}

function canStartPlayback(ctx: MusicPlayerRuntime, track: MusicTrack): boolean {
  if (ctx.getIsDisposed()) {
    log.warn(
      { track: track.name, sessionId: ctx.getSessionId() },
      '🚨 [RACE-FIX] Cannot play music - player is disposed (mixer closed)'
    );
    return false;
  }
  const room = ctx.getRoom();
  if (!ctx.state.isInitialized || !ctx.getBackgroundPlayer()) {
    log.error(
      {
        timestamp: new Date().toISOString(),
        track: track.name,
        isInitialized: ctx.state.isInitialized,
        hasBackgroundPlayer: !!ctx.getBackgroundPlayer(),
        sessionId: ctx.getSessionId(),
        hasRoom: !!room,
        hasAgentSession: !!ctx.getAgentSession(),
        stack: new Error().stack?.split('\n').slice(1, 6).join(' <- '),
      },
      '🚨 [DIAG] Cannot play music - player not initialized! Was dispose() called? Check logs for "dispose() CALLED"'
    );
    return false;
  }
  if (room && !room.isConnected) {
    log.error(
      {
        timestamp: new Date().toISOString(),
        track: track.name,
        sessionId: ctx.getSessionId(),
        roomIsConnected: room.isConnected,
      },
      '🚨 [CRASH-FIX] Cannot play music - LiveKit room is disconnected! Aborting to prevent crash.'
    );
    return false;
  }
  return true;
}

/** Play a track from URL (downloads, optionally recreates closed mixer, schedules timers). */
export async function executePlayFromUrl(
  ctx: MusicPlayerRuntime,
  url: string,
  track: MusicTrack,
  isAmbient = false
): Promise<boolean> {
  if (ctx.debugMusic) {
    log.debug('playFromUrl called', {
      url,
      trackName: track.name,
      artist: track.artist,
      isAmbient,
    });
  }
  log.info(
    { url: url.slice(0, 50), track: track.name, artist: track.artist, isAmbient },
    'Playing from URL'
  );
  if (!canStartPlayback(ctx, track)) return false;

  try {
    ctx.clearTrackTimers();
    ctx.setTrackEndHandled(true);
    clearPreviousPlaybackForPlay(ctx, track);
    ctx.state.wasExplicitlyStopped = false;
    ctx.state.explicitStopTime = null;
    ctx.setPausedWhileLoading(false);

    log.info(
      { track: track.name, url: url.slice(0, 60) },
      '🎵 [PLAY-TRACE] Step 3: Starting download...'
    );
    const downloadStartTime = Date.now();
    const downloadResult = await ctx.downloadAudio(url, track.name, track.duration);
    log.info(
      {
        track: track.name,
        downloadDurationMs: Date.now() - downloadStartTime,
        success: downloadResult ? 'SUCCESS' : 'FAILED',
        wasExplicitlyStoppedDuringDownload: ctx.state.wasExplicitlyStopped,
      },
      '🎵 [PLAY-TRACE] Step 4: Download complete'
    );
    if (!downloadResult) {
      log.error('Failed to download audio');
      return false;
    }

    const { path: audioPath, actualDurationMs } = downloadResult;
    if (ctx.state.wasExplicitlyStopped) {
      log.warn(
        {
          track: track.name,
          wasExplicitlyStopped: ctx.state.wasExplicitlyStopped,
          explicitStopTime: ctx.state.explicitStopTime,
        },
        '🎧 [RACE-FIX] Playback cancelled - external stop() called during download'
      );
      ctx.cleanupTempFile(audioPath);
      return false;
    }

    if (ctx.getPausedWhileLoading() && !isAmbient) {
      ctx.setPausedWhileLoading(false);
      ctx.state.currentTrack = track;
      ctx.cleanupTempFile(audioPath);
      ctx.notifyStateChange('playing');
      ctx.notifyStateChange('paused');
      return true;
    }

    ctx.state.currentTrack = track;
    ctx.state.isPlaying = true;
    ctx.state.isAmbientMode = isAmbient;
    ctx.setCurrentAudioPath(audioPath);
    if (!isAmbient) {
      ctx.state.wasExplicitlyStopped = false;
      ctx.state.explicitStopTime = null;
    }

    if (ctx.getIsDisposed() || !ctx.getBackgroundPlayer()) {
      log.warn(
        { track: track.name, isDisposed: ctx.getIsDisposed() },
        '🚨 [RACE-FIX] Aborting play - player disposed during preparation'
      );
      ctx.cleanupTempFile(audioPath);
      return false;
    }

    if (!(await ensureFreshMixerIfDone(ctx, track, audioPath))) return false;

    const volume = ctx.state.isDucked ? ctx.state.duckingVolume : ctx.state.volume;
    const handle = await startPlayWithMixerRecovery(
      ctx,
      audioPath,
      volume,
      track,
      isAmbient,
      false
    );
    if (!handle) return false;
    ctx.setCurrentPlayHandle(handle);

    log.info(
      { track: track.name, artist: track.artist, volume, isAmbient },
      '🎵 Music playback started'
    );
    ctx.notifyStateChange('playing');
    if (!isAmbient) ctx.addToSessionHistory(track, true);

    scheduleTrackLifecycle(ctx, { track, audioPath, actualDurationMs });
    return true;
  } catch (error) {
    log.error({ error }, 'Music playback failed');
    return false;
  }
}
