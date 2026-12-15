/**
 * Music Player for LiveKit Calls
 *
 * LOW-LEVEL AUDIO PLAYBACK ENGINE
 *
 * This is a pure playback engine. It handles:
 * - Background music playback via BackgroundAudioPlayer
 * - Audio fade-out at track end (via ffmpeg pre-processing)
 * - Play/pause/skip controls
 * - Spotify/iTunes preview support (downloads and plays)
 * - Crossfade between tracks
 * - Duck/unduck for volume control during speech
 *
 * DJ Logic is handled elsewhere:
 * - DJController (dj-controller.ts) - State machine, single source of truth
 * - DJTimingEngine (dj-timing-engine.ts) - Schedules DJ moments
 * - DJSpeechEngine (dj-speech-engine.ts) - Generates phrases
 * - DJDecisionEngine (dj-decision-engine.ts) - Decides when to speak
 *
 * The music-handler.ts wires MusicPlayer events -> DJController.
 *
 * ARCHITECTURE:
 * - Uses @livekit/agents BackgroundAudioPlayer for actual audio publishing
 * - Downloads previews to temp files before playing
 * - Applies ffmpeg fade-out to downloaded tracks (last 5 seconds)
 * - Manages playback state and queue
 *
 * ⚠️ VOLUME LIMITATIONS (IMPORTANT):
 * LiveKit's BackgroundAudioPlayer does NOT support real-time volume changes.
 * Volume can only be set at play time - it cannot be changed during playback.
 *
 * This means:
 * - setVolume() only affects the NEXT track, not currently playing audio
 * - True audio ducking during playback is NOT possible
 * - We work around this with:
 *   1. Low default volume (25%) so speech is always clear
 *   2. Pausing ambient music when agent speaks (duck() method)
 *   3. Visual "ducking" feedback on frontend (waveform calms down)
 *   4. Audio fade-out at track end via ffmpeg pre-processing
 *
 * For games and other scenarios, we use 30% volume to ensure speech clarity.
 */

import { voice } from '@livekit/agents';
import type { Room } from '@livekit/rtc-node';
import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { isDebugEnabled } from '../config/feature-flags.js';
import { createLogger } from '../utils/safe-logger.js';
import { swapBackgroundPlayer } from './background-player-swap.js';
import {
  checkFfmpegAvailability,
  cleanupTempAudioFile,
  downloadAndPrepareAudio,
} from './music-audio-prep.js';
import { checkMusicAvailability } from './music-availability.js';
import type {
  MusicPlayerEvents,
  MusicPlayerState,
  MusicState,
  MusicTrack,
  OnMidSongMomentCallback,
  OnMusicStateChangeCallback,
  OnTrackEndedCallback,
  SessionMusicEntry,
  TypedMusicPlayerEmitter,
} from './music-player-types.js';
import { MusicSessionHistory } from './music-session-history.js';
// AgentSession is the session object from voice pipeline - using any for compatibility
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AgentSession = any;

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
} from './music-player-types.js';

const log = createLogger({ module: 'MusicPlayer' });

// Use centralized feature flag system for debug toggle
const DEBUG_MUSIC = isDebugEnabled('music');

// Extract BackgroundAudioPlayer from the voice namespace
const { BackgroundAudioPlayer } = voice;
type PlayHandle = ReturnType<InstanceType<typeof BackgroundAudioPlayer>['play']>;

// ============================================================================
// MUSIC PLAYER CLASS
// ============================================================================

export class CallMusicPlayer {
  private state: MusicPlayerState = {
    isPlaying: false,
    currentTrack: null,
    volume: 0.25, // Default 25% volume - pleasant background that doesn't compete with speech
    duckingVolume: 0.04, // 4% when agent speaks - nearly silent so voice dominates (was 8%)
    isDucked: false,
    queue: [],
    isInitialized: false,
    isAmbientMode: false,
    isChangingTrack: false, // DJ crossfade in progress
    wasExplicitlyStopped: false, // User explicitly stopped - don't auto-play thinking music
    explicitStopTime: null, // When music was explicitly stopped
  };

  // 🎧 EventEmitter for multiple listeners (new pattern)
  private readonly events: TypedMusicPlayerEmitter = new EventEmitter() as TypedMusicPlayerEmitter;

  // LiveKit BackgroundAudioPlayer
  private backgroundPlayer: InstanceType<typeof BackgroundAudioPlayer> | null = null;
  private currentPlayHandle: PlayHandle | null = null;

  // Room reference (needed to initialize BackgroundAudioPlayer)
  private room: Room | null = null;

  // Agent session reference (for proper audio mixing)
  private agentSession: AgentSession | null = null;

  // Temp directory for downloaded audio
  private tempDir: string;

  // Callback when track ends (so agent can respond)
  private onTrackEndedCallback: OnTrackEndedCallback | null = null;

  // Callback for music state changes (for frontend avatar dancing)
  private onMusicStateChangeCallback: OnMusicStateChangeCallback | null = null;

  // 🎤 Callback for "Wait for it..." mid-song moments
  private onMidSongMomentCallback: OnMidSongMomentCallback | null = null;

  // Track the current audio file path for ducking restart
  private currentAudioPath: string | null = null;

  // 🎧 Session music history for DJ callbacks ("We played some jazz earlier...")
  private sessionHistory = new MusicSessionHistory();

  // Timer for mid-song moments
  private midSongMomentTimer: ReturnType<typeof setTimeout> | null = null;

  // 🎧 Whether ffmpeg is available for DJ-style audio fade-out
  private ffmpegAvailable = false;

  // 🐛 FIX: Backup timer for track end detection
  // waitForPlayout() may not resolve reliably, so we use this as a fallback
  private trackEndBackupTimer: ReturnType<typeof setTimeout> | null = null;

  // 🐛 FIX: Track if waitForPlayout has already resolved (to prevent double-firing)
  private trackEndHandled = false;
  /** A pause that came while the next track was still loading (see pause()) */
  private pausedWhileLoading = false;

  // Track current mood for mood-aware offers
  private currentUserMood: string | undefined;

  // 🐛 FIX: Initialization promise to prevent race conditions
  // Tools can await this promise to ensure player is ready before playing
  private initializationPromise: Promise<void> | null = null;
  private initializationResolve: (() => void) | null = null;

  // 🐛 FIX: Session ID to detect singleton pollution across sessions
  private sessionId: string | null = null;

  // 🚨 RACE-FIX: Track disposal state to prevent "mixer has been closed" errors
  // Set to true BEFORE closing mixer so async tasks can check and abort early
  private isDisposed = false;

  // 🚨 RACE-FIX: Track active temp files with reference counts
  // Prevents cleanup while ffmpeg is still reading
  private tempFileRefCounts = new Map<string, number>();

  constructor() {
    this.tempDir = path.join(os.tmpdir(), 'jack-music-player');

    // Create temp directory if it doesn't exist
    if (!fs.existsSync(this.tempDir)) {
      fs.mkdirSync(this.tempDir, { recursive: true });
    }

    log.info({ tempDir: this.tempDir }, 'CallMusicPlayer initialized');
  }

  /**
   * Initialize the player with a LiveKit room and agent session
   * MUST be called before playing music
   *
   * @param room - The LiveKit room to publish audio to
   * @param agentSession - Optional agent session for better audio mixing integration
   * @param sessionId - Optional session ID to track singleton usage across sessions
   */
  async initialize(room: Room, agentSession?: AgentSession, sessionId?: string): Promise<void> {
    // 🐛 FIX: Check for session pollution - if a different session is trying to use this player,
    // we need to reset it first
    if (this.sessionId && sessionId && this.sessionId !== sessionId) {
      log.warn(
        { oldSession: this.sessionId, newSession: sessionId },
        '🎵 Singleton pollution detected - resetting player for new session'
      );
      await this.dispose();
    }

    if (this.state.isInitialized) {
      log.debug('Music player already initialized');
      // Always refresh room reference -- the Room object may have reconnected
      // or we may be holding a stale reference from a previous multi-agent handoff
      if (room) {
        this.room = room;
      }
      if (this.initializationResolve) {
        this.initializationResolve();
      }
      return;
    }

    // 🐛 FIX: Create initialization promise that tools can await
    // This prevents race conditions where tools are called before init completes
    this.initializationPromise = new Promise<void>((resolve) => {
      this.initializationResolve = resolve;
    });

    this.room = room;
    this.agentSession = agentSession ?? null;
    this.sessionId = sessionId ?? `session-${Date.now()}`;

    // 🚨 RACE-FIX: Clear disposal flag when re-initializing
    this.isDisposed = false;
    this.tempFileRefCounts.clear();

    // Create BackgroundAudioPlayer (no ambient sound by default)
    this.backgroundPlayer = new BackgroundAudioPlayer();

    // Start the player (publishes audio track to room)
    // Pass agentSession if available for proper audio mixing
    await this.backgroundPlayer.start({
      room,
      agentSession: agentSession,
    });

    this.state.isInitialized = true;

    // Check if ffmpeg is available for DJ-style audio fade-out
    this.ffmpegAvailable = await this.checkFfmpegAvailability();

    // 🐛 FIX: Resolve the initialization promise so waiting tools can proceed
    if (this.initializationResolve) {
      this.initializationResolve();
    }

    log.info(
      {
        hasAgentSession: !!agentSession,
        ffmpegAvailable: this.ffmpegAvailable,
        sessionId: this.sessionId,
      },
      'Music player initialized with BackgroundAudioPlayer'
    );
  }

