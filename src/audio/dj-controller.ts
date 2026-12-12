/**
 * DJ Controller - Single Source of Truth for Music/DJ State
 *
 * This is the central state machine that coordinates all music/DJ functionality.
 * All music-related state lives here. External systems issue commands and subscribe
 * to events - they do NOT manage their own music state.
 *
 * Architecture:
 * - State Machine: Idle → Playing → Ducking → Fading → Stopped
 * - Command Pattern: External entities issue commands, controller handles transitions
 * - Event Emitter: Subscribers react to state changes
 * - Unidirectional Flow: Commands in, events out - no circular dependencies
 *
 * @module audio/dj-controller
 */

import { EventEmitter } from 'events';
import { flagOn, type Env } from '../config/env-flag.js';
import { createLogger } from '../utils/safe-logger.js';
import type { MusicTrack, MusicState } from './music-player.js';

const log = createLogger({ module: 'DJController' });

const MIN_TRACK_BPM = 50;
const MAX_TRACK_BPM = 180;

function normalizeTrackBpm(bpm: unknown): number | null {
  if (typeof bpm !== 'number' || !Number.isFinite(bpm)) return null;
  if (bpm < MIN_TRACK_BPM || bpm > MAX_TRACK_BPM) return null;
  return bpm;
}

// ============================================================================
// STATE MACHINE TYPES
// ============================================================================

/**
 * DJ Controller States
 *
 * The state machine has these states:
 * - idle: No music playing, dead air detection active
 * - playing: Music at full volume, DJ interjections enabled
 * - ducking: Music at reduced volume (agent/user speaking), NO interjections
 * - fading: Track ending soon (~5s left), outro speech scheduled
 * - paused: Playback paused by user
 * - stopped: Track ended, cleanup in progress
 * - changing: Crossfade between tracks in progress
 */
export type DJState = 'idle' | 'playing' | 'ducking' | 'fading' | 'paused' | 'stopped' | 'changing';

/**
 * Commands that can be issued to the DJ Controller
 */
export type DJCommand =
  | { type: 'PLAY_TRACK'; track: MusicTrack & { bpm?: number }; isAmbient?: boolean; bpm?: number }
  | { type: 'STOP' }
  | { type: 'PAUSE' }
  | { type: 'RESUME' }
  | { type: 'SKIP' }
  | { type: 'DUCK'; reason: DuckReason }
  | { type: 'UNDUCK' }
  | { type: 'TRACK_NEAR_END' }
  | { type: 'TRACK_ENDED' }
  | { type: 'AGENT_SPEAKING_START' }
  | { type: 'AGENT_SPEAKING_END' }
  | { type: 'USER_SPEAKING_START' }
  | { type: 'USER_SPEAKING_END' }
  | { type: 'CLEANUP' };

/**
 * Reasons for ducking audio
 */
export type DuckReason = 'agent_speaking' | 'user_speaking' | 'external' | 'game';

/**
 * Events emitted by the DJ Controller
 */
export type DJEvent =
  | { type: 'state_changed'; from: DJState; to: DJState; track: MusicTrack | null }
  | { type: 'track_started'; track: MusicTrack; isAmbient: boolean }
  | { type: 'track_ended'; track: MusicTrack; wasSkipped: boolean; wasAmbient: boolean }
  | { type: 'ducking_started'; reason: DuckReason }
  | { type: 'ducking_ended' }
  | { type: 'fading_started'; track: MusicTrack }
  | { type: 'should_speak_intro'; track: MusicTrack }
  | { type: 'should_speak_outro'; track: MusicTrack }
  | { type: 'should_interject'; track: MusicTrack; momentType: 'buildup' | 'drop' | 'appreciation' }
  | { type: 'bpm_changed'; bpm: number | null; track: MusicTrack | null }
  | { type: 'error'; message: string; command?: DJCommand };

/** Full state snapshot for the DJ Controller */
export interface DJControllerState {
  state: DJState;
  currentTrack: MusicTrack | null;
  isAmbient: boolean;
  isAgentSpeaking: boolean;
  isUserSpeaking: boolean;
  duckReason: DuckReason | null;
  trackStartTime: number | null;
  trackDuration: number | null;
  wasExplicitlyStopped: boolean;
  explicitStopTime: number | null;
  sessionId: string | null;
  isInitialized: boolean;
  /** Bounded track BPM (50..180) when ALIVE_GUEST_REACTIONS is on and non-ambient track plays, else null */
  currentBpm?: number | null;
}

