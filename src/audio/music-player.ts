/**
 * Music Player for LiveKit Calls
 *
 * Thin facade preserving all public exports, singleton lifecycle, and LiveKit
 * adapter wiring while delegating download, playback, crossfade, timers,
 * history, and controls to `./music-player/*`.
 *
 * @module MusicPlayer
 */

import { voice } from '@livekit/agents';
import type { Room } from '@livekit/rtc-node';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { isDebugEnabled } from '../config/feature-flags.js';
import { createLogger } from '../utils/safe-logger.js';
import { checkMusicAvailability } from './music-availability.js';
import { cleanupTempAudioFile, downloadAudioTrack } from './music-player/audio-downloader.js';
import { executeCrossfadeTo } from './music-player/crossfade-engine.js';
import { executePlayFromUrl } from './music-player/playback-engine.js';
import { MusicPlayerBase } from './music-player/player-base.js';
import * as controls from './music-player/player-controls.js';
import * as history from './music-player/session-history.js';
import { handleQueueAdvanceOrStop } from './music-player/track-timers.js';
import type {
  AudioBackgroundPlayer,
  DownloadedAudio,
  MusicPlayerRuntime,
  MusicTrack,
} from './music-player/types.js';

export type {
  MusicPlayerEvents,
  MusicPlayerState,
  MusicState,
  MusicTrack,
  OnMidSongMomentCallback,
  OnMusicStateChangeCallback,
  OnTrackEndedCallback,
  SessionMusicEntry,
  TypedMusicPlayerEmitter,
} from './music-player/types.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AgentSession = any;

const log = createLogger({ module: 'MusicPlayer' });
const DEBUG_MUSIC = isDebugEnabled('music');
const { BackgroundAudioPlayer } = voice;

function createLiveKitBackgroundPlayer(): AudioBackgroundPlayer {
  const player = new BackgroundAudioPlayer();
  return {
    start: ({ room, agentSession }) =>
      player.start({ room: room as Room, agentSession: agentSession as AgentSession }),
    play: (opts, loop) => player.play(opts, loop),
    close: () => player.close(),
  };
}

export class CallMusicPlayer extends MusicPlayerBase {
  private readonly tempDir: string;
  private readonly runtime: MusicPlayerRuntime;

  constructor() {
    super();
    this.tempDir = path.join(os.tmpdir(), 'jack-music-player');
    if (!fs.existsSync(this.tempDir)) fs.mkdirSync(this.tempDir, { recursive: true });
    this.runtime = this.createRuntime();
    log.info({ tempDir: this.tempDir }, 'CallMusicPlayer initialized');
  }

  private createRuntime(): MusicPlayerRuntime {
    return {
      state: this.state,
      events: this.events,
      tempDir: this.tempDir,
      debugMusic: DEBUG_MUSIC,
      getBackgroundPlayer: () => this.backgroundPlayer,
      setBackgroundPlayer: (p) => {
        this.backgroundPlayer = p;
      },
      createBackgroundPlayer: createLiveKitBackgroundPlayer,
      getCurrentPlayHandle: () => this.currentPlayHandle,
      setCurrentPlayHandle: (h) => {
        this.currentPlayHandle = h;
      },
      getRoom: () => this.room,
      setRoom: (r) => {
        this.room = r;
      },
      getAgentSession: () => this.agentSession,
      setAgentSession: (s) => {
        this.agentSession = s;
      },
      getSessionId: () => this.sessionId,
      setSessionId: (id) => {
        this.sessionId = id;
      },
      getIsDisposed: () => this.isDisposed,
      setIsDisposed: (d) => {
        this.isDisposed = d;
      },
      getCurrentAudioPath: () => this.currentAudioPath,
      setCurrentAudioPath: (p) => {
        this.currentAudioPath = p;
      },
      getTrackEndHandled: () => this.trackEndHandled,
      setTrackEndHandled: (h) => {
        this.trackEndHandled = h;
      },
      getPausedWhileLoading: () => this.pausedWhileLoading,
      setPausedWhileLoading: (p) => {
        this.pausedWhileLoading = p;
      },
      getMidSongMomentTimer: () => this.midSongMomentTimer,
      setMidSongMomentTimer: (t) => {
        this.midSongMomentTimer = t;
      },
      getTrackEndBackupTimer: () => this.trackEndBackupTimer,
      setTrackEndBackupTimer: (t) => {
        this.trackEndBackupTimer = t;
      },
      getFfmpegAvailable: () => this.ffmpegAvailable,
      setFfmpegAvailable: (a) => {
        this.ffmpegAvailable = a;
      },
      getOnMusicStateChangeCallback: () => this.onMusicStateChangeCallback,
      clearLegacyCallbacks: () => {
        this.onTrackEndedCallback = null;
        this.onMusicStateChangeCallback = null;
        this.onMidSongMomentCallback = null;
      },
      clearTempFileRefCounts: () => this.tempFileRefCounts.clear(),
      getInitializationPromise: () => this.initializationPromise,
      setInitializationPromise: (p) => {
        this.initializationPromise = p;
      },
      getInitializationResolve: () => this.initializationResolve,
      setInitializationResolve: (r) => {
        this.initializationResolve = r;
      },
      clearSessionHistoryAndMood: () => {
        this.sessionHistory = [];
        this.currentUserMood = undefined;
      },
      notifyStateChange: (s) => this.notifyStateChange(s),
      logFadeTimerScheduled: (track, actualDurationMs, fadeOutTime, context) => {
        if (context === 'crossfade') {
          log.info(
            { track, actualDurationMs, fadeOutTime },
            '🎧 Scheduled fade timer with ACTUAL duration (crossfade)'
          );
        } else {
          log.info(
            { track, actualDurationMs, fadeOutTime },
            '🎧 Scheduled fade timer with ACTUAL duration'
          );
        }
      },
      addToSessionHistory: (t, req) =>
        history.recordSessionTrack(this.sessionHistory, t, req, this.currentUserMood),
      markCurrentTrackCompleted: () => history.markLastTrackCompleted(this.sessionHistory),
      clearTrackTimers: () => this.clearTrackTimers(),
      downloadAudio: (u, n, h) => this.downloadAudio(u, n, h),
      cleanupTempFile: (fp) => this.cleanupTempFile(fp),
      playFromUrl: (u, t, a) => this.playFromUrl(u, t, a),
      stop: (p) => this.stop(p),
      pause: () => this.pause(),
      dispose: () => this.dispose(),
      onTrackEnded: () => this.onTrackEnded(),
    };
  }