  /**
   * 🐛 FIX: Wait for initialization to complete
   * Tools should call this before attempting to play music
   * Returns immediately if already initialized
   */
  async waitForInitialization(timeoutMs = 5000): Promise<boolean> {
    if (this.state.isInitialized) {
      return true;
    }

    if (!this.initializationPromise) {
      // No initialization in progress - player hasn't been set up yet
      log.warn('🎵 waitForInitialization called but no initialization in progress');
      return false;
    }

    try {
      // Race between initialization completing and timeout
      await Promise.race([
        this.initializationPromise,
        new Promise<void>((_, reject) => {
          setTimeout(() => reject(new Error('Initialization timeout')), timeoutMs);
        }),
      ]);
      return this.state.isInitialized;
    } catch (error) {
      log.error({ error, timeoutMs }, '🎵 Initialization timeout or error');
      return false;
    }
  }

  /**
   * Get current session ID (for debugging singleton issues)
   */
  getSessionId(): string | null {
    return this.sessionId;
  }

  /**
   * Check if the LiveKit room is still connected
   * This helps prevent race conditions where the room disconnects during async operations
   *
   * @returns true if room exists and is connected, false otherwise
   */
  isRoomConnected(): boolean {
    return this.room !== null && this.room.isConnected === true;
  }

  /**
   * Set callback for when track ends
   * The agent can use this to acknowledge the music ended
   *
   * @deprecated Use on('trackEnded', callback) instead for multiple listeners
   */
  setOnTrackEndedCallback(callback: OnTrackEndedCallback): void {
    // 🐛 FIX: Remove existing callback before adding new one to prevent listener accumulation
    if (this.onTrackEndedCallback) {
      this.events.off('trackEnded', this.onTrackEndedCallback);
    }
    // Legacy: store for backward compatibility
    this.onTrackEndedCallback = callback;
    // Also register with event emitter for proper multi-listener support
    this.events.on('trackEnded', callback);
  }

  /**
   * Set callback for music state changes
   * Used to notify frontend so avatar can dance!
   *
   * @deprecated Use on('stateChange', callback) instead for multiple listeners
   */
  setOnMusicStateChangeCallback(callback: OnMusicStateChangeCallback): void {
    // 🐛 FIX: Remove existing callback before adding new one to prevent listener accumulation
    if (this.onMusicStateChangeCallback) {
      this.events.off('stateChange', this.onMusicStateChangeCallback);
    }
    // Legacy: store for backward compatibility
    this.onMusicStateChangeCallback = callback;
    // Also register with event emitter for proper multi-listener support
    this.events.on('stateChange', callback);
  }

  /**
   * 🎤 Set callback for "Wait for it..." mid-song moments
   * These are the magic DJ interjections that make music feel alive!
   *
   * @deprecated Use on('midSongMoment', callback) instead for multiple listeners
   */
  setOnMidSongMomentCallback(callback: OnMidSongMomentCallback): void {
    // 🐛 FIX: Remove existing callback before adding new one to prevent listener accumulation
    if (this.onMidSongMomentCallback) {
      this.events.off('midSongMoment', this.onMidSongMomentCallback);
    }
    // Legacy: store for backward compatibility
    this.onMidSongMomentCallback = callback;
    // Also register with event emitter for proper multi-listener support
    this.events.on('midSongMoment', callback);
  }

  // ==========================================================================
  // 🎧 EVENT EMITTER METHODS (Recommended)
  // ==========================================================================

  /**
   * Register an event listener
   *
   * Events:
   * - 'trackEnded': (track: MusicTrack, wasAmbient: boolean) => void
   * - 'stateChange': (state: MusicState, track: MusicTrack | null, isAmbient: boolean) => void
   * - 'midSongMoment': (track: MusicTrack, momentType: 'buildup' | 'drop' | 'highlight') => void
   */
  on<K extends keyof MusicPlayerEvents>(
    event: K,
    listener: (...args: MusicPlayerEvents[K]) => void
  ): this {
    this.events.on(event, listener);
    return this;
  }

  /**
   * Register a one-time event listener
   */
  once<K extends keyof MusicPlayerEvents>(
    event: K,
    listener: (...args: MusicPlayerEvents[K]) => void
  ): this {
    this.events.once(event, listener);
    return this;
  }

  /**
   * Remove an event listener
   */
  off<K extends keyof MusicPlayerEvents>(
    event: K,
    listener: (...args: MusicPlayerEvents[K]) => void
  ): this {
    this.events.off(event, listener);
    return this;
  }

  /**
   * Remove all listeners for an event (or all events)
   */
  removeAllListeners<K extends keyof MusicPlayerEvents>(event?: K): this {
    this.events.removeAllListeners(event);
    // Also clear legacy callbacks
    if (!event || event === 'trackEnded') this.onTrackEndedCallback = null;
    if (!event || event === 'stateChange') this.onMusicStateChangeCallback = null;
    if (!event || event === 'midSongMoment') this.onMidSongMomentCallback = null;
    return this;
  }

  /**
   * 🎭 Set current user mood for mood-aware music features
   * Called by voice agent when emotion detection updates
   */
  setCurrentUserMood(mood: string | undefined): void {
    this.currentUserMood = mood;
  }

  /**
   * 🎭 Get current user mood
   */
  getCurrentUserMood(): string | undefined {
    return this.currentUserMood;
  }

  // ============================================================================
  // 🎧 SESSION MUSIC HISTORY
  // ============================================================================

  private addToSessionHistory(track: MusicTrack, wasRequested: boolean): void {
    this.sessionHistory.add(track, wasRequested, this.currentUserMood);
  }

  private markCurrentTrackCompleted(): void {
    this.sessionHistory.markCurrentCompleted();
  }

  getSessionHistory(): SessionMusicEntry[] {
    return this.sessionHistory.getAll();
  }

  getRecentTracks(count = 5): SessionMusicEntry[] {
    return this.sessionHistory.getRecent(count);
  }

  hasPlayedArtist(artist: string): boolean {
    return this.sessionHistory.hasPlayedArtist(artist);
  }

  getSessionVibe(): { genres: string[]; moods: string[]; artists: string[] } {
    return this.sessionHistory.getVibe();
  }

  clearSessionHistory(): void {
    this.sessionHistory.clear();
  }

  /**
   * Notify listeners of state change
   *
   * 🎧 CRITICAL: This is how the frontend learns about music state changes.
   * The frontend uses this to show/hide the Now Playing UI and animate the avatar.
   *
   * Uses EventEmitter pattern - all registered listeners receive the event.
   */
  private notifyStateChange(state: MusicState): void {
    log.debug(
      {
        state,
        track: this.state.currentTrack?.name,
        isAmbient: this.state.isAmbientMode,
      },
      '🎧 Notifying music state change'
    );

    // Emit to all listeners via EventEmitter
    this.events.emit('stateChange', state, this.state.currentTrack, this.state.isAmbientMode);
  }

