/**
 * Track-end lifecycle timers, playout listeners, and queue progression.
 *
 * Shared by both normal playback (`playFromUrl`) and DJ transitions (`crossfadeTo`).
 *
 * @module MusicPlayer/TrackTimers
 */

import { createLogger } from '../../utils/safe-logger.js';
import type { MusicPlayerRuntime, MusicTrack } from './types.js';

const log = createLogger({ module: 'MusicPlayer' });

export interface TrackLifecycleOptions {
  track: MusicTrack;
  audioPath: string;
  actualDurationMs: number;
  context?: 'crossfade';
}

/**
 * Schedule fade-out notification, waitForPlayout completion/error handlers,
 * and the backup track-end timer for the currently playing track.
 */
export function scheduleTrackLifecycle(
  ctx: MusicPlayerRuntime,
  options: TrackLifecycleOptions
): void {
  const { track, audioPath, actualDurationMs, context } = options;
  const suffix = context ? ` (${context})` : '';
  const minFadeTime = Math.min(10000, actualDurationMs * 0.7);
  const fadeOutTime = Math.max(actualDurationMs - 5000, minFadeTime);

  log.info(
    { track: track.name, actualDurationMs, fadeOutTime },
    `🎧 Scheduled fade timer with ACTUAL duration${suffix}`
  );

  ctx.setTrackEndHandled(false);

  const existingBackup = ctx.getTrackEndBackupTimer();
  if (existingBackup) {
    clearTimeout(existingBackup);
    ctx.setTrackEndBackupTimer(null);
  }

  const fadeTimer = setTimeout(() => {
    if (ctx.state.isPlaying && ctx.state.currentTrack?.name === track.name) {
      log.info(
        { track: track.name, isDucked: ctx.state.isDucked, actualDurationMs },
        `🎧 DJ fade-out starting${suffix} - notifying handlers`
      );
      ctx.notifyStateChange('fading');
    } else if (!context) {
      log.debug(
        {
          track: track.name,
          isPlaying: ctx.state.isPlaying,
          currentTrack: ctx.state.currentTrack?.name,
        },
        '🎧 Fade timer fired but track changed - skipping outro'
      );
    }
  }, fadeOutTime);

  const playbackStartTime = Date.now();

  const handleTrackEnd = (source: 'waitForPlayout' | 'backupTimer' | 'waitForPlayoutError') => {
    const elapsedMs = Date.now() - playbackStartTime;
    if (ctx.getTrackEndHandled()) {
      log.debug({ source, track: track.name, elapsedMs }, '🎧 Track end already handled, skipping');
      return;
    }
    ctx.setTrackEndHandled(true);

    clearTimeout(fadeTimer);
    const activeBackup = ctx.getTrackEndBackupTimer();
    if (activeBackup) {
      clearTimeout(activeBackup);
      ctx.setTrackEndBackupTimer(null);
    }

    const timingInfo = {
      source,
      track: track.name,
      expectedDurationMs: actualDurationMs,
      actualElapsedMs: elapsedMs,
      driftMs: elapsedMs - actualDurationMs,
      sessionId: ctx.getSessionId(),
      ...(context ? { context } : {}),
    };

    if (source === 'backupTimer') {
      log.warn(timingInfo, `🎧 Track ended via BACKUP TIMER${suffix} - waitForPlayout unreliable`);
    } else {
      log.info(timingInfo, `🎧 Track ended normally via waitForPlayout${suffix}`);
    }

    const endedTrack = ctx.state.currentTrack;
    const wasAmbient = ctx.state.isAmbientMode;

    if (!wasAmbient) {
      ctx.markCurrentTrackCompleted();
    }

    ctx.onTrackEnded();

    if (endedTrack) {
      ctx.events.emit('trackEnded', endedTrack, wasAmbient);
    }

    ctx.cleanupTempFile(audioPath);
  };

  const playHandle = ctx.getCurrentPlayHandle();
  if (playHandle) {
    void playHandle
      .waitForPlayout()
      .then(() => {
        if (ctx.state.currentTrack?.name !== track.name) {
          log.debug(
            { expectedTrack: track.name, currentTrack: ctx.state.currentTrack?.name },
            `🎧 waitForPlayout fired for stale track${context ? ` in ${context}` : ''} - ignoring`
          );
          return;
        }
        handleTrackEnd('waitForPlayout');
      })
      .catch((err: unknown) => {
        const elapsedMs = Date.now() - playbackStartTime;
        log.warn(
          { track: track.name, error: String(err), elapsedMs },
          `🎧 waitForPlayout error${context ? ` in ${context}` : ''} - attempting immediate track end handling`
        );
        if (!ctx.getTrackEndHandled() && ctx.state.currentTrack?.name === track.name) {
          handleTrackEnd('waitForPlayoutError');
        }
      });
  }

  const backupDelay = actualDurationMs + 3000;
  ctx.setTrackEndBackupTimer(
    setTimeout(() => {
      if (
        !ctx.getTrackEndHandled() &&
        ctx.state.isPlaying &&
        ctx.state.currentTrack?.name === track.name
      ) {
        handleTrackEnd('backupTimer');
      }
    }, backupDelay)
  );

  log.debug({ track: track.name, fadeOutTime, backupDelay }, `🎧 Scheduled track timers${suffix}`);
}