/**
 * Configuration for DJ Controller
 */
export interface DJControllerConfig {
  /** Persona ID for persona-aware DJ behavior */
  personaId: string;
  /** Session ID for logging and tracking */
  sessionId: string;
  /** User ID for preference learning */
  userId?: string;
}

// ============================================================================
// VALID STATE TRANSITIONS
// ============================================================================

/**
 * State transition table - defines which transitions are valid
 * Key: current state, Value: set of valid next states
 */
const VALID_TRANSITIONS: Record<DJState, Set<DJState>> = {
  // Playback can start or resume while someone is speaking, so those states may enter ducking (#4400)
  idle: new Set(['playing', 'ducking', 'changing']),
  playing: new Set(['ducking', 'fading', 'paused', 'stopped', 'changing', 'idle']),
  ducking: new Set(['playing', 'fading', 'paused', 'stopped', 'changing', 'idle']),
  fading: new Set(['playing', 'stopped', 'ducking', 'idle']),
  paused: new Set(['playing', 'ducking', 'stopped', 'idle']),
  stopped: new Set(['idle', 'playing', 'ducking']),
  changing: new Set(['playing', 'ducking', 'stopped', 'idle']),
};

// DJ Controller class — single source of truth for music/DJ state per session.
export class DJController extends EventEmitter {
  private _state: DJControllerState;
  private config: DJControllerConfig | null = null;
  private _pendingTransitionTimer: ReturnType<typeof setTimeout> | null = null;
  private _activeTrackBpm: number | null = null;
  private readonly _env: Env | undefined;

  constructor(env?: Env) {
    super();
    this._env = env;
    this._state = this.getInitialState();
  }

  // ==========================================================================
  // INITIALIZATION
  // ==========================================================================

  /**
   * Initialize the controller for a session
   */
  initialize(config: DJControllerConfig): void {
    // Check for session change
    if (this._state.sessionId && this._state.sessionId !== config.sessionId) {
      log.warn(
        { oldSession: this._state.sessionId, newSession: config.sessionId },
        'Session change detected - resetting DJ controller'
      );
      this.reset();
    }

    this.config = config;
    this._state.sessionId = config.sessionId;
    this._state.isInitialized = true;

    log.info(
      { sessionId: config.sessionId, personaId: config.personaId },
      'DJ Controller initialized'
    );
  }

  /**
   * Reset the controller to initial state
   */
  reset(): void {
    const oldState = this._state.state;
    if (this._pendingTransitionTimer) {
      clearTimeout(this._pendingTransitionTimer);
      this._pendingTransitionTimer = null;
    }
    this._activeTrackBpm = null;
    this._state = this.getInitialState();

    if (oldState !== 'idle') {
      log.info({ from: oldState, to: 'idle' }, 'DJ Controller reset');
    }
  }

  private isBpmEnabled(): boolean {
    return flagOn('ALIVE_GUEST_REACTIONS', this._env);
  }

  private setBpm(next: number | null, track: MusicTrack | null): void {
    if (!this.isBpmEnabled()) {
      this._state.currentBpm = null;
      return;
    }
    const prev = this._state.currentBpm ?? null;
    this._state.currentBpm = next;
    if (prev !== next) {
      this.emitEvent({ type: 'bpm_changed', bpm: next, track });
    }
  }

  private getInitialState(): DJControllerState {
    return {
      state: 'idle',
      currentTrack: null,
      isAmbient: false,
      isAgentSpeaking: false,
      isUserSpeaking: false,
      duckReason: null,
      trackStartTime: null,
      trackDuration: null,
      wasExplicitlyStopped: false,
      explicitStopTime: null,
      sessionId: null,
      isInitialized: false,
      currentBpm: null,
    };
  }

  // ==========================================================================
  // COMMAND DISPATCH (Main Entry Point)
  // ==========================================================================

