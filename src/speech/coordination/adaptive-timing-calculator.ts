/**
 * Adaptive Timing Calculator
 *
 * Learns the speech coordinator's pacing, post-speech cooldown and echo window from
 * the speech it has actually played, and tells a real request from an echo of the
 * agent's own words. Moved out of speech-coordinator.ts unchanged.
 *
 * @module speech/coordination/adaptive-timing-calculator
 */

import { createLogger } from '../../utils/safe-logger.js';

// Same module name as before the move, so existing log queries still match.
const log = createLogger({ module: 'speech-coordinator' });

/** Adaptive timing parameters - learned, not hardcoded */
export interface AdaptiveTiming {
  /** Moving average of speech durations */
  avgSpeechDurationMs: number;
  /** Moving average of echo detection delay */
  avgEchoDelayMs: number;
  /** Learned cooldown after speaking (prevents self-echo) */
  postSpeechCooldownMs: number;
  /** Minimum gap between speeches (learned from natural pacing) */
  naturalPacingGapMs: number;
  /** Sample count for statistics */
  sampleCount: number;
}

// ============================================================================
// ADAPTIVE TIMING CALCULATOR
// ============================================================================

/**
 * Calculates adaptive timing parameters based on observed patterns.
 * No hardcoded values - learns from actual speech patterns.
 *
 * CRITICAL FIX (2026-01-10): Added content-aware echo detection to prevent
 * blocking legitimate user requests. The old algorithm only used timing,
 * which caused "Could you check the news?" to be blocked as potential echo.
 */
export class AdaptiveTimingCalculator {
  private speechDurations: number[] = [];
  private echoDelays: number[] = [];
  private pacingGaps: number[] = [];
  private lastSpeechEndTime = 0;

  // Track recent agent speech for echo comparison
  private recentAgentSpeech: string[] = [];
  private readonly MAX_RECENT_SPEECH = 5;

  // Defaults based on typical voice patterns (will be overridden by learning)
  private readonly INITIAL_COOLDOWN = 300; // Will adapt
  private readonly INITIAL_PACING = 150; // Will adapt
  private readonly MAX_SAMPLES = 50; // Rolling window

  /**
   * Record a speech event for learning
   */
  recordSpeech(durationMs: number, spokenText?: string): void {
    this.speechDurations.push(durationMs);
    if (this.speechDurations.length > this.MAX_SAMPLES) {
      this.speechDurations.shift();
    }

    // Track recent agent speech for echo comparison
    if (spokenText) {
      this.recentAgentSpeech.push(spokenText.toLowerCase().trim());
      if (this.recentAgentSpeech.length > this.MAX_RECENT_SPEECH) {
        this.recentAgentSpeech.shift();
      }
    }

    // Record gap from last speech for pacing
    if (this.lastSpeechEndTime > 0) {
      const gap = Date.now() - this.lastSpeechEndTime - durationMs;
      if (gap > 0 && gap < 5000) {
        // Reasonable gap range
        this.pacingGaps.push(gap);
        if (this.pacingGaps.length > this.MAX_SAMPLES) {
          this.pacingGaps.shift();
        }
      }
    }
    this.lastSpeechEndTime = Date.now();
  }

  /**
   * Record when we detected echo (agent audio picked up as user speech)
   */
  recordEchoDetection(delayAfterSpeechMs: number): void {
    this.echoDelays.push(delayAfterSpeechMs);
    if (this.echoDelays.length > this.MAX_SAMPLES) {
      this.echoDelays.shift();
    }
    log.debug({ delayMs: delayAfterSpeechMs }, 'Echo detection recorded for learning');
  }

  /**
   * Get adaptive timing parameters
   */
  getTiming(): AdaptiveTiming {
    const avgSpeechDuration = this.average(this.speechDurations) || 2000;
    const avgEchoDelay = this.average(this.echoDelays) || 500;
    const avgPacingGap = this.average(this.pacingGaps) || this.INITIAL_PACING;

    // Cooldown = max of echo delay + buffer, or proportional to speech length
    // Intelligent: longer speech = more reverb = longer cooldown
    const proportionalCooldown = avgSpeechDuration * 0.15; // 15% of speech length
    const echoCooldown = avgEchoDelay * 1.5; // 50% buffer over observed echo
    const cooldown = Math.max(proportionalCooldown, echoCooldown, this.INITIAL_COOLDOWN);

    return {
      avgSpeechDurationMs: avgSpeechDuration,
      avgEchoDelayMs: avgEchoDelay,
      postSpeechCooldownMs: Math.min(cooldown, 2000), // Cap at 2s
      naturalPacingGapMs: Math.min(avgPacingGap, 500), // Cap at 500ms
      sampleCount: this.speechDurations.length,
    };
  }