  initialize(room: Room, agentSession?: AgentSession, sessionId?: string): Promise<void> {
    return controls.executeInitialize(this.runtime, room, agentSession, sessionId);
  }

  waitForInitialization(timeoutMs = 5000): Promise<boolean> {
    return controls.executeWaitForInitialization(this.runtime, timeoutMs);
  }

  playFromUrl(url: string, track: MusicTrack, isAmbient = false): Promise<boolean> {
    return executePlayFromUrl(this.runtime, url, track, isAmbient);
  }

  crossfadeTo(
    url: string,
    track: MusicTrack,
    isAmbient = false
  ): Promise<{ success: boolean; previousTrack: MusicTrack | null }> {
    return executeCrossfadeTo(this.runtime, url, track, isAmbient);
  }

  private downloadAudio(
    url: string,
    trackName: string,
    hintDurationMs?: number
  ): Promise<DownloadedAudio | null> {
    return downloadAudioTrack(
      url,
      trackName,
      this.tempDir,
      this.ffmpegAvailable,
      DEBUG_MUSIC,
      (fp) => this.cleanupTempFile(fp),
      hintDurationMs
    );
  }

  private cleanupTempFile(filepath: string): void {
    cleanupTempAudioFile(filepath);
  }

  private onTrackEnded(): void {
    handleQueueAdvanceOrStop(this.runtime);
  }

  pause(): void {
    controls.executePause(this.runtime);
  }

  async resume(): Promise<void> {
    if (this.state.currentTrack?.previewUrl) {
      log.debug(
        { track: this.state.currentTrack.name },
        'Resuming playback (replaying from start)'
      );
      await this.playFromUrl(this.state.currentTrack.previewUrl, this.state.currentTrack);
    } else {
      log.debug('No track to resume');
    }
  }

  stop(preserveQueue = false): void {
    controls.executeStop(this.runtime, preserveQueue);
  }

  skip(): void {
    this.stop(true);
    this.onTrackEnded();
  }

  duck(): void {
    controls.executeDuck(this.runtime);
  }

  unduck(): void {
    controls.executeUnduck(this.runtime);
  }

  wasExplicitlyStopped(): boolean {
    return controls.checkExplicitStopCooldown(this.runtime);
  }

  dispose(): Promise<void> {
    return controls.executeDispose(this.runtime);
  }
}

let musicPlayerInstance: CallMusicPlayer | null = null;

export function getMusicPlayer(): CallMusicPlayer {
  if (!musicPlayerInstance) {
    log.info(
      {
        timestamp: new Date().toISOString(),
        stack: new Error().stack?.split('\n').slice(1, 4).join(' <- '),
      },
      '🎵 [DIAG] Creating NEW music player singleton'
    );
    musicPlayerInstance = new CallMusicPlayer();
  }
  return musicPlayerInstance;
}

/** The music player singleton if one exists; unlike getMusicPlayer, never creates one. */
export function peekMusicPlayer(): CallMusicPlayer | null {
  return musicPlayerInstance;
}

export async function resetMusicPlayer(ownerSessionId?: string): Promise<void> {
  if (musicPlayerInstance && !isMusicPlayerOwnedBy(ownerSessionId)) {
    log.info(
      { ownerSessionId, current: musicPlayerInstance.getSessionId() },
      '🎵 Music player belongs to a newer session - not resetting'
    );
    return;
  }
  if (musicPlayerInstance) {
    log.debug({ hadInstance: true }, '🎵 Resetting music player singleton');
    const instanceToDispose = musicPlayerInstance;
    musicPlayerInstance = null;
    await instanceToDispose.dispose();
  }
}

export function isMusicPlayerOwnedBy(sessionId?: string): boolean {
  if (!sessionId || !musicPlayerInstance) return true;
  const current = musicPlayerInstance.getSessionId();
  return !current || current === sessionId;
}

export async function initializeMusicPlayer(
  room: Room,
  agentSession?: AgentSession,
  sessionId?: string
): Promise<void> {
  await getMusicPlayer().initialize(room, agentSession, sessionId);
}

export function isMusicAvailable(): { available: boolean; reason: string } {
  return checkMusicAvailability(musicPlayerInstance);
}