  /**
   * Dispatch a command to the state machine
   *
   * This is the ONLY way to change state. All external systems should use this.
   */
  dispatch(command: DJCommand): void {
    const prevState = this._state.state;

    try {
      switch (command.type) {
        case 'PLAY_TRACK':
          this.handlePlayTrack(command.track, command.isAmbient ?? false, command.bpm);
          break;

        case 'STOP':
          this.handleStop(true); // explicit stop
          break;

        case 'PAUSE':
          this.handlePause();
          break;

        case 'RESUME':
          this.handleResume();
          break;

        case 'SKIP':
          this.handleSkip();
          break;

        case 'DUCK':
          this.handleDuck(command.reason);
          break;

        case 'UNDUCK':
          this.handleUnduck();
          break;

        case 'TRACK_NEAR_END':
          this.handleTrackNearEnd();
          break;

        case 'TRACK_ENDED':
          this.handleTrackEnded();
          break;

        case 'AGENT_SPEAKING_START':
          this._state.isAgentSpeaking = true;
          this.handleDuck('agent_speaking');
          break;

        case 'AGENT_SPEAKING_END':
          this._state.isAgentSpeaking = false;
          if (!this._state.isUserSpeaking) {
            this.handleUnduck();
          }
          break;

        case 'USER_SPEAKING_START':
          this._state.isUserSpeaking = true;
          this.handleDuck('user_speaking');
          break;

        case 'USER_SPEAKING_END':
          this._state.isUserSpeaking = false;
          if (!this._state.isAgentSpeaking) {
            this.handleUnduck();
          }
          break;

        case 'CLEANUP':
          this.handleCleanup();
          break;

        default:
          log.warn({ command }, 'Unknown command type');
      }
    } catch (error) {
      log.error({ error: String(error), command, prevState }, 'Error handling command');
      this.emitEvent({ type: 'error', message: String(error), command });
    }
  }

  // ==========================================================================
  // COMMAND HANDLERS
  // ==========================================================================

  private handlePlayTrack(
    track: MusicTrack & { bpm?: number },
    isAmbient: boolean,
    explicitBpm?: number
  ): void {
    const prevState = this._state.state;

    // If already playing, treat as track change
    if (prevState === 'playing' || prevState === 'ducking') {
      this.transitionTo('changing', 'handlePlayTrack');
    }

    // Update state
    this._state.currentTrack = track;
    this._state.isAmbient = isAmbient;
    this._state.trackStartTime = Date.now();
    this._state.trackDuration = track.duration ?? 30000;
    this._state.wasExplicitlyStopped = false;
    this._state.explicitStopTime = null;
    this._activeTrackBpm = isAmbient ? null : normalizeTrackBpm(explicitBpm ?? track.bpm);

    // Transition to playing (or ducking if someone is speaking)
    if (this._state.isAgentSpeaking || this._state.isUserSpeaking) {
      this.transitionTo('ducking', 'handlePlayTrack');
      this._state.duckReason = this._state.isAgentSpeaking ? 'agent_speaking' : 'user_speaking';
    } else {
      this.transitionTo('playing', 'handlePlayTrack');
    }

    // Emit events
    this.emitEvent({ type: 'track_started', track, isAmbient });
    this.setBpm(this._activeTrackBpm, track);

    // Only emit intro speech event if not ambient and not already ducking
    if (!isAmbient && this._state.state === 'playing') {
      this.emitEvent({ type: 'should_speak_intro', track });
    }

    log.info(
      {
        track: track.name,
        artist: track.artist,
        isAmbient,
        duration: this._state.trackDuration,
        state: this._state.state,
      },
      'Track started'
    );
  }

  private handleStop(explicit: boolean): void {
    const prevState = this._state.state;
    const track = this._state.currentTrack;

    if (prevState === 'idle' || prevState === 'stopped') {
      return; // Already stopped
    }

    if (explicit) {
      this._state.wasExplicitlyStopped = true;
      this._state.explicitStopTime = Date.now();
    }

    this.transitionTo('stopped', 'handleStop');

    if (track) {
      const wasSkipped = prevState !== 'fading'; // If we weren't fading, it was skipped
      this.emitEvent({
        type: 'track_ended',
        track,
        wasSkipped,
        wasAmbient: this._state.isAmbient,
      });
    }

    // Clear track state
    this._state.currentTrack = null;
    this._state.trackStartTime = null;
    this._state.trackDuration = null;
    this._state.duckReason = null;
    this._activeTrackBpm = null;
    this.setBpm(null, null);

    log.info({ track: track?.name, explicit, prevState }, 'Music stopped');

    // Transition to idle after a short delay
    if (this._pendingTransitionTimer) {
      clearTimeout(this._pendingTransitionTimer);
    }
    this._pendingTransitionTimer = setTimeout(() => {
      this._pendingTransitionTimer = null;
      if (this._state.state === 'stopped') {
        this.transitionTo('idle', 'handleStop');
      }
    }, 100);
  }

