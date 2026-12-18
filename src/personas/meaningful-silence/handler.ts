/**
 * Progressive Silence Handler & Ambient Music Controls
 *
 * Tracks silence intervals and exposes ambient music play/stop helpers.
 *
 * @module personas/meaningful-silence/handler
 */

import {
  playAmbientMusic as playAmbient,
  stopAmbientMusic as stopAmbient,
} from '../../audio/ambient-music.js';
import type { PersonaConfig } from '../types.js';
import { getMeaningfulSilenceResponse } from './response-generator.js';
import type { SilenceContext, SilenceResponse, SilenceResponseType } from './types.js';

/**
 * Track silence and provide progressive, meaningful responses.
 * Call periodically during silence to get the right response for the current duration.
 */
export class SilenceHandler {
  private silenceStartTime: number | null = null;
  private responsesSent: SilenceResponseType[] = [];
  private context: SilenceContext;
  private persona: PersonaConfig;

  constructor(persona: PersonaConfig) {
    this.persona = persona;
    this.context = {
      silenceDurationSeconds: 0,
      turnCount: 0,
      topicsDiscussed: [],
    };
  }

  /** Call when silence begins */
  startSilence(): void {
    this.silenceStartTime = Date.now();
    this.responsesSent = [];
  }

  /** Call when user speaks */
  endSilence(): void {
    this.silenceStartTime = null;
    this.responsesSent = [];
  }

  /** Update context with conversation info */
  updateContext(updates: Partial<SilenceContext>): void {
    this.context = { ...this.context, ...updates };
  }

  /**
   * Get the next silence response if appropriate.
   * Returns null if it's too early or we've already responded at this interval.
   */
  getNextResponse(): SilenceResponse | null {
    if (!this.silenceStartTime) return null;

    const silenceDuration = (Date.now() - this.silenceStartTime) / 1000;
    this.context.silenceDurationSeconds = silenceDuration;

    const response = getMeaningfulSilenceResponse(this.persona, this.context);

    if (this.responsesSent.includes(response.type)) {
      return null;
    }

    const shouldRespond =
      (silenceDuration >= 10 && !this.responsesSent.includes('comfortable_presence')) ||
      (silenceDuration >= 20 &&
        !this.responsesSent.includes('memory_callback') &&
        !this.responsesSent.includes('thoughtful_question')) ||
      (silenceDuration >= 35 &&
        !this.responsesSent.includes('music_offering') &&
        !this.responsesSent.includes('gentle_observation'));

    if (!shouldRespond) return null;

    this.responsesSent.push(response.type);
    return response;
  }

  /** Check if silence is currently active */
  isInSilence(): boolean {
    return this.silenceStartTime !== null;
  }

  /** Get current silence duration in seconds */
  getSilenceDuration(): number {
    if (!this.silenceStartTime) return 0;
    return (Date.now() - this.silenceStartTime) / 1000;
  }
}

/**
 * Play ambient music during extended silence.
 * Returns true if music started playing.
 */
export async function playAmbientMusicDuringSilence(): Promise<boolean> {
  return playAmbient();
}

/**
 * Stop ambient music (when user starts speaking again).
 */
export function stopAmbientMusic(): void {
  stopAmbient();
}
