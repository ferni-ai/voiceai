/**
 * What the Director carries from one reply to the next: the previous reply's
 * emotion and speed, for turn-to-turn smoothing.
 *
 * Keyed by session AND persona, so a handoff inside one session starts the
 * new persona fresh instead of inheriting the last one's emotion and pace,
 * and never shared between sessions (the gateway builds a new TTS node per
 * reply, so state cannot live in the node). cleanupSpeechSession() clears a
 * session's entries when it ends (session-mgmt/session-cleanup.ts); as a
 * backstop the map is bounded and drops the least recently used entry past
 * the cap. Same keyed-by-session pattern as output-control/speech-context.ts.
 *
 * @module speech/tts-gateway/director/session-state
 */

import { resetLaughterSession } from '../../adaptive-ssml/contextual-laughter.js';
import { forgetCallerTurns } from '../../adaptive-ssml/heavy-moment.js';
import type { ComedicBeatCadence } from './pauses.js';

export interface CarryOver {
  emotion?: string;
  speed: number;
  /** The previous reply's attuned loudness (attune.ts); absent when attunement is off. */
  volume?: number;
  /** Replies since the last opening sigh / breath (nonverbal.ts cooldowns). */
  sinceSigh?: number;
  sinceBreath?: number;
}

const DEFAULT: CarryOver = { speed: 1 };
const DEFAULT_COMEDIC_CADENCE: ComedicBeatCadence = { beatsUsed: 0, turnsSeen: 0 };

const keyOf = (sessionId: string, personaId = ''): string => `${sessionId}\u0000${personaId}`;

export class DirectorSessions {
  private readonly states = new Map<string, CarryOver>();
  private readonly comedicBeats = new Map<string, ComedicBeatCadence>();

  constructor(private readonly maxSessions = 1000) {}

  get size(): number {
    return this.states.size;
  }

  get(sessionId: string, personaId?: string): CarryOver {
    const key = keyOf(sessionId, personaId);
    const state = this.states.get(key);
    if (!state) return { ...DEFAULT };
    // Re-insert to mark as most recently used.
    this.states.delete(key);
    this.states.set(key, state);
    return { ...state };
  }

  update(sessionId: string, personaId: string | undefined, state: CarryOver): void {
    const key = keyOf(sessionId, personaId);
    this.states.delete(key);
    this.states.set(key, { ...state });
    while (this.states.size > this.maxSessions) {
      const oldest = this.states.keys().next().value;
      if (oldest === undefined) break;
      this.states.delete(oldest);
    }
  }

  /** Per-call comedic beat cadence state (survives persona handoffs within a call). */
  getComedicBeatCadence(sessionId: string): ComedicBeatCadence {
    const state = this.comedicBeats.get(sessionId);
    if (!state) return { ...DEFAULT_COMEDIC_CADENCE };
    this.comedicBeats.delete(sessionId);
    this.comedicBeats.set(sessionId, state);
    return { ...state };
  }

  /** Record updated comedic beat cadence for a call (bounded LRU). */
  updateComedicBeatCadence(sessionId: string, cadence: ComedicBeatCadence): void {
    this.comedicBeats.delete(sessionId);
    this.comedicBeats.set(sessionId, { ...cadence });
    while (this.comedicBeats.size > this.maxSessions) {
      const oldest = this.comedicBeats.keys().next().value;
      if (oldest === undefined) break;
      this.comedicBeats.delete(oldest);
    }
  }

  /**
   * Forget every persona's carry-over for a session (call when it ends),
   * including the laughter rules' per-session history (laughter.ts).
   */
  clear(sessionId: string): void {
    resetLaughterSession(sessionId);
    forgetCallerTurns(sessionId);
    this.comedicBeats.delete(sessionId);
    const prefix = keyOf(sessionId);
    for (const key of [...this.states.keys()]) {
      if (key.startsWith(prefix)) this.states.delete(key);
    }
  }
}

/** The process's Director carry-over, one entry per live session and persona. */
export const directorSessions = new DirectorSessions();