  private handlePause(): void {
    if (this._state.state !== 'playing' && this._state.state !== 'ducking') {
      return;
    }

    this.transitionTo('paused', 'handlePause');
    this.setBpm(null, null);
    log.info({ track: this._state.currentTrack?.name }, 'Music paused');
  }

  private handleResume(): void {
    if (this._state.state !== 'paused') {
      return;
    }

    // Resume to appropriate state based on speaking status
    if (this._state.isAgentSpeaking || this._state.isUserSpeaking) {
      this.transitionTo('ducking', 'handleResume');
    } else {
      this.transitionTo('playing', 'handleResume');
    }

    this.setBpm(this._state.isAmbient ? null : this._activeTrackBpm, this._state.currentTrack);
    log.info({ track: this._state.currentTrack?.name }, 'Music resumed');
  }

  private handleSkip(): void {
    const track = this._state.currentTrack;
    if (!track) return;

    this.emitEvent({
      type: 'track_ended',
      track,
      wasSkipped: true,
      wasAmbient: this._state.isAmbient,
    });

    // Clear current track, wait for next PLAY_TRACK command
    this.transitionTo('stopped', 'handleSkip');
    this._state.currentTrack = null;
    this._activeTrackBpm = null;
    this.setBpm(null, null);

    log.info({ track: track.name }, 'Track skipped');
  }

  private handleDuck(reason: DuckReason): void {
    const currentState = this._state.state;

    // Already ducking - just update reason if different
    if (currentState === 'ducking') {
      if (this._state.duckReason !== reason) {
        const prevReason = this._state.duckReason;
        this._state.duckReason = reason;
        log.debug({ reason, prevReason }, 'Duck reason updated');
      }
      return;
    }

    // Can only duck from playing or fading state
    if (currentState !== 'playing' && currentState !== 'fading') return;

    this._state.duckReason = reason;
    this.transitionTo('ducking', 'handleDuck');

    this.emitEvent({ type: 'ducking_started', reason });

    log.debug({ reason, from: currentState }, 'Music ducking');
  }

  private handleUnduck(): void {
    if (this._state.state !== 'ducking') {
      return;
    }

    // Don't unduck if someone is still speaking
    if (this._state.isAgentSpeaking || this._state.isUserSpeaking) {
      return;
    }

    this._state.duckReason = null;
    this.transitionTo('playing', 'handleUnduck');

    this.emitEvent({ type: 'ducking_ended' });

    log.debug({ track: this._state.currentTrack?.name }, 'Music unduck');
  }

  private handleTrackNearEnd(): void {
    if (this._state.state !== 'playing' && this._state.state !== 'ducking') {
      return;
    }

    const track = this._state.currentTrack;
    if (!track || this._state.isAmbient) {
      return; // Don't announce ambient music endings
    }

    this.transitionTo('fading', 'handleTrackNearEnd');

    this.emitEvent({ type: 'fading_started', track });
    this.emitEvent({ type: 'should_speak_outro', track });

    log.info({ track: track.name }, 'Track fading - outro scheduled');
  }

  private handleTrackEnded(): void {
    this.handleStop(false); // Not explicit
  }

  private handleCleanup(): void {
    if (this._pendingTransitionTimer) {
      clearTimeout(this._pendingTransitionTimer);
      this._pendingTransitionTimer = null;
    }
    this.reset();
    log.info('DJ Controller cleaned up');
  }

  // ==========================================================================
  // STATE TRANSITIONS
  // ==========================================================================

  private transitionTo(newState: DJState, by: string): void {
    const prevState = this._state.state;

    if (prevState === newState) {
      return;
    }

    // Validate transition
    if (!VALID_TRANSITIONS[prevState].has(newState)) {
      log.warn({ from: prevState, to: newState, by }, 'Invalid state transition attempted');
      return;
    }

    this._state.state = newState;

    // Emit state change event
    this.emitEvent({
      type: 'state_changed',
      from: prevState,
      to: newState,
      track: this._state.currentTrack,
    });

    log.info(
      {
        from: prevState,
        to: newState,
        track: this._state.currentTrack?.name,
        isAmbient: this._state.isAmbient,
      },
      'State transition'
    );
  }