  /**
   * Calculate echo prevention window for a specific utterance.
   *
   * CRITICAL FIX: Now content-aware! Long, complete sentences that don't
   * match recent agent speech are trusted as legitimate user input.
   *
   * @param utteranceDurationMs - Duration of the last agent utterance
   * @param userTranscript - Optional: the user's transcript to check if it's echo
   * @returns Echo prevention window in milliseconds
   */
  getEchoWindowForUtterance(utteranceDurationMs: number, userTranscript?: string): number {
    // CRITICAL FIX: Content-aware echo detection
    // If we have the transcript, check if it looks like a legitimate new request
    if (userTranscript) {
      const isLikelyLegitimate = this.isLikelyLegitimateRequest(userTranscript);
      if (isLikelyLegitimate) {
        log.debug(
          { transcriptLen: userTranscript.length, reason: 'content-aware bypass' },
          '✅ Echo prevention bypassed - legitimate user request detected'
        );
        return 300; // Minimal window - trust this is a real utterance
      }
    }

    const timing = this.getTiming();

    // Base: learned echo delay with buffer
    const baseWindow = timing.avgEchoDelayMs * 1.5;

    // Proportional: longer utterances need longer windows (more reverb)
    // REDUCED from 0.2 to 0.15 to be less aggressive
    const proportional = utteranceDurationMs * 0.15;

    // Combined, with reasonable bounds
    // REDUCED max from 3000ms to 2000ms - 3s was too long
    return Math.max(
      300, // Minimum 300ms
      Math.min(baseWindow + proportional, 2000) // Maximum 2s (was 3s)
    );
  }

  /**
   * Check if a transcript is likely a legitimate user request (not echo).
   *
   * Legitimate requests typically:
   * 1. Are longer than typical echo fragments (>15 chars)
   * 2. Don't match recent agent speech
   * 3. Are complete sentences/questions (especially those ending with ?)
   * 4. Contain unique content not in recent agent speech
   * 5. Start with question words or interjections
   */
  private isLikelyLegitimateRequest(transcript: string): boolean {
    const normalized = transcript.toLowerCase().trim();

    // Questions are almost always legitimate user input
    // Users don't just echo back questions - they answer them
    if (normalized.endsWith('?')) {
      // Even short questions like "what?" or "really?" are legitimate
      if (normalized.length >= 5) {
        log.debug(
          { transcriptLen: normalized.length },
          '✅ Question detected - likely legitimate request'
        );
        return true;
      }
    }

    // Interjections and reactions are typically user-initiated
    const REACTION_PATTERNS = [
      /^(wait|hold on|actually|no|yes|yeah|what|huh|really|okay|oh|hmm|um)/i,
      /^(are you|do you|can you|could you|would you|will you|is it|is that)/i,
      /^(tell me|show me|help me|let me|give me)/i,
    ];
    for (const pattern of REACTION_PATTERNS) {
      if (pattern.test(normalized)) {
        log.debug(
          { transcriptLen: normalized.length, pattern: pattern.toString() },
          '✅ Reaction/question pattern detected - likely legitimate request'
        );
        return true;
      }
    }

    // Short transcripts without question marks or known patterns - use timing-based
    // Reduced from 25 to 15 chars to be less aggressive
    if (normalized.length < 15) {
      return false;
    }

    // Check if it matches or is contained in recent agent speech
    for (const agentSpeech of this.recentAgentSpeech) {
      // Exact match = definitely echo
      if (agentSpeech.includes(normalized) || normalized.includes(agentSpeech)) {
        log.debug(
          { transcriptLen: normalized.length },
          '🔊 Matches recent agent speech - likely echo'
        );
        return false;
      }

      // High word overlap = likely echo (raised threshold from 0.6 to 0.7)
      const overlap = this.calculateWordOverlap(normalized, agentSpeech);
      if (overlap > 0.7) {
        log.debug(
          { transcriptLen: normalized.length, overlap: overlap.toFixed(2) },
          '🔊 High word overlap with agent speech - likely echo'
        );
        return false;
      }
    }

    // Looks like a new, distinct request
    return true;
  }

  /**
   * Calculate word overlap between two strings (0-1).
   */
  private calculateWordOverlap(a: string, b: string): number {
    const wordsA = new Set(a.split(/\s+/).filter((w) => w.length > 2));
    const wordsB = new Set(b.split(/\s+/).filter((w) => w.length > 2));

    if (wordsA.size === 0 || wordsB.size === 0) return 0;

    let overlap = 0;
    for (const word of wordsA) {
      if (wordsB.has(word)) overlap++;
    }

    return overlap / Math.min(wordsA.size, wordsB.size);
  }

  private average(arr: number[]): number {
    if (arr.length === 0) return 0;
    return arr.reduce((sum, v) => sum + v, 0) / arr.length;
  }
}