  /**
   * Play a track from URL (Spotify preview or any audio URL)
   * Downloads the audio first, then plays via BackgroundAudioPlayer
   * @param isAmbient - If true, this is ambient/thinking music (for callback context)
   */
  async playFromUrl(url: string, track: MusicTrack, isAmbient = false): Promise<boolean> {
    if (DEBUG_MUSIC)
      log.debug('playFromUrl called', {
        url,
        trackName: track.name,
        artist: track.artist,
        isAmbient,
      });
    log.info(
      { url: url.slice(0, 50), track: track.name, artist: track.artist, isAmbient },
      'Playing from URL'
    );

    // 🚨 RACE-FIX: Check disposal state FIRST - prevents "mixer has been closed" errors
    if (this.isDisposed) {
      log.warn(
        { track: track.name, sessionId: this.sessionId },
        '🚨 [RACE-FIX] Cannot play music - player is disposed (mixer closed)'
      );
      return false;
    }

    if (!this.state.isInitialized || !this.backgroundPlayer) {
      // 🚨 CRITICAL: Music player not initialized - return false so agent doesn't announce playback!
      log.error(
        {
          timestamp: new Date().toISOString(),
          track: track.name,
          isInitialized: this.state.isInitialized,
          hasBackgroundPlayer: !!this.backgroundPlayer,
          sessionId: this.sessionId,
          hasRoom: !!this.room,
          hasAgentSession: !!this.agentSession,
          stack: new Error().stack?.split('\n').slice(1, 6).join(' <- '),
        },
        '🚨 [DIAG] Cannot play music - player not initialized! Was dispose() called? Check logs for "dispose() CALLED"'
      );
      return false;
    }

    // 🚨 CRITICAL FIX: Check if room is still connected BEFORE attempting playback!
    // If room disconnected but music player singleton wasn't reset, backgroundPlayer.play()
    // will throw/crash the agent. This is the likely cause of mid-conversation crashes.
    if (this.room && !this.room.isConnected) {
      log.error(
        {
          timestamp: new Date().toISOString(),
          track: track.name,
          sessionId: this.sessionId,
          roomIsConnected: this.room.isConnected,
        },
        '🚨 [CRASH-FIX] Cannot play music - LiveKit room is disconnected! Aborting to prevent crash.'
      );
      return false;
    }

    try {
      // FIX: Clear all timers ATOMICALLY at the very start before any async work
      // This prevents race conditions where old timers fire during download
      this.clearTrackTimers();
      // Mark any pending track end as handled before starting new track
      this.trackEndHandled = true;

      // =========================================================================
      // CRITICAL FIX (Feb 2026): Conditional stop to prevent mixer closure
      //
      // When a track ends naturally (waitForPlayout resolves), the LiveKit
      // BackgroundAudioPlayer's internal AudioMixer may be closing. Calling
      // stop() on a done handle triggers mixer cleanup, which prevents the
      // NEXT queued track from playing ("Cannot add stream after mixer closed").
      //
      // Fix: Only call stop() if the handle is still actively playing.
      // If the handle is already done, just clear our state without touching
      // the backgroundPlayer, keeping the mixer alive for the next track.
      // =========================================================================
      const handleDone = this.currentPlayHandle ? this.currentPlayHandle.done() : true;

      if (this.currentPlayHandle && !handleDone) {
        // Handle is still active - stop it before starting new track
        log.info(
          { track: track.name, wasExplicitlyStoppedBefore: this.state.wasExplicitlyStopped },
          '🎵 [PLAY-TRACE] Step 1: Stopping active playback before starting new track'
        );
        this.stop(true); // preserveQueue=true for internal transitions
        log.info(
          { track: track.name },
          '🎵 [PLAY-TRACE] Step 2: Active playback stopped (queue preserved)'
        );
      } else {
        // Handle is done (natural track end) or doesn't exist
        // Clear our state WITHOUT calling stop() to avoid mixer closure
        log.info(
          {
            track: track.name,
            previousTrack: this.state.currentTrack?.name,
            handleDone,
            hasHandle: !!this.currentPlayHandle,
          },
          '🎵 [PLAY-TRACE] Step 1: Previous track handle already done - clearing state without stop() to preserve mixer'
        );
        // Clear our tracking state only
        this.currentPlayHandle = null;
        this.state.isPlaying = false;
        this.state.currentTrack = null;
        this.state.isAmbientMode = false;
        this.currentAudioPath = null;
        this.clearTrackTimers();
        log.info(
          { track: track.name },
          '🎵 [PLAY-TRACE] Step 2: State cleared (mixer preserved for next track)'
        );
      }
      this.state.wasExplicitlyStopped = false;
      this.state.explicitStopTime = null;
      this.pausedWhileLoading = false;

      // Download the audio file (with DJ fade-out baked in)
      // 🐛 FIX: Now returns actual duration detected via ffprobe (iTunes previews vary!)
      log.info(
        { track: track.name, url: url.slice(0, 60) },
        '🎵 [PLAY-TRACE] Step 3: Starting download...'
      );
      const downloadStartTime = Date.now();
      // 🐛 FIX: Pass track.duration as hint for fallback if ffprobe unavailable
      const downloadResult = await this.downloadAudio(url, track.name, track.duration);
      const downloadDurationMs = Date.now() - downloadStartTime;
      log.info(
        {
          track: track.name,
          downloadDurationMs,
          success: downloadResult ? 'SUCCESS' : 'FAILED',
          wasExplicitlyStoppedDuringDownload: this.state.wasExplicitlyStopped,
        },
        '🎵 [PLAY-TRACE] Step 4: Download complete'
      );
      if (!downloadResult) {
        log.error('Failed to download audio');
        return false;
      }

      const { path: audioPath, actualDurationMs } = downloadResult;

      // 🐛 FIX: Check if stop() was called DURING the download
      // This prevents race condition where stop() is called but playFromUrl() continues
      // because the download was already in progress
      log.info(
        {
          track: track.name,
          wasExplicitlyStopped: this.state.wasExplicitlyStopped,
          explicitStopTime: this.state.explicitStopTime,
          willCancelPlayback: this.state.wasExplicitlyStopped,
        },
        '🎵 [PLAY-TRACE] Step 5: Checking race condition flag'
      );
      if (this.state.wasExplicitlyStopped) {
        log.warn(
          {
            track: track.name,
            wasExplicitlyStopped: this.state.wasExplicitlyStopped,
            explicitStopTime: this.state.explicitStopTime,
          },
          '🎧 [RACE-FIX] Playback cancelled - external stop() called during download'
        );
        this.cleanupTempFile(audioPath);
        return false;
      }
      // Paused while it loaded (a tap in the gap before it starts): hold it, paused, and
      // tell the app; resume replays currentTrack. Not for ambient music, which pauses
      // itself under speech.
      if (this.pausedWhileLoading && !isAmbient) {
        this.pausedWhileLoading = false;
        this.state.currentTrack = track;
        this.cleanupTempFile(audioPath);
        this.notifyStateChange('playing');
        this.notifyStateChange('paused');
        return true;
      }

      // Set current track state
      this.state.currentTrack = track;
      this.state.isPlaying = true;
      this.state.isAmbientMode = isAmbient;
      this.currentAudioPath = audioPath;

      // 🎧 FIX: Clear explicit stop flag when music starts playing
      // This allows thinking music to play again after user asks for new music
      if (!isAmbient) {
        // Only clear for non-ambient (user-requested) music
        this.state.wasExplicitlyStopped = false;
        this.state.explicitStopTime = null;
      }

      // Calculate volume (consider ducking state)
      const volume = this.state.isDucked ? this.state.duckingVolume : this.state.volume;
      if (DEBUG_MUSIC)
        log.debug('Playing with volume', {
          volume,
          isDucked: this.state.isDucked,
        });

      // Play via BackgroundAudioPlayer
      if (DEBUG_MUSIC)
        log.debug('Calling BackgroundAudioPlayer.play()', {
          source: audioPath,
          volume,
        });

      // 🚨 RACE-FIX: Final disposal check right before play()
      // The mixer can close between earlier checks and this call
      if (this.isDisposed || !this.backgroundPlayer) {
        log.warn(
          { track: track.name, isDisposed: this.isDisposed },
          '🚨 [RACE-FIX] Aborting play - player disposed during preparation'
        );
        this.cleanupTempFile(audioPath);
        return false;
      }

      // 🎧 MIXER-FIX (PROACTIVE): Recreate BackgroundAudioPlayer before each new track
      // LiveKit's BackgroundAudioPlayer closes its internal AudioMixer after playback
      // completes. Rather than catching the error, proactively recreate the player
      // when we know the previous track has ended (handle is done or null).
      if (this.room?.isConnected) {
        const prevHandleDone = this.currentPlayHandle ? this.currentPlayHandle.done() : true;
        if (prevHandleDone) {
          log.info(
            { track: track.name, hadPreviousHandle: !!this.currentPlayHandle },
            '🎧 [MIXER-FIX] Previous track done - recreating BackgroundAudioPlayer for fresh mixer'
          );
          try {
            this.backgroundPlayer = await swapBackgroundPlayer(
              this.backgroundPlayer,
              () => new BackgroundAudioPlayer(),
              { room: this.room!, agentSession: this.agentSession ?? undefined }
            );
          } catch (recreateError) {
            log.error(
              { error: String(recreateError), track: track.name },
              '🎧 [MIXER-FIX] Failed to recreate BackgroundAudioPlayer'
            );
            this.cleanupTempFile(audioPath);
            this.state.isPlaying = false;
            this.state.currentTrack = null;
            return false;
          }
        }
      }

      // 🚨 CRASH-FIX: Wrap backgroundPlayer.play() in try-catch
      // Room can disconnect between our check above and this call
      // Also handles "mixer closed" error by recreating the BackgroundAudioPlayer
      try {
        this.currentPlayHandle = this.backgroundPlayer.play(
          { source: audioPath, volume },
          false // Don't loop previews
        );
      } catch (playError) {
        const errorMsg = String(playError);

        // 🎧 MIXER-FIX: If mixer closed (track ended naturally), recreate the player and retry
        // LiveKit's BackgroundAudioPlayer closes its internal AudioMixer after playback ends.
        // For continuous music (DJ queue), we need to recreate the player for the next track.
        if (errorMsg.includes('mixer') && errorMsg.includes('closed') && this.room?.isConnected) {
          log.info(
            { track: track.name, error: errorMsg },
            '🎧 [MIXER-FIX] Mixer closed after previous track - recreating BackgroundAudioPlayer'
          );

          try {
            this.backgroundPlayer = await swapBackgroundPlayer(
              this.backgroundPlayer,
              () => new BackgroundAudioPlayer(),
              { room: this.room!, agentSession: this.agentSession ?? undefined }
            );

            // Retry play with fresh player
            this.currentPlayHandle = this.backgroundPlayer.play(
              { source: audioPath, volume },
              false
            );
            log.info(
              { track: track.name },
              '🎧 [MIXER-FIX] ✅ Recreated player and started playback successfully'
            );
          } catch (retryError) {
            log.error(
              { error: String(retryError), track: track.name },
              '🎧 [MIXER-FIX] ❌ Failed even after recreating player'
            );
            this.cleanupTempFile(audioPath);
            this.state.isPlaying = false;
            this.state.currentTrack = null;
            return false;
          }
        } else {
          log.error(
            {
              error: errorMsg,
              track: track.name,
              sessionId: this.sessionId,
              roomIsConnected: this.room?.isConnected,
            },
            '🚨 [CRASH-FIX] backgroundPlayer.play() threw - room likely disconnected mid-operation'
          );
          this.cleanupTempFile(audioPath);
          this.state.isPlaying = false;
          this.state.currentTrack = null;
          return false;
        }
      }

      if (DEBUG_MUSIC) log.debug('BackgroundAudioPlayer.play() called successfully');
      log.info(
        { track: track.name, artist: track.artist, volume, isAmbient },
        '🎵 Music playback started'
      );

      // ✨ Notify frontend - music is playing!
      this.notifyStateChange('playing');

      // 🎧 Add to session history (for DJ callbacks like "We played jazz earlier...")
      if (!isAmbient) {
        this.addToSessionHistory(track, true); // wasRequested = true for explicit plays
      }

      // 🎧 DJ-STYLE FADE OUT: Notify frontend to fade 5 seconds before track ends
      // This makes the ending feel human and intentional, not abrupt
      // 🐛 FIX: Use ACTUAL duration from ffprobe, not hardcoded 30s
      const trackDuration = actualDurationMs;

      // 🐛 FIX: For short tracks, use 70% of duration instead of fixed 10s minimum
      // This ensures fade still triggers for tracks <15s
      const minFadeTime = Math.min(10000, trackDuration * 0.7);
      const fadeOutTime = Math.max(trackDuration - 5000, minFadeTime);

      log.info(
        {
          track: track.name,
          actualDurationMs,
          fadeOutTime,
        },
        '🎧 Scheduled fade timer with ACTUAL duration'
      );

      // 🐛 FIX: Reset track end handled flag for new track
      this.trackEndHandled = false;

      // 🐛 FIX: Clear any existing backup timer
      if (this.trackEndBackupTimer) {
        clearTimeout(this.trackEndBackupTimer);
        this.trackEndBackupTimer = null;
      }

      // Schedule the fade notification
      // 🐛 FIX: Removed isDucked check - if agent is speaking when fade timer fires,
      // we were SKIPPING the outro entirely! Now we always notify 'fading' and let
      // the handler decide. The session.say() will queue properly.
      const fadeTimer = setTimeout(() => {
        if (this.state.isPlaying && this.state.currentTrack?.name === track.name) {
          log.info(
            {
              track: track.name,
              isDucked: this.state.isDucked,
              actualDurationMs,
            },
            '🎧 DJ fade-out starting - notifying handlers'
          );
          this.notifyStateChange('fading');
        } else {
          log.debug(
            {
              track: track.name,
              isPlaying: this.state.isPlaying,
              currentTrack: this.state.currentTrack?.name,
            },
            '🎧 Fade timer fired but track changed - skipping outro'
          );
        }
      }, fadeOutTime);

      // 🐛 FIX: Track timing for diagnostics
      const playbackStartTime = Date.now();

      // 🐛 FIX: Helper function to handle track end (used by waitForPlayout, backup timer, or error)
      const handleTrackEnd = (source: 'waitForPlayout' | 'backupTimer' | 'waitForPlayoutError') => {
        const elapsedMs = Date.now() - playbackStartTime;

        // Prevent double-firing
        if (this.trackEndHandled) {
          log.debug(
            { source, track: track.name, elapsedMs },
            '🎧 Track end already handled, skipping'
          );
          return;
        }
        this.trackEndHandled = true;

        // Clear both timers
        clearTimeout(fadeTimer);
        if (this.trackEndBackupTimer) {
          clearTimeout(this.trackEndBackupTimer);
          this.trackEndBackupTimer = null;
        }

        // 🐛 FIX: Log detailed timing info for debugging intermittent issues
        const timingInfo = {
          source,
          track: track.name,
          expectedDurationMs: trackDuration,
          actualElapsedMs: elapsedMs,
          driftMs: elapsedMs - trackDuration,
          sessionId: this.sessionId,
        };

        if (source === 'backupTimer') {
          // Backup timer firing means waitForPlayout didn't resolve - this is a problem
          log.warn(timingInfo, '🎧 Track ended via BACKUP TIMER - waitForPlayout unreliable');
        } else {
          log.info(timingInfo, '🎧 Track ended normally via waitForPlayout');
        }

        const endedTrack = this.state.currentTrack;
        const wasAmbient = this.state.isAmbientMode;

        // 🎧 Mark track as fully played in history
        if (!wasAmbient) {
          this.markCurrentTrackCompleted();
        }

        this.onTrackEnded();

        // Emit trackEnded event to all listeners
        if (endedTrack) {
          this.events.emit('trackEnded', endedTrack, wasAmbient);
        }

        // Clean up temp file (after callback, in case callback needs track info)
        this.cleanupTempFile(audioPath);
      };

      // Wait for playback to complete, then cleanup
      // ⚠️ FIX: Add .catch() to handle fluent-ffmpeg "Output stream closed" errors
      // LiveKit's BackgroundAudioPlayer uses fluent-ffmpeg which can throw unhandled errors
      if (this.currentPlayHandle) {
        void this.currentPlayHandle
          .waitForPlayout()
          .then(() => {
            // 🐛 FIX BUG-004: Check track name before handling to prevent stale handler from firing
            // A new track may have started since this handler was set up, so we verify
            // we're still playing the same track before processing the end event
            if (this.state.currentTrack?.name !== track.name) {
              log.debug(
                { expectedTrack: track.name, currentTrack: this.state.currentTrack?.name },
                '🎧 waitForPlayout fired for stale track - ignoring'
              );
              return;
            }
            handleTrackEnd('waitForPlayout');
          })
          .catch((err: unknown) => {
            // fluent-ffmpeg can throw "Output stream closed" when tracks end abruptly
            // 🐛 FIX: If backup timer hasn't fired yet, handle track end now instead of waiting
            // This prevents silent failures where neither waitForPlayout nor backup timer works
            const elapsedMs = Date.now() - playbackStartTime;
            log.warn(
              { track: track.name, error: String(err), elapsedMs },
              '🎧 waitForPlayout error - attempting immediate track end handling'
            );

            // Only handle if we haven't already (backup timer might have fired)
            if (!this.trackEndHandled && this.state.currentTrack?.name === track.name) {
              handleTrackEnd('waitForPlayoutError');
            }
          });
      }

      // 🐛 FIX: Backup timer in case waitForPlayout never resolves
      // Increased buffer from 2s to 3s to account for network/processing delays
      const backupDelay = trackDuration + 3000;
      this.trackEndBackupTimer = setTimeout(() => {
        if (
          !this.trackEndHandled &&
          this.state.isPlaying &&
          this.state.currentTrack?.name === track.name
        ) {
          handleTrackEnd('backupTimer');
        }
      }, backupDelay);

      log.debug({ track: track.name, fadeOutTime, backupDelay }, '🎧 Scheduled track timers');

      return true;
    } catch (error) {
      log.error({ error }, 'Music playback failed');
      return false;
    }
  }