  // ==========================================================================
  // EVENT EMISSION
  // ==========================================================================

  private emitEvent(event: DJEvent): void {
    this.emit(event.type, event);
    this.emit('*', event); // Wildcard for logging/debugging
  }

  // ==========================================================================
  // STATE QUERIES (Read-only access to state)
  // ==========================================================================

  /** Get a snapshot of the current state */
  getState(): Readonly<DJControllerState> {
    return {
      ...this._state,
      currentBpm: this.isBpmEnabled() ? (this._state.currentBpm ?? null) : null,
    };
  }

  /** Current track BPM (50..180) when ALIVE_GUEST_REACTIONS is on and non-ambient track plays, else null */
  getCurrentBpm(): number | null {
    return this.isBpmEnabled() ? (this._state.currentBpm ?? null) : null;
  }

  /** Check if music is currently active (playing, ducking, fading, or changing) */
  isMusicActive(): boolean {
    return (
      this._state.state === 'playing' ||
      this._state.state === 'ducking' ||
      this._state.state === 'fading' ||
      this._state.state === 'changing'
    );
  }

  /** Check if music is playing at full volume */
  isMusicPlaying(): boolean {
    return this._state.state === 'playing';
  }

  /** Check if music is currently ducked */
  isDucking(): boolean {
    return this._state.state === 'ducking';
  }

  /** Check if music is in fade-out state */
  isFading(): boolean {
    return this._state.state === 'fading';
  }

  /** Get the current track */
  getCurrentTrack(): MusicTrack | null {
    return this._state.currentTrack;
  }

  /** Check if current music is ambient/thinking music */
  isAmbientMusic(): boolean {
    return this._state.isAmbient;
  }

  /** Check if music was explicitly stopped by user */
  wasExplicitlyStopped(): boolean {
    return this._state.wasExplicitlyStopped;
  }

  /** Get time elapsed since track started (ms) */
  getTrackElapsedTime(): number {
    if (!this._state.trackStartTime) return 0;
    return Date.now() - this._state.trackStartTime;
  }

  /** Get time remaining in track (ms) */
  getTrackRemainingTime(): number {
    if (!this._state.trackStartTime || !this._state.trackDuration) return 0;
    return Math.max(0, this._state.trackDuration - this.getTrackElapsedTime());
  }

  /** Get the persona ID for this session */
  getPersonaId(): string {
    return this.config?.personaId ?? 'ferni';
  }

  /** Get the session ID */
  getSessionId(): string | null {
    return this._state.sessionId;
  }

  /** Convert current state to legacy MusicState for backward compatibility */
  toLegacyMusicState(): MusicState {
    return this._state.state;
  }
}

// Session-scoped DJController registry (preferred) + deprecated process-global fallback.
const sessionControllers = new Map<string, DJController>();
let djControllerInstance: DJController | null = null;

export function getSessionDJController(sessionId: string): DJController {
  let controller = sessionControllers.get(sessionId);
  if (!controller) {
    controller = new DJController();
    sessionControllers.set(sessionId, controller);
    log.info({ sessionId }, 'Session DJ Controller created');
  }
  return controller;
}

export function hasSessionDJController(sessionId: string): boolean {
  return sessionControllers.has(sessionId);
}

export function resetSessionDJController(sessionId: string): void {
  const controller = sessionControllers.get(sessionId);
  if (controller) {
    controller.reset();
    controller.removeAllListeners();
    sessionControllers.delete(sessionId);
    log.info({ sessionId }, 'Session DJ Controller reset');
  }
}

export function getDJController(sessionId?: string): DJController {
  if (sessionId) return getSessionDJController(sessionId);
  if (!djControllerInstance) {
    djControllerInstance = new DJController();
    log.info('DJ Controller singleton created');
  }
  return djControllerInstance;
}

export function resetDJController(sessionId?: string): void {
  if (sessionId) {
    resetSessionDJController(sessionId);
    return;
  }
  if (djControllerInstance) {
    djControllerInstance.reset();
    djControllerInstance.removeAllListeners();
    djControllerInstance = null;
    log.info('DJ Controller singleton reset');
  }
}

export function isDJControllerInitialized(sessionId?: string): boolean {
  if (sessionId) return sessionControllers.get(sessionId)?.getState().isInitialized ?? false;
  return djControllerInstance?.getState().isInitialized ?? false;
}
