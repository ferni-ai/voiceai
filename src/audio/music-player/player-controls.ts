/**
 * Player lifecycle (initialize, wait, dispose) and playback controls
 * (pause, stop, duck, unduck, explicit-stop cooldown).
 *
 * @module MusicPlayer/PlayerControls
 */

import { createLogger } from '../../utils/safe-logger.js';
import { checkFfmpegAvailability, cleanupTempDirFiles } from './audio-downloader.js';
import type { AudioRoomRef, MusicPlayerRuntime } from './types.js';

const log = createLogger({ module: 'MusicPlayer' });

export async function executeInitialize(
  ctx: MusicPlayerRuntime,
  room: AudioRoomRef,
  agentSession?: unknown,
  sessionId?: string
): Promise<void> {
  const currentSessionId = ctx.getSessionId();
  if (currentSessionId && sessionId && currentSessionId !== sessionId) {
    log.warn(
      { oldSession: currentSessionId, newSession: sessionId },
      '🎵 Singleton pollution detected - resetting player for new session'
    );
    await ctx.dispose();
  }

  if (ctx.state.isInitialized) {
    log.debug('Music player already initialized');
    if (room) ctx.setRoom(room);
    ctx.getInitializationResolve()?.();
    return;
  }

  ctx.setInitializationPromise(
    new Promise<void>((resolve) => {
      ctx.setInitializationResolve(resolve);
    })
  );

  ctx.setRoom(room);
  ctx.setAgentSession(agentSession ?? null);
  ctx.setSessionId(sessionId ?? `session-${Date.now()}`);
  ctx.setIsDisposed(false);
  ctx.clearTempFileRefCounts();

  const bgPlayer = ctx.createBackgroundPlayer();
  ctx.setBackgroundPlayer(bgPlayer);
  await bgPlayer.start({ room, agentSession });

  ctx.state.isInitialized = true;
  const ffmpegAvailable = await checkFfmpegAvailability();
  ctx.setFfmpegAvailable(ffmpegAvailable);
  ctx.getInitializationResolve()?.();

  log.info(
    {
      hasAgentSession: !!agentSession,
      ffmpegAvailable,
      sessionId: ctx.getSessionId(),
    },
    'Music player initialized with BackgroundAudioPlayer'
  );
}

export async function executeWaitForInitialization(
  ctx: MusicPlayerRuntime,
  timeoutMs = 5000
): Promise<boolean> {
  if (ctx.state.isInitialized) return true;

  const initPromise = ctx.getInitializationPromise();
  if (!initPromise) {
    log.warn('🎵 waitForInitialization called but no initialization in progress');
    return false;
  }

  try {
    await Promise.race([
      initPromise,
      new Promise<void>((_, reject) => {
        setTimeout(() => reject(new Error('Initialization timeout')), timeoutMs);
      }),
    ]);
    return ctx.state.isInitialized;
  } catch (error) {
    log.error({ error, timeoutMs }, '🎵 Initialization timeout or error');
    return false;
  }
}

export function executePause(ctx: MusicPlayerRuntime): void {
  const pausedTrack = ctx.state.currentTrack;

  ctx.clearTrackTimers();
  ctx.setTrackEndHandled(true);

  const handle = ctx.getCurrentPlayHandle();
  if (handle && !handle.done()) {
    handle.stop();
  } else {
    ctx.setPausedWhileLoading(true);
  }
  ctx.state.isPlaying = false;

  log.info({ track: pausedTrack?.name }, '🎧 Music paused');
  ctx.notifyStateChange('paused');
}

export function executeStop(ctx: MusicPlayerRuntime, preserveQueue = false): void {
  const { stack } = new Error();
  const callerLine = stack?.split('\n')[2]?.trim() || 'unknown';
  log.info(
    {
      wasPlaying: ctx.state.isPlaying,
      currentTrack: ctx.state.currentTrack?.name,
      wasExplicitlyStoppedBefore: ctx.state.wasExplicitlyStopped,
      preserveQueue,
      callerLen: callerLine.length,
    },
    '🛑 [STOP-TRACE] stop() called'
  );

  const wasPlaying = ctx.state.isPlaying;
  const stoppedTrack = ctx.state.currentTrack;
  const wasAmbient = ctx.state.isAmbientMode;
  const queuedTracks = ctx.state.queue.length;

  ctx.clearTrackTimers();
  ctx.setTrackEndHandled(true);

  const handle = ctx.getCurrentPlayHandle();
  if (handle && !handle.done()) {
    handle.stop();
  }

  ctx.state.isPlaying = false;
  ctx.state.currentTrack = null;
  ctx.state.isAmbientMode = false;

  if (!preserveQueue) {
    ctx.state.queue = [];
  }

  ctx.setCurrentPlayHandle(null);
  ctx.setCurrentAudioPath(null);

  if (!preserveQueue) {
    ctx.state.wasExplicitlyStopped = true;
    ctx.state.explicitStopTime = Date.now();
  }

  log.info(
    {
      wasPlaying,
      stoppedTrack: stoppedTrack?.name,
      queueCleared: preserveQueue ? 0 : queuedTracks,
      preserveQueue,
      explicitStop: !preserveQueue,
    },
    preserveQueue
      ? '🎧 Music stopped (internal transition, queue preserved)'
      : '🎧 Music stopped (explicit stop call, queue cleared)'
  );

  if (!preserveQueue) {
    ctx.events.emit('stateChange', 'stopped', stoppedTrack, wasAmbient);
  }
}