  /**
   * 🎧 DJ-STYLE CROSSFADE: Switch to a new track with style
   *
   * This is the magic that makes track changes feel professional:
   * 1. Notifies 'changing' state so agent can speak a DJ transition
   * 2. Waits for the transition moment (agent speaks over fading track)
   * 3. Smoothly starts the new track
   *
   * The key timing: Agent gets ~1.5s to say something like "Coming up next..."
   * then the new track starts as they're finishing their phrase.
   *
   * @param url - URL of the new track to play
   * @param track - Track metadata
   * @param isAmbient - Whether this is ambient music
   * @returns Object with success status and the previous track info
   */
  async crossfadeTo(
    url: string,
    track: MusicTrack,
    isAmbient = false
  ): Promise<{ success: boolean; previousTrack: MusicTrack | null }> {
    // 🚨 RACE-FIX: Check disposal state FIRST
    if (this.isDisposed) {
      log.warn(
        { track: track.name, sessionId: this.sessionId },
        '🚨 [RACE-FIX] Cannot crossfade - player is disposed (mixer closed)'
      );
      return { success: false, previousTrack: this.state.currentTrack };
    }

    // 🚨 CRITICAL FIX: Check room connection BEFORE crossfade operations
    if (this.room && !this.room.isConnected) {
      log.error(
        {
          timestamp: new Date().toISOString(),
          track: track.name,
          sessionId: this.sessionId,
          roomIsConnected: this.room.isConnected,
        },
        '🚨 [CRASH-FIX] Cannot crossfade - LiveKit room is disconnected! Aborting.'
      );
      return { success: false, previousTrack: this.state.currentTrack };
    }

    // 🐛 FIX: Prevent concurrent crossfades - if already crossfading, queue this request
    if (this.state.isChangingTrack) {
      log.warn(
        { currentTrack: this.state.currentTrack?.name, requestedTrack: track.name },
        '🎧 Crossfade already in progress - rejecting concurrent request'
      );
      return { success: false, previousTrack: this.state.currentTrack };
    }

    const previousTrack = this.state.currentTrack;
    const wasPlaying = this.state.isPlaying;
    const previousAudioPath = this.currentAudioPath;

    if (DEBUG_MUSIC)
      log.debug('🎧 DJ Crossfade initiated', {
        from: previousTrack?.name,
        to: track.name,
        wasPlaying,
      });

    if (!wasPlaying || !previousTrack) {
      // Nothing playing - just play normally
      const success = await this.playFromUrl(url, track, isAmbient);
      return { success, previousTrack: null };
    }

    // 🎧 CROSSFADE MAGIC: Set state to 'changing' so agent knows to do DJ transition
    this.state.isChangingTrack = true;
    this.notifyStateChange('changing');

    log.info(
      {
        fromTrack: previousTrack.name,
        toTrack: track.name,
      },
      '🎧 DJ crossfade starting - agent should speak transition phrase'
    );

    // Pre-download the new track while the DJ transition happens
    // This reduces latency - the new track is ready to go! (with DJ fade-out baked in)
    // 🐛 FIX: downloadAudio now returns actual duration from ffprobe
    // 🐛 FIX: Pass track.duration as hint for fallback if ffprobe unavailable
    const downloadPromise = this.downloadAudio(url, track.name, track.duration);

    // 🎧 OPTIMIZED CROSSFADE: Download first, then do minimal transition
    // The agent speaks the transition phrase while we're downloading
    // Once download is ready, we do a quick swap (<500ms gap)
    const downloadResult = await downloadPromise;

    // Check download success BEFORE stopping current track
    if (!downloadResult) {
      log.error('Failed to download new track for crossfade - keeping current playback');
      this.state.isChangingTrack = false;
      // Keep current track playing, just notify the transition failed
      log.warn(
        { fromTrack: previousTrack.name, toTrack: track.name },
        '🎧 Crossfade download failed - keeping current track'
      );
      return { success: false, previousTrack };
    }

    // Quick transition moment (agent has already started speaking)
    // 500ms is enough for the track to fade briefly without noticeable silence
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 500);
    });

    // Stop the current track immediately after brief fade
    if (this.currentPlayHandle && !this.currentPlayHandle.done()) {
      this.currentPlayHandle.stop();
    }

    const { path: audioPath, actualDurationMs } = downloadResult;

    // Start the new track
    this.state.currentTrack = track;
    this.state.isPlaying = true;
    this.state.isAmbientMode = isAmbient;
    this.state.isChangingTrack = false;
    this.currentAudioPath = audioPath;

    const volume = this.state.isDucked ? this.state.duckingVolume : this.state.volume;

    // 🚨 RACE-FIX: Final disposal check right before play()
    if (this.isDisposed || !this.backgroundPlayer) {
      log.warn(
        { track: track.name, isDisposed: this.isDisposed, hasPlayer: !!this.backgroundPlayer },
        '🚨 [RACE-FIX] Aborting crossfade - player disposed or not initialized'
      );
      this.cleanupTempFile(audioPath);
      this.state.isPlaying = false;
      this.state.currentTrack = null;
      this.events.emit('stateChange', 'stopped', track, isAmbient);
      return { success: false, previousTrack };
    }

    // 🚨 CRASH-FIX: Wrap backgroundPlayer.play() in try-catch
    // Also handles "mixer closed" error by recreating the BackgroundAudioPlayer
    try {
      this.currentPlayHandle = this.backgroundPlayer.play({ source: audioPath, volume }, false);
    } catch (playError) {
      const errorMsg = String(playError);

      // 🎧 MIXER-FIX: If mixer closed, recreate the player and retry
      if (errorMsg.includes('mixer') && errorMsg.includes('closed') && this.room?.isConnected) {
        log.info(
          { track: track.name, error: errorMsg },
          '🎧 [MIXER-FIX] Mixer closed during crossfade - recreating BackgroundAudioPlayer'
        );

        try {
          this.backgroundPlayer = await swapBackgroundPlayer(
            this.backgroundPlayer,
            () => new BackgroundAudioPlayer(),
            { room: this.room!, agentSession: this.agentSession ?? undefined }
          );

          this.currentPlayHandle = this.backgroundPlayer.play({ source: audioPath, volume }, false);
          log.info(
            { track: track.name },
            '🎧 [MIXER-FIX] ✅ Crossfade: recreated player and started playback'
          );
        } catch (retryError) {
          log.error(
            { error: String(retryError), track: track.name },
            '🎧 [MIXER-FIX] ❌ Crossfade failed even after recreating player'
          );
          this.cleanupTempFile(audioPath);
          this.state.isPlaying = false;
          this.state.currentTrack = null;
          this.events.emit('stateChange', 'stopped', track, isAmbient);
          return { success: false, previousTrack };
        }
      } else {
        log.error(
          {
            error: errorMsg,
            track: track.name,
            sessionId: this.sessionId,
            roomIsConnected: this.room?.isConnected,
          },
          '🚨 [CRASH-FIX] backgroundPlayer.play() threw during crossfade - room likely disconnected'
        );
        this.cleanupTempFile(audioPath);
        this.state.isPlaying = false;
        this.state.currentTrack = null;
        this.events.emit('stateChange', 'stopped', track, isAmbient);
        return { success: false, previousTrack };
      }
    }

    // Clean up the previous track's temp file
    if (previousAudioPath && previousAudioPath !== audioPath) {
      this.cleanupTempFile(previousAudioPath);
    }

    log.info(
      { track: track.name, artist: track.artist, volume, isAmbient },
      '🎧 Crossfade complete - new track playing!'
    );

    // Notify we're now playing the new track
    this.notifyStateChange('playing');

    // 🎧 Add to session history for DJ callbacks
    if (!isAmbient) {
      this.addToSessionHistory(track, true);
    }

    // Set up the fade-out timer for this new track
    // 🐛 FIX: Use ACTUAL duration from ffprobe, not hardcoded 30s
    const trackDuration = actualDurationMs;

    // 🐛 FIX: For short tracks, use 70% of duration instead of fixed 10s minimum
    const minFadeTime = Math.min(10000, trackDuration * 0.7);
    const fadeOutTime = Math.max(trackDuration - 5000, minFadeTime);

    log.info(
      {
        track: track.name,
        actualDurationMs,
        fadeOutTime,
      },
      '🎧 Scheduled fade timer with ACTUAL duration (crossfade)'
    );

    // 🐛 FIX: Reset track end handled flag for new track
    this.trackEndHandled = false;

    // 🐛 FIX: Clear any existing backup timer
    if (this.trackEndBackupTimer) {
      clearTimeout(this.trackEndBackupTimer);
      this.trackEndBackupTimer = null;
    }

    // 🐛 FIX: Removed isDucked check - same fix as playFromUrl
    const fadeTimer = setTimeout(() => {
      if (this.state.isPlaying && this.state.currentTrack?.name === track.name) {
        log.info(
          {
            track: track.name,
            isDucked: this.state.isDucked,
            actualDurationMs,
          },
          '🎧 DJ fade-out starting (crossfade) - notifying handlers'
        );
        this.notifyStateChange('fading');
      }
    }, fadeOutTime);

    // 🐛 FIX: Track timing for diagnostics (same as playFromUrl)
    const playbackStartTime = Date.now();

    // 🐛 FIX: Helper function to handle track end (used by waitForPlayout, backup timer, or error)
    const handleTrackEnd = (source: 'waitForPlayout' | 'backupTimer' | 'waitForPlayoutError') => {
      const elapsedMs = Date.now() - playbackStartTime;

      // Prevent double-firing
      if (this.trackEndHandled) {
        log.debug(
          { source, track: track.name, elapsedMs },
          '🎧 Track end already handled, skipping'
        );
        return;
      }
      this.trackEndHandled = true;

      // Clear both timers
      clearTimeout(fadeTimer);
      if (this.trackEndBackupTimer) {
        clearTimeout(this.trackEndBackupTimer);
        this.trackEndBackupTimer = null;
      }

      // 🐛 FIX: Log detailed timing info for debugging intermittent issues
      const timingInfo = {
        source,
        track: track.name,
        expectedDurationMs: trackDuration,
        actualElapsedMs: elapsedMs,
        driftMs: elapsedMs - trackDuration,
        sessionId: this.sessionId,
        context: 'crossfade',
      };

      if (source === 'backupTimer') {
        log.warn(
          timingInfo,
          '🎧 Track ended via BACKUP TIMER (crossfade) - waitForPlayout unreliable'
        );
      } else {
        log.info(timingInfo, '🎧 Track ended normally via waitForPlayout (crossfade)');
      }

      const endedTrack = this.state.currentTrack;
      const wasAmbient = this.state.isAmbientMode;

      // Mark track completed in history
      if (!wasAmbient) {
        this.markCurrentTrackCompleted();
      }

      this.onTrackEnded();

      // Emit trackEnded event to all listeners
      if (endedTrack) {
        this.events.emit('trackEnded', endedTrack, wasAmbient);
      }

      this.cleanupTempFile(audioPath);
    };

    // Handle track end
    // ⚠️ FIX: Add .catch() to handle fluent-ffmpeg "Output stream closed" errors
    if (this.currentPlayHandle) {
      void this.currentPlayHandle
        .waitForPlayout()
        .then(() => {
          // 🐛 FIX BUG-004: Check track name before handling to prevent stale handler from firing
          if (this.state.currentTrack?.name !== track.name) {
            log.debug(
              { expectedTrack: track.name, currentTrack: this.state.currentTrack?.name },
              '🎧 waitForPlayout fired for stale track in crossfade - ignoring'
            );
            return;
          }
          handleTrackEnd('waitForPlayout');
        })
        .catch((err: unknown) => {
          // fluent-ffmpeg can throw "Output stream closed" when tracks end abruptly
          // 🐛 FIX: Handle track end immediately instead of waiting for backup timer
          const elapsedMs = Date.now() - playbackStartTime;
          log.warn(
            { track: track.name, error: String(err), elapsedMs },
            '🎧 waitForPlayout error in crossfade - attempting immediate track end handling'
          );

          // Only handle if we haven't already (backup timer might have fired)
          if (!this.trackEndHandled && this.state.currentTrack?.name === track.name) {
            handleTrackEnd('waitForPlayoutError');
          }
        });
    }

    // 🐛 FIX: Backup timer in case waitForPlayout never resolves
    // Increased buffer from 2s to 3s to match playFromUrl
    const backupDelay = trackDuration + 3000;
    this.trackEndBackupTimer = setTimeout(() => {
      if (
        !this.trackEndHandled &&
        this.state.isPlaying &&
        this.state.currentTrack?.name === track.name
      ) {
        handleTrackEnd('backupTimer');
      }
    }, backupDelay);

    log.debug(
      { track: track.name, fadeOutTime, backupDelay },
      '🎧 Scheduled track timers (crossfade)'
    );

    return { success: true, previousTrack };
  }

  /**
   * Check if music is currently playing (for determining whether to crossfade)
   */
  isCurrentlyPlaying(): boolean {
    return this.state.isPlaying && this.state.currentTrack !== null;
  }

  /**
   * Get current track for DJ transition callouts
   */
  getCurrentPlayingTrack(): MusicTrack | null {
    return this.state.isPlaying ? this.state.currentTrack : null;
  }

  /**
   * Download audio from URL to temp file and apply DJ fade-out
   *
   * 🐛 FIX: Now returns BOTH the file path AND the actual duration detected via ffprobe.
   * This is critical because iTunes previews vary in length (not always 30s exactly).
   *
   * 🐛 FIX: Now handles local file paths (starting with /) by reading from filesystem
   * instead of fetching via HTTP. This fixes session sounds not playing.
   *
   * @param url - URL or local path of the audio file
   * @param trackName - Name of the track for logging
   * @param hintDurationMs - Optional duration hint from track metadata (fallback if ffprobe unavailable)
   * @returns Object with path and actualDurationMs, or null if download failed
   */
  private async downloadAudio(
    url: string,
    trackName: string,
    hintDurationMs?: number
  ): Promise<{ path: string; actualDurationMs: number } | null> {
    return downloadAndPrepareAudio({
      url,
      trackName,
      tempDir: this.tempDir,
      ffmpegAvailable: this.ffmpegAvailable,
      debug: DEBUG_MUSIC,
      hintDurationMs,
    });
  }

  /** Whether ffmpeg runs here, checked once per process: each spawn blocked a call 100+ ms. */
  private async checkFfmpegAvailability(): Promise<boolean> {
    return checkFfmpegAvailability();
  }

  private cleanupTempFile(filepath: string): void {
    cleanupTempAudioFile(filepath);
  }

  /**
   * Called when current track ends
   *
   * 🎧 CRITICAL: This method MUST notify 'stopped' state when no more tracks in queue.
   * The frontend relies on this to hide the Now Playing UI.
   *
   * Uses a while loop to skip tracks without previewUrl (avoids stack overflow when
   * many queued tracks have no preview).
   */
  private onTrackEnded(): void {
    // 🎤 Clear mid-song moment timer
    if (this.midSongMomentTimer) {
      clearTimeout(this.midSongMomentTimer);
      this.midSongMomentTimer = null;
    }

    // Iteratively skip tracks that have no previewUrl, then play first valid one or notify stopped
    while (this.state.queue.length > 0) {
      const nextTrack = this.state.queue.shift()!;
      if (!nextTrack.previewUrl) {
        log.warn({ track: nextTrack.name }, '🎧 Queue track has no previewUrl - skipping');
        continue;
      }

      log.info(
        {
          nextTrack: nextTrack.name,
          remainingInQueue: this.state.queue.length,
        },
        '🎧 Track ended - playing next in queue'
      );

      // 🐛 FIX: Reset trackEndHandled so the new track's backup timer can work
      this.trackEndHandled = false;
      // 🐛 FIX: Clear backup timer from previous track (playFromUrl will set a new one)
      if (this.trackEndBackupTimer) {
        clearTimeout(this.trackEndBackupTimer);
        this.trackEndBackupTimer = null;
      }
      // If playback fails, onTrackEnded() will be called again to try next (bounded by queue size)
      this.playFromUrl(nextTrack.previewUrl, nextTrack)
        .then((success) => {
          if (!success) {
            log.warn({ track: nextTrack.name }, '🎧 Queue track failed to play - trying next');
            this.onTrackEnded();
          }
        })
        .catch((err) => {
          log.error(
            { track: nextTrack.name, error: String(err) },
            '🎧 Queue playback error - trying next'
          );
          this.onTrackEnded();
        });
      return;
    }

    // Queue empty - notify stopped
    {
      // 🎧 FIX: Save track info BEFORE clearing for proper notification
      // This ensures DJ Booth and frontend receive the track that just ended
      const endedTrack = this.state.currentTrack;
      const wasAmbient = this.state.isAmbientMode;

      log.info(
        {
          track: endedTrack?.name,
          wasAmbient,
        },
        '🎧 Track ended - queue empty, notifying stopped'
      );

      // No more tracks - clear state
      this.state.isPlaying = false;
      this.state.currentTrack = null;
      this.state.isAmbientMode = false;
      this.currentPlayHandle = null;
      this.currentAudioPath = null;

      // ✨ CRITICAL: Notify 'stopped' state so frontend hides the Now Playing UI
      // This MUST happen even if endedTrack is null (defensive)
      if (this.onMusicStateChangeCallback) {
        log.debug(
          {
            hasCallback: true,
            track: endedTrack?.name,
          },
          '🎧 Calling onMusicStateChangeCallback with stopped'
        );
        this.onMusicStateChangeCallback('stopped', endedTrack, wasAmbient);
      } else {
        // This should never happen in normal operation
        log.warn(
          '🎧 No onMusicStateChangeCallback set - frontend will not be notified of track end!'
        );
      }
    }
  }

  /** Mid-song moment and track-end backup timers belong to the track that set them */
  private clearTrackTimers(): void {
    if (this.midSongMomentTimer) clearTimeout(this.midSongMomentTimer);
    if (this.trackEndBackupTimer) clearTimeout(this.trackEndBackupTimer);
    this.midSongMomentTimer = null;
    this.trackEndBackupTimer = null;
  }

  /**
   * Pause playback. A track still loading isn't playing yet: the pause is remembered and
   * holds it, paused, once loaded (Step 5 in playFromUrl).
   */
  pause(): void {
    const pausedTrack = this.state.currentTrack;

    this.clearTrackTimers();
    this.trackEndHandled = true; // Prevent backup timer from firing

    if (this.currentPlayHandle && !this.currentPlayHandle.done()) {
      this.currentPlayHandle.stop();
    } else this.pausedWhileLoading = true;
    this.state.isPlaying = false;

    log.info({ track: pausedTrack?.name }, '🎧 Music paused');

    // ✨ Notify frontend - pause state
    this.notifyStateChange('paused');
  }

  /**
   * Resume playback - replays the current track from the beginning
   * Note: BackgroundAudioPlayer doesn't support true seek/resume,
   * so we restart the track from the beginning
   */
  async resume(): Promise<void> {
    if (this.state.currentTrack && this.state.currentTrack.previewUrl) {
      log.debug(
        { track: this.state.currentTrack.name },
        'Resuming playback (replaying from start)'
      );
      await this.playFromUrl(this.state.currentTrack.previewUrl, this.state.currentTrack);
    } else {
      log.debug('No track to resume');
    }
  }

  /**
   * Stop playback completely
   *
   * 🎧 This is called when:
   * - User explicitly stops music (preserveQueue = false)
   * - A new track is about to play (preserveQueue = true) - internal call to clear current playback
   * - Session is ending (preserveQueue = false)
   *
   * @param preserveQueue - If true, keeps the queue intact (for internal track transitions).
   *                        If false (default), clears the queue (for user stop commands).
   */
  stop(preserveQueue = false): void {
    // 🎵 TRACE: Log who called stop() with stack trace
    const { stack } = new Error();
    const callerLine = stack?.split('\n')[2]?.trim() || 'unknown';
    log.info(
      {
        wasPlaying: this.state.isPlaying,
        currentTrack: this.state.currentTrack?.name,
        wasExplicitlyStoppedBefore: this.state.wasExplicitlyStopped,
        preserveQueue,
        callerLen: callerLine.length,
      },
      '🛑 [STOP-TRACE] stop() called'
    );

    const wasPlaying = this.state.isPlaying;
    const stoppedTrack = this.state.currentTrack;
    const wasAmbient = this.state.isAmbientMode;
    const queuedTracks = this.state.queue.length;

    this.clearTrackTimers();
    this.trackEndHandled = true; // Prevent backup timer from firing

    if (this.currentPlayHandle && !this.currentPlayHandle.done()) {
      this.currentPlayHandle.stop();
    }

    this.state.isPlaying = false;
    this.state.currentTrack = null;
    this.state.isAmbientMode = false;

    // 🐛 FIX: Only clear the queue on explicit user stop, NOT on internal track transitions
    // When preserveQueue=true, we're just stopping current playback to start a new track
    if (!preserveQueue) {
      this.state.queue = [];
    }

    this.currentPlayHandle = null;
    this.currentAudioPath = null;

    // 🎧 FIX: Only mark as explicit stop when queue is cleared (user stop)
    // Internal stops (preserveQueue=true) shouldn't mark as explicit
    if (!preserveQueue) {
      this.state.wasExplicitlyStopped = true;
      this.state.explicitStopTime = Date.now();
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

    // ✨ Notify frontend - stop dancing and hide Now Playing UI
    // 🐛 FIX: Pass saved track info to callbacks so they can check track name
    // Before this fix, notifyStateChange() passed null track (because state was
    // already cleared) which caused session sounds (like connect.mp3) to trigger
    // "Music Ended" phrases because the track?.name.startsWith('sound-') check
    // returned undefined (falsy). Now we emit with saved track info.
    // Only emit stopped if this is an explicit stop (not internal transition)
    if (!preserveQueue) {
      this.events.emit('stateChange', 'stopped', stoppedTrack, wasAmbient);
    }
  }

  /**
   * Skip to next track
   */
  skip(): void {
    // 🐛 FIX: Preserve queue when skipping - we want to play the NEXT track in queue
    this.stop(true); // Stop current but keep queue
    this.onTrackEnded(); // This will play the next track in queue
  }

  /**
   * Add track to queue
   */
  addToQueue(track: MusicTrack): void {
    this.state.queue.push(track);
    log.debug({ track: track.name }, 'Added to queue');
  }

  /**
   * Duck the music (lower volume) when agent starts speaking
   *
   * STRATEGY: Since BackgroundAudioPlayer doesn't support real-time volume changes,
   * we use a "smart pause" approach for a natural experience:
   * - If playing ambient/thinking music → pause it (it's meant to be interrupted)
   * - If playing user-requested music → keep it playing but at low background volume
   *   (the default 30% volume is already low enough to not interfere with speech)
   *
   * This creates a natural "the music fades into background" effect.
   */
  /**
   * Duck the music (lower volume) when agent starts speaking
   *
   * ARCHITECTURE NOTE:
   * Backend (LiveKit BackgroundAudioPlayer) cannot do real-time volume changes.
   * The REAL ducking happens on the FRONTEND via Web Audio API GainNode.
   * See: apps/web/src/services/music-audio.controller.ts
   *
   * This method:
   * 1. Sets state for tracking
   * 2. Pauses ambient music (it's meant to fill silence)
   * 3. Notifies frontend to duck via 'ducking' state
   */
  duck(): void {
    if (!this.state.isDucked) {
      this.state.isDucked = true;

      // For ambient music, pause it - it's meant to fill silence, not compete with speech
      if (this.state.isAmbientMode && this.state.isPlaying) {
        this.pause();
        log.debug('🔉 Paused ambient music during agent speech');
      } else if (this.state.isPlaying) {
        // For user-requested music: notify frontend to duck via Web Audio GainNode
        // The frontend MusicAudioController handles the actual volume reduction
        this.notifyStateChange('ducking');
        log.debug(
          {
            track: this.state.currentTrack?.name,
          },
          '🔉 Music ducking - frontend Web Audio will handle volume'
        );
      }
    }
  }

  /**
   * Unduck the music (restore volume) when agent stops speaking
   *
   * The REAL unduck happens on the frontend via Web Audio API.
   * This notifies the frontend to restore volume.
   */
  unduck(): void {
    if (this.state.isDucked) {
      const wasAmbientPaused = this.state.isAmbientMode && !this.state.isPlaying;
      this.state.isDucked = false;

      if (wasAmbientPaused) {
        // Don't auto-resume ambient - let the silence detector decide
        log.debug('🔊 Agent finished speaking (ambient music will resume if silence continues)');
      } else if (this.state.isPlaying) {
        // Notify frontend to restore volume via Web Audio GainNode
        this.notifyStateChange('playing');
        log.debug(
          {
            track: this.state.currentTrack?.name,
          },
          '🔊 Music unduck - frontend Web Audio will restore volume'
        );
      }
    }
  }

  /**
   * Set volume (0-1)
   *
   * NOTE: BackgroundAudioPlayer does NOT support real-time volume changes.
   * This method updates the volume for the NEXT track that plays.
   * For ducking during playback, we use pause/resume strategies instead.
   * See duck() and unduck() methods for runtime volume control.
   *
   * @param volume - Target volume (0-1), will apply to next playback
   */
  setVolume(volume: number): void {
    this.state.volume = Math.max(0, Math.min(1, volume));
    log.debug(
      { volume: Math.round(this.state.volume * 100) },
      'Volume set (applies to next track)'
    );
  }

  /**
   * Get current volume setting (0-1)
   */
  getVolume(): number {
    return this.state.volume;
  }

  /**
   * Get current state
   */
  getState(): MusicPlayerState {
    return { ...this.state };
  }

  /**
   * Check if playing
   */
  isPlaying(): boolean {
    return this.state.isPlaying;
  }

  /**
   * Check if music was explicitly stopped by user (vs ended naturally)
   * Used by ThinkingMusicController to avoid auto-playing ambient music
   * after user asked to stop music.
   *
   * The flag is cleared when:
   * - User explicitly asks to play new music (non-ambient)
   * - 5 minutes pass since explicit stop (cooldown period)
   */
  wasExplicitlyStopped(): boolean {
    if (!this.state.wasExplicitlyStopped) return false;

    // 🎧 FIX: Auto-clear after 5 minutes - user probably forgot they stopped it
    const EXPLICIT_STOP_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes
    if (
      this.state.explicitStopTime &&
      Date.now() - this.state.explicitStopTime > EXPLICIT_STOP_COOLDOWN_MS
    ) {
      this.state.wasExplicitlyStopped = false;
      this.state.explicitStopTime = null;
      log.debug('🎧 Explicit stop cooldown expired - allowing thinking music again');
      return false;
    }

    return true;
  }

  /**
   * Clear explicit stop flag (e.g., when user asks for music again)
   */
  clearExplicitStop(): void {
    this.state.wasExplicitlyStopped = false;
    this.state.explicitStopTime = null;
    log.debug('🎧 Explicit stop flag cleared');
  }

  /**
   * Get current track
   */
  getCurrentTrack(): MusicTrack | null {
    return this.state.currentTrack;
  }

  /**
   * Check if initialized
   */
  isInitialized(): boolean {
    return this.state.isInitialized;
  }

  /**
   * Cleanup
   */
  async dispose(): Promise<void> {
    // 🚨 RACE-FIX: Set isDisposed FIRST to prevent "mixer has been closed" errors
    // Any in-flight play() calls will check this flag and abort early
    this.isDisposed = true;

    log.debug(
      {
        sessionId: this.sessionId,
        wasInitialized: this.state.isInitialized,
        wasPlaying: this.state.isPlaying,
        currentTrack: this.state.currentTrack?.name,
      },
      '🎵 Disposing music player'
    );

    // 🎧 BETTER THAN HUMAN: Send 'stopped' state BEFORE removing listeners
    // This ensures the frontend Now Playing UI receives the stop signal
    // even during disconnect cleanup. The safety timer is a fallback,
    // but proactive notification is the "superhuman" standard.
    if (this.state.isPlaying && this.onMusicStateChangeCallback) {
      const stoppedTrack = this.state.currentTrack;
      const wasAmbient = this.state.isAmbientMode;
      log.info(
        { track: stoppedTrack?.name, wasAmbient },
        '🎧 [DISPOSE] Sending final stopped state before cleanup'
      );
      try {
        this.onMusicStateChangeCallback('stopped', stoppedTrack, wasAmbient);
      } catch (err) {
        // Best-effort - don't let callback errors block cleanup
        log.debug(
          { error: String(err) },
          '🎧 [DISPOSE] State callback error (expected if room closed)'
        );
      }
    }

    // Now remove listeners to prevent any further notifications
    this.events.removeAllListeners();
    this.onTrackEndedCallback = null;
    this.onMusicStateChangeCallback = null;
    this.onMidSongMomentCallback = null;

    this.stop();
    this.state.queue = [];

    // 🚨 RACE-FIX: Clear play handle to signal cancellation to any pending operations
    this.currentPlayHandle = null;

    // 🚨 RACE-FIX: Small delay to let in-flight async operations see isDisposed flag
    // and abort before we close the mixer. Without this, BackgroundAudioPlayer's
    // internal async Task can try to add to the mixer after we close it.
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 100);
    });

    // Close background player (handle room already closed gracefully)
    if (this.backgroundPlayer) {
      try {
        await this.backgroundPlayer.close();
      } catch (err) {
        // Room may already be closed - this is fine during cleanup
        log.debug(
          { error: String(err) },
          'Background player close error (expected during room cleanup)'
        );
      }
      this.backgroundPlayer = null;
    }

    // Clean up temp directory
    try {
      const files = fs.readdirSync(this.tempDir);
      for (const file of files) {
        fs.unlinkSync(path.join(this.tempDir, file));
      }
    } catch {
      // Ignore cleanup errors
    }

    // 🐛 FIX: Reset all initialization state to prevent singleton pollution
    this.state.isInitialized = false;
    this.initializationPromise = null;
    this.initializationResolve = null;
    this.sessionId = null;
    this.room = null;
    this.agentSession = null;
    this.sessionHistory.clear();
    this.currentUserMood = undefined;

    log.debug('Music player disposed and reset');
  }
}