/**
 * Advance to the next playable queued track, or clear state and notify 'stopped'
 * when the queue is empty.
 */
export function handleQueueAdvanceOrStop(ctx: MusicPlayerRuntime): void {
  const midSongTimer = ctx.getMidSongMomentTimer();
  if (midSongTimer) {
    clearTimeout(midSongTimer);
    ctx.setMidSongMomentTimer(null);
  }

  while (ctx.state.queue.length > 0) {
    const nextTrack = ctx.state.queue.shift()!;
    if (!nextTrack.previewUrl) {
      log.warn({ track: nextTrack.name }, '🎧 Queue track has no previewUrl - skipping');
      continue;
    }

    log.info(
      { nextTrack: nextTrack.name, remainingInQueue: ctx.state.queue.length },
      '🎧 Track ended - playing next in queue'
    );

    ctx.setTrackEndHandled(false);
    const existingBackup = ctx.getTrackEndBackupTimer();
    if (existingBackup) {
      clearTimeout(existingBackup);
      ctx.setTrackEndBackupTimer(null);
    }

    ctx
      .playFromUrl(nextTrack.previewUrl, nextTrack)
      .then((success) => {
        if (!success) {
          log.warn({ track: nextTrack.name }, '🎧 Queue track failed to play - trying next');
          ctx.onTrackEnded();
        }
      })
      .catch((err) => {
        log.error(
          { track: nextTrack.name, error: String(err) },
          '🎧 Queue playback error - trying next'
        );
        ctx.onTrackEnded();
      });
    return;
  }

  const endedTrack = ctx.state.currentTrack;
  const wasAmbient = ctx.state.isAmbientMode;

  log.info(
    { track: endedTrack?.name, wasAmbient },
    '🎧 Track ended - queue empty, notifying stopped'
  );

  ctx.state.isPlaying = false;
  ctx.state.currentTrack = null;
  ctx.state.isAmbientMode = false;
  ctx.setCurrentPlayHandle(null);
  ctx.setCurrentAudioPath(null);

  const stateCb = ctx.getOnMusicStateChangeCallback();
  if (stateCb) {
    log.debug(
      { hasCallback: true, track: endedTrack?.name },
      '🎧 Calling onMusicStateChangeCallback with stopped'
    );
    stateCb('stopped', endedTrack, wasAmbient);
  } else {
    log.warn('🎧 No onMusicStateChangeCallback set - frontend will not be notified of track end!');
  }
}