export function executeDuck(ctx: MusicPlayerRuntime): void {
  if (ctx.state.isDucked) return;
  ctx.state.isDucked = true;

  if (ctx.state.isAmbientMode && ctx.state.isPlaying) {
    ctx.pause();
    log.debug('🔉 Paused ambient music during agent speech');
  } else if (ctx.state.isPlaying) {
    ctx.notifyStateChange('ducking');
    log.debug(
      { track: ctx.state.currentTrack?.name },
      '🔉 Music ducking - frontend Web Audio will handle volume'
    );
  }
}

export function executeUnduck(ctx: MusicPlayerRuntime): void {
  if (!ctx.state.isDucked) return;
  const wasAmbientPaused = ctx.state.isAmbientMode && !ctx.state.isPlaying;
  ctx.state.isDucked = false;

  if (wasAmbientPaused) {
    log.debug('🔊 Agent finished speaking (ambient music will resume if silence continues)');
  } else if (ctx.state.isPlaying) {
    ctx.notifyStateChange('playing');
    log.debug(
      { track: ctx.state.currentTrack?.name },
      '🔊 Music unduck - frontend Web Audio will restore volume'
    );
  }
}

export function checkExplicitStopCooldown(ctx: MusicPlayerRuntime): boolean {
  if (!ctx.state.wasExplicitlyStopped) return false;

  const EXPLICIT_STOP_COOLDOWN_MS = 5 * 60 * 1000;
  if (
    ctx.state.explicitStopTime &&
    Date.now() - ctx.state.explicitStopTime > EXPLICIT_STOP_COOLDOWN_MS
  ) {
    ctx.state.wasExplicitlyStopped = false;
    ctx.state.explicitStopTime = null;
    log.debug('🎧 Explicit stop cooldown expired - allowing thinking music again');
    return false;
  }
  return true;
}

export async function executeDispose(ctx: MusicPlayerRuntime): Promise<void> {
  ctx.setIsDisposed(true);
  log.debug(
    {
      sessionId: ctx.getSessionId(),
      wasInitialized: ctx.state.isInitialized,
      wasPlaying: ctx.state.isPlaying,
      currentTrack: ctx.state.currentTrack?.name,
    },
    '🎵 Disposing music player'
  );

  const stateCb = ctx.getOnMusicStateChangeCallback();
  if (ctx.state.isPlaying && stateCb) {
    const stoppedTrack = ctx.state.currentTrack;
    const wasAmbient = ctx.state.isAmbientMode;
    log.info(
      { track: stoppedTrack?.name, wasAmbient },
      '🎧 [DISPOSE] Sending final stopped state before cleanup'
    );
    try {
      stateCb('stopped', stoppedTrack, wasAmbient);
    } catch (err) {
      log.debug(
        { error: String(err) },
        '🎧 [DISPOSE] State callback error (expected if room closed)'
      );
    }
  }

  ctx.events.removeAllListeners();
  ctx.clearLegacyCallbacks();
  ctx.stop();
  ctx.state.queue = [];
  ctx.setCurrentPlayHandle(null);

  await new Promise<void>((resolve) => {
    setTimeout(resolve, 100);
  });

  const bgPlayer = ctx.getBackgroundPlayer();
  if (bgPlayer) {
    try {
      await bgPlayer.close();
    } catch (err) {
      log.debug(
        { error: String(err) },
        'Background player close error (expected during room cleanup)'
      );
    }
    ctx.setBackgroundPlayer(null);
  }

  cleanupTempDirFiles(ctx.tempDir);

  ctx.state.isInitialized = false;
  ctx.setInitializationPromise(null);
  ctx.setInitializationResolve(null);
  ctx.setSessionId(null);
  ctx.setRoom(null);
  ctx.setAgentSession(null);
  ctx.clearSessionHistoryAndMood();

  log.debug('Music player disposed and reset');
}