// ============================================================================
// SINGLETON INSTANCE
// ============================================================================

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

/**
 * Reset the music player singleton.
 *
 * 🐛 FIX: This is now async to properly await dispose() and prevent race conditions.
 * Previously, dispose() was fire-and-forget which could cause issues if
 * getMusicPlayer() was called before dispose completed.
 */
export async function resetMusicPlayer(ownerSessionId?: string): Promise<void> {
  // A worker process runs its calls one after another, and a call's cleanup
  // can finish after the next call has set the player up: resetting then
  // disposed the new call's player, so its music never played (dev evals,
  // 2026-09-29). With an owner given, only that call's player is disposed.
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
    musicPlayerInstance = null; // Clear first to prevent new calls from using it
    await instanceToDispose.dispose();
  }
}

/** True when there's no owner to check, or the player was set up for that session. */
export function isMusicPlayerOwnedBy(sessionId?: string): boolean {
  if (!sessionId || !musicPlayerInstance) return true;
  const current = musicPlayerInstance.getSessionId();
  return !current || current === sessionId;
}

/**
 * Initialize the music player with a LiveKit room and agent session
 * Call this from the agent when the session starts
 *
 * @param room - The LiveKit room to publish audio to
 * @param agentSession - Optional agent session for proper audio integration
 * @param sessionId - Optional session ID to detect singleton pollution across sessions
 */
export async function initializeMusicPlayer(
  room: Room,
  agentSession?: AgentSession,
  sessionId?: string
): Promise<void> {
  const player = getMusicPlayer();
  await player.initialize(room, agentSession, sessionId);
}

/**
 * Check if music playback is available for the current session.
 *
 * This is useful for tools to check BEFORE attempting playback,
 * so they can return a clear message to the LLM that music isn't available
 * (rather than trying and failing with vague error messages).
 *
 * @returns Object with availability status and reason
 */
export function isMusicAvailable(): { available: boolean; reason: string } {
  return checkMusicAvailability(musicPlayerInstance);
}
