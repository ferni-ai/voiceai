/**
 * Shared types for the LiveKit CallMusicPlayer subsystem.
 *
 * Extracted from `music-player.ts` to keep playback engine modules focused.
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
 * 🎧 Session Music History Entry
 * Tracks what was played for DJ-style callbacks and continuity
 */
export interface SessionMusicEntry {
  track: MusicTrack;
  playedAt: number; // timestamp
  userMood?: string; // mood when this was played (for mood matching)
  wasRequested: boolean; // user asked for it vs ambient
  wasFullyPlayed: boolean; // completed vs skipped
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

/**
 * Callback for when track ends (so agent can respond)
 */
export type OnTrackEndedCallback = (track: MusicTrack, wasAmbient: boolean) => void;

/**
 * 🎤 Callback for "Wait for it..." moments
 * Fired mid-song at exciting moments for live DJ commentary
 */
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
