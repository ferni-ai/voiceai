/**
 * Base class holding CallMusicPlayer state, EventEmitter wiring,
 * session history accessors, and simple getters/setters.
 *
 * @module MusicPlayer/PlayerBase
 */

import { EventEmitter } from 'events';
import { createLogger } from '../../utils/safe-logger.js';
import * as history from './session-history.js';
import {
  createInitialPlayerState,
  type AudioBackgroundPlayer,
  type AudioPlayHandle,
  type AudioRoomRef,
  type MusicPlayerEvents,
  type MusicPlayerState,
  type MusicState,
  type MusicTrack,
  type OnMidSongMomentCallback,
  type OnMusicStateChangeCallback,
  type OnTrackEndedCallback,
  type SessionMusicEntry,
  type TypedMusicPlayerEmitter,
} from './types.js';

const log = createLogger({ module: 'MusicPlayer' });

export class MusicPlayerBase {
  protected state: MusicPlayerState = createInitialPlayerState();
  protected readonly events: TypedMusicPlayerEmitter =
    new EventEmitter() as TypedMusicPlayerEmitter;
  protected backgroundPlayer: AudioBackgroundPlayer | null = null;
  protected currentPlayHandle: AudioPlayHandle | null = null;
  protected room: AudioRoomRef | null = null;
  protected agentSession: unknown = null;
  protected onTrackEndedCallback: OnTrackEndedCallback | null = null;
  protected onMusicStateChangeCallback: OnMusicStateChangeCallback | null = null;
  protected onMidSongMomentCallback: OnMidSongMomentCallback | null = null;
  protected currentAudioPath: string | null = null;
  protected sessionHistory: SessionMusicEntry[] = [];
  protected midSongMomentTimer: ReturnType<typeof setTimeout> | null = null;
  protected ffmpegAvailable = false;
  protected trackEndBackupTimer: ReturnType<typeof setTimeout> | null = null;
  protected trackEndHandled = false;
  protected pausedWhileLoading = false;
  protected currentUserMood: string | undefined;
  protected initializationPromise: Promise<void> | null = null;
  protected initializationResolve: (() => void) | null = null;
  protected sessionId: string | null = null;
  protected isDisposed = false;
  protected tempFileRefCounts = new Map<string, number>();

  getSessionId(): string | null {
    return this.sessionId;
  }

  isRoomConnected(): boolean {
    return this.room !== null && this.room.isConnected === true;
  }

  setOnTrackEndedCallback(callback: OnTrackEndedCallback): void {
    if (this.onTrackEndedCallback) this.events.off('trackEnded', this.onTrackEndedCallback);
    this.onTrackEndedCallback = callback;
    this.events.on('trackEnded', callback);
  }

  setOnMusicStateChangeCallback(callback: OnMusicStateChangeCallback): void {
    if (this.onMusicStateChangeCallback) {
      this.events.off('stateChange', this.onMusicStateChangeCallback);
    }
    this.onMusicStateChangeCallback = callback;
    this.events.on('stateChange', callback);
  }

  setOnMidSongMomentCallback(callback: OnMidSongMomentCallback): void {
    if (this.onMidSongMomentCallback) {
      this.events.off('midSongMoment', this.onMidSongMomentCallback);
    }
    this.onMidSongMomentCallback = callback;
    this.events.on('midSongMoment', callback);
  }

  on<K extends keyof MusicPlayerEvents>(
    event: K,
    listener: (...args: MusicPlayerEvents[K]) => void
  ): this {
    this.events.on(event, listener);
    return this;
  }

  once<K extends keyof MusicPlayerEvents>(
    event: K,
    listener: (...args: MusicPlayerEvents[K]) => void
  ): this {
    this.events.once(event, listener);
    return this;
  }

  off<K extends keyof MusicPlayerEvents>(
    event: K,
    listener: (...args: MusicPlayerEvents[K]) => void
  ): this {
    this.events.off(event, listener);
    return this;
  }

  removeAllListeners<K extends keyof MusicPlayerEvents>(event?: K): this {
    this.events.removeAllListeners(event);
    if (!event || event === 'trackEnded') this.onTrackEndedCallback = null;
    if (!event || event === 'stateChange') this.onMusicStateChangeCallback = null;
    if (!event || event === 'midSongMoment') this.onMidSongMomentCallback = null;
    return this;
  }

  setCurrentUserMood(mood: string | undefined): void {
    this.currentUserMood = mood;
  }

  getCurrentUserMood(): string | undefined {
    return this.currentUserMood;
  }

  getSessionHistory(): SessionMusicEntry[] {
    return [...this.sessionHistory];
  }

  getRecentTracks(count = 5): SessionMusicEntry[] {
    return this.sessionHistory.slice(-count);
  }

  hasPlayedArtist(artist: string): boolean {
    return history.hasArtistInHistory(this.sessionHistory, artist);
  }

  getSessionVibe(): { genres: string[]; moods: string[]; artists: string[] } {
    return history.computeSessionVibe(this.sessionHistory);
  }

  clearSessionHistory(): void {
    this.sessionHistory = [];
  }

  protected notifyStateChange(state: MusicState): void {
    log.debug(
      { state, track: this.state.currentTrack?.name, isAmbient: this.state.isAmbientMode },
      '🎧 Notifying music state change'
    );
    this.events.emit('stateChange', state, this.state.currentTrack, this.state.isAmbientMode);
  }

  protected clearTrackTimers(): void {
    if (this.midSongMomentTimer) clearTimeout(this.midSongMomentTimer);
    if (this.trackEndBackupTimer) clearTimeout(this.trackEndBackupTimer);
    this.midSongMomentTimer = null;
    this.trackEndBackupTimer = null;
  }

  isCurrentlyPlaying(): boolean {
    return this.state.isPlaying && this.state.currentTrack !== null;
  }

  getCurrentPlayingTrack(): MusicTrack | null {
    return this.state.isPlaying ? this.state.currentTrack : null;
  }

  /** Drops every queued track (the playing one is untouched); returns how many were dropped. */
  clearQueue(): number {
    const dropped = this.state.queue.length;
    this.state.queue = [];
    return dropped;
  }

  addToQueue(track: MusicTrack): void {
    this.state.queue.push(track);
    log.debug({ track: track.name }, 'Added to queue');
  }

  setVolume(volume: number): void {
    this.state.volume = Math.max(0, Math.min(1, volume));
    log.debug(
      { volume: Math.round(this.state.volume * 100) },
      'Volume set (applies to next track)'
    );
  }

  getVolume(): number {
    return this.state.volume;
  }

  getState(): MusicPlayerState {
    return { ...this.state };
  }

  isPlaying(): boolean {
    return this.state.isPlaying;
  }

  clearExplicitStop(): void {
    this.state.wasExplicitlyStopped = false;
    this.state.explicitStopTime = null;
    log.debug('🎧 Explicit stop flag cleared');
  }

  getCurrentTrack(): MusicTrack | null {
    return this.state.currentTrack;
  }

  isInitialized(): boolean {
    return this.state.isInitialized;
  }
}
