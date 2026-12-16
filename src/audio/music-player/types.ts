/**
 * Types and runtime contracts for CallMusicPlayer.
 *
 * Keeps LiveKit-specific types decoupled from helper modules via structural
 * interfaces so helpers stay free of vendor SDK imports.
 *
 * @module MusicPlayer/Types
 */

export interface MusicTrack {
  name: string;
  artist: string;
  uri?: string; // Spotify URI
  previewUrl?: string; // 30-second preview URL
  duration?: number; // Duration in ms
  genre?: string; // For mood matching
  albumArt?: string; // Album artwork URL (from Spotify/iTunes)
}

/**
 * Session Music History Entry
 * Tracks what was played for DJ-style callbacks and continuity.
 */
export interface SessionMusicEntry {
  track: MusicTrack;
  playedAt: number;
  userMood?: string;
  wasRequested: boolean;
  wasFullyPlayed: boolean;
}

export interface MusicPlayerState {
  isPlaying: boolean;
  currentTrack: MusicTrack | null;
  volume: number; // 0-1, normal playback volume
  duckingVolume: number; // 0-1, volume when agent speaks
  isDucked: boolean;
  queue: MusicTrack[];
  isInitialized: boolean;
  isAmbientMode: boolean; // Playing ambient/thinking music
  isChangingTrack: boolean; // DJ crossfade in progress
  wasExplicitlyStopped: boolean; // User explicitly stopped music - don't auto-play thinking music
  explicitStopTime: number | null; // Timestamp when music was explicitly stopped
}

/** Callback for when track ends (so agent can respond). */
export type OnTrackEndedCallback = (track: MusicTrack, wasAmbient: boolean) => void;

/** Callback for "Wait for it..." mid-song moments. */
export type OnMidSongMomentCallback = (
  track: MusicTrack,
  momentType: 'buildup' | 'drop' | 'highlight'
) => void;

/**
 * Music playback states for frontend notifications.
 */
export type MusicState =
  'playing' | 'ducking' | 'fading' | 'changing' | 'paused' | 'stopped' | 'idle';

export type OnMusicStateChangeCallback = (
  state: MusicState,
  track: MusicTrack | null,
  isAmbient: boolean
) => void;

export interface MusicPlayerEvents {
  trackEnded: [track: MusicTrack, wasAmbient: boolean];
  stateChange: [state: MusicState, track: MusicTrack | null, isAmbient: boolean];
  midSongMoment: [track: MusicTrack, momentType: 'buildup' | 'drop' | 'highlight'];
}

export interface TypedMusicPlayerEmitter {
  on: <K extends keyof MusicPlayerEvents>(
    event: K,
    listener: (...args: MusicPlayerEvents[K]) => void
  ) => this;
  once: <K extends keyof MusicPlayerEvents>(
    event: K,
    listener: (...args: MusicPlayerEvents[K]) => void
  ) => this;
  off: <K extends keyof MusicPlayerEvents>(
    event: K,
    listener: (...args: MusicPlayerEvents[K]) => void
  ) => this;
  emit: <K extends keyof MusicPlayerEvents>(event: K, ...args: MusicPlayerEvents[K]) => boolean;
  removeAllListeners: <K extends keyof MusicPlayerEvents>(event?: K) => this;
}

/** Structural contract for a LiveKit play handle. */
export interface AudioPlayHandle {
  done: () => boolean;
  stop: () => void;
  waitForPlayout: () => Promise<void>;
}

/** Structural contract for a LiveKit BackgroundAudioPlayer. */
export interface AudioBackgroundPlayer {
  start: (options: { room: unknown; agentSession?: unknown }) => Promise<void>;
  play: (options: { source: string; volume: number }, loop?: boolean) => AudioPlayHandle;
  close: () => Promise<void>;
}

/** Structural contract for a LiveKit Room reference. */
export interface AudioRoomRef {
  isConnected?: boolean;
}

export interface DownloadedAudio {
  path: string;
  actualDurationMs: number;
}

/**
 * Mutable runtime view shared between CallMusicPlayer and its helper modules.
 * Backing fields remain directly on CallMusicPlayer for test compatibility.
 */
export interface MusicPlayerRuntime {
  readonly state: MusicPlayerState;
  readonly events: TypedMusicPlayerEmitter;
  readonly tempDir: string;
  readonly debugMusic: boolean;
  getBackgroundPlayer: () => AudioBackgroundPlayer | null;
  setBackgroundPlayer: (player: AudioBackgroundPlayer | null) => void;
  createBackgroundPlayer: () => AudioBackgroundPlayer;
  getCurrentPlayHandle: () => AudioPlayHandle | null;
  setCurrentPlayHandle: (handle: AudioPlayHandle | null) => void;
  getRoom: () => AudioRoomRef | null;
  setRoom: (room: AudioRoomRef | null) => void;
  getAgentSession: () => unknown;
  setAgentSession: (session: unknown) => void;
  getSessionId: () => string | null;
  setSessionId: (id: string | null) => void;
  getIsDisposed: () => boolean;
  setIsDisposed: (disposed: boolean) => void;
  getCurrentAudioPath: () => string | null;
  setCurrentAudioPath: (audioPath: string | null) => void;
  getTrackEndHandled: () => boolean;
  setTrackEndHandled: (handled: boolean) => void;
  getPausedWhileLoading: () => boolean;
  setPausedWhileLoading: (paused: boolean) => void;
  getMidSongMomentTimer: () => ReturnType<typeof setTimeout> | null;
  setMidSongMomentTimer: (timer: ReturnType<typeof setTimeout> | null) => void;
  getTrackEndBackupTimer: () => ReturnType<typeof setTimeout> | null;
  setTrackEndBackupTimer: (timer: ReturnType<typeof setTimeout> | null) => void;
  getFfmpegAvailable: () => boolean;
  setFfmpegAvailable: (available: boolean) => void;
  getOnMusicStateChangeCallback: () => OnMusicStateChangeCallback | null;
  clearLegacyCallbacks: () => void;
  clearTempFileRefCounts: () => void;
  getInitializationPromise: () => Promise<void> | null;
  setInitializationPromise: (p: Promise<void> | null) => void;
  getInitializationResolve: () => (() => void) | null;
  setInitializationResolve: (r: (() => void) | null) => void;
  clearSessionHistoryAndMood: () => void;
  notifyStateChange: (state: MusicState) => void;
  logFadeTimerScheduled: (
    trackName: string,
    actualDurationMs: number,
    fadeOutTime: number,
    context?: 'crossfade'
  ) => void;
  addToSessionHistory: (track: MusicTrack, wasRequested: boolean) => void;
  markCurrentTrackCompleted: () => void;
  clearTrackTimers: () => void;
  downloadAudio: (
    url: string,
    trackName: string,
    hintDurationMs?: number
  ) => Promise<DownloadedAudio | null>;
  cleanupTempFile: (filepath: string) => void;
  playFromUrl: (url: string, track: MusicTrack, isAmbient?: boolean) => Promise<boolean>;
  stop: (preserveQueue?: boolean) => void;
  pause: () => void;
  dispose: () => Promise<void>;
  onTrackEnded: () => void;
}

export function createInitialPlayerState(): MusicPlayerState {
  return {
    isPlaying: false,
    currentTrack: null,
    volume: 0.25, // Default 25% volume - pleasant background that doesn't compete with speech
    duckingVolume: 0.04, // 4% when agent speaks - nearly silent so voice dominates
    isDucked: false,
    queue: [],
    isInitialized: false,
    isAmbientMode: false,
    isChangingTrack: false,
    wasExplicitlyStopped: false,
    explicitStopTime: null,
  };
}
