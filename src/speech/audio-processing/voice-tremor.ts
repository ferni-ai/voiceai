/**
 * Voice Tremor / Strain Detection (Rust-accelerated via @ferni/audio).
 * Detects held-back tears, suppressed emotion, nervousness, and vocal strain.
 * @module VoiceTremor
 */

import { getLogger } from '../../utils/safe-logger.js';
import {
  detectPitchBatch,
  calculateRms,
  calculateMean,
  calculateStdDev,
  isNativeAudioDspAvailable,
} from '../audio-dsp/index.js';

export function isNativeTremorDetectionAvailable(): boolean {
  return isNativeAudioDspAvailable();
}

const log = getLogger().child({ module: 'VoiceTremor' });

export type TremorType = 'tremor' | 'strain' | 'crack' | 'quiver' | 'wobble' | 'none';

export type TremorIntensity = 'subtle' | 'noticeable' | 'pronounced';

export interface TremorEvent {
  type: TremorType;
  intensity: TremorIntensity;
  position: number;
  durationMs: number;
  tremorFrequency?: number;
  confidence: number;
}

export interface VoiceTremorResult {
  detected: boolean;
  primaryType: TremorType;
  intensity: TremorIntensity;
  events: TremorEvent[];
  emotionalIndicator: string;
  possibleTears: boolean;
  possibleAnxiety: boolean;
  suggestedResponse: string;
  confidence: number;
}

export interface VoiceStabilityProfile {
  pitchStability: number;
  volumeStability: number;
  overallStability: 'stable' | 'slightly_unstable' | 'unstable' | 'very_unstable';
  stabilityTrend: 'improving' | 'declining' | 'stable';
}

const TREMOR_THRESHOLDS = {
  MIN_PITCH_VARIANCE: 8,
  MIN_QUIVER_CV: 0.12,
  TREMOR_FREQ_MIN: 4,
  TREMOR_FREQ_MAX: 10,
  MIN_INSTANCES: 2,
  CRACK_PITCH_JUMP: 7,
  STRAIN_PITCH_THRESHOLD: 250,
  STRAIN_ENERGY_RATIO: 0.7,
};

// ============================================================================
// VOICE TREMOR DETECTOR
// ============================================================================

export class VoiceTremorDetector {
  private history: TremorEvent[] = [];
  private stabilityHistory: number[] = [];
  private readonly maxHistory = 20;

  constructor() {
    log.debug('VoiceTremorDetector initialized');
  }

  /**
   * Analyze audio for voice tremor/strain
   */
  analyzeAudio(samples: Float32Array, sampleRate: number): VoiceTremorResult {
    const events = this.detectTremorEvents(samples, sampleRate);

    // Update history
    this.history.push(...events);
    if (this.history.length > this.maxHistory) {
      this.history = this.history.slice(-this.maxHistory);
    }

    // Determine primary type and intensity
    const { primaryType, intensity } = this.aggregateEvents(events);

    // Detect specific emotional indicators
    const possibleTears = this.detectPossibleTears(events);
    const possibleAnxiety = this.detectPossibleAnxiety(events);

    // Generate interpretation and response
    const emotionalIndicator = this.interpretEmotionalState(
      primaryType,
      intensity,
      possibleTears,
      possibleAnxiety
    );
    const suggestedResponse = this.generateResponse(primaryType, possibleTears, possibleAnxiety);

    // Confidence
    const confidence =
      events.length > 0 ? events.reduce((sum, e) => sum + e.confidence, 0) / events.length : 0.3;

    const result: VoiceTremorResult = {
      detected: events.length > 0 && primaryType !== 'none',
      primaryType,
      intensity,
      events,
      emotionalIndicator,
      possibleTears,
      possibleAnxiety,
      suggestedResponse,
      confidence,
    };

    if (result.detected) {
      log.debug(
        {
          type: primaryType,
          intensity,
          possibleTears,
          possibleAnxiety,
        },
        '🎭 Voice tremor/strain detected'
      );
    }

    return result;
  }

  /**
   * Get voice stability profile
   */
  getStabilityProfile(): VoiceStabilityProfile {
    if (this.stabilityHistory.length < 3) {
      return {
        pitchStability: 0.8,
        volumeStability: 0.8,
        overallStability: 'stable',
        stabilityTrend: 'stable',
      };
    }

    const recent = this.stabilityHistory.slice(-5);
    const avgStability = recent.reduce((a, b) => a + b, 0) / recent.length;

    // Determine overall stability category
    let overallStability: VoiceStabilityProfile['overallStability'];
    if (avgStability > 0.8) overallStability = 'stable';
    else if (avgStability > 0.6) overallStability = 'slightly_unstable';
    else if (avgStability > 0.4) overallStability = 'unstable';
    else overallStability = 'very_unstable';

    // Determine trend
    const firstHalf = recent.slice(0, Math.floor(recent.length / 2));
    const secondHalf = recent.slice(Math.floor(recent.length / 2));
    const firstAvg = firstHalf.reduce((a, b) => a + b, 0) / firstHalf.length;
    const secondAvg = secondHalf.reduce((a, b) => a + b, 0) / secondHalf.length;

    let stabilityTrend: VoiceStabilityProfile['stabilityTrend'];
    if (secondAvg > firstAvg + 0.1) stabilityTrend = 'improving';
    else if (secondAvg < firstAvg - 0.1) stabilityTrend = 'declining';
    else stabilityTrend = 'stable';

    return {
      pitchStability: avgStability,
      volumeStability: avgStability * 0.95, // Approximation
      overallStability,
      stabilityTrend,
    };
  }

  /**
   * Reset detector
   */
  reset(): void {
    this.history = [];
    this.stabilityHistory = [];
    log.debug('VoiceTremorDetector reset');
  }

  // ==========================================================================
  // PRIVATE HELPERS
  // ==========================================================================

  private detectTremorEvents(samples: Float32Array, sampleRate: number): TremorEvent[] {
    const events: TremorEvent[] = [];
    const frameSize = Math.floor(sampleRate * 0.03); // 30ms frames
    const hopSize = Math.floor(frameSize / 2);

    // Extract pitch for each frame using YIN algorithm (SIMD-accelerated)
    // ~40x faster than JavaScript autocorrelation (O(n) vs O(n²))
    const pitchResults = detectPitchBatch(samples, sampleRate, frameSize, hopSize, 50, 500);
    const pitches: number[] = pitchResults.map((r) => r.pitchHz);
    const energies: number[] = [];

    // Calculate energy for each frame using native RMS (SIMD-accelerated)
    for (let i = 0; i < samples.length - frameSize; i += hopSize) {
      const frame = samples.slice(i, i + frameSize);
      energies.push(calculateRms(frame));
    }

    if (pitches.length < 10) return events;

    const maxEnergy = energies.reduce((m, e) => (e > m ? e : m), 0);
    const activeEnergyFloor = Math.max(0.01, maxEnergy * 0.12);
    const voicedMask = pitchResults.map(
      (r, idx) =>
        r.pitchHz > 50 &&
        r.pitchHz < 500 &&
        r.confidence >= 0.65 &&
        (energies[idx] ?? 0) >= activeEnergyFloor
    );

    // Analyze pitch stability
    let totalStability = 0;
    let stabilityCount = 0;

    // Look for tremor patterns
    for (let i = 3; i < pitches.length - 3; i++) {
      const validPitches: number[] = [];
      for (let j = i - 3; j <= i + 3; j++) {
        if (voicedMask[j]) validPitches.push(pitches[j]);
      }

      if (validPitches.length < 5) continue;

      // Calculate variance using SIMD-accelerated native functions
      const validPitchesF32 = new Float32Array(validPitches);
      const mean = calculateMean(validPitchesF32);
      const stdDev = calculateStdDev(validPitchesF32);
      const pitchCv = mean > 0 ? stdDev / mean : 0;

      // Track stability
      const frameStability = Math.max(0, 1 - stdDev / 50);
      totalStability += frameStability;
      stabilityCount++;

      // Detect tremor (regular pitch oscillation — window duration in seconds, NOT ms)
      if (stdDev > TREMOR_THRESHOLDS.MIN_PITCH_VARIANCE) {
        const oscillations = this.countOscillations(validPitches);
        const windowSec = (7 * hopSize) / sampleRate;
        const tremorFreq = windowSec > 0 ? oscillations / windowSec : 0;

        if (
          oscillations >= 2 &&
          tremorFreq >= TREMOR_THRESHOLDS.TREMOR_FREQ_MIN &&
          tremorFreq <= TREMOR_THRESHOLDS.TREMOR_FREQ_MAX
        ) {
          events.push({
            type: 'tremor',
            intensity: stdDev > 20 ? 'pronounced' : stdDev > 12 ? 'noticeable' : 'subtle',
            position: i / pitches.length,
            durationMs: windowSec * 1000,
            tremorFrequency: tremorFreq,
            confidence: Math.min(0.9, 0.5 + oscillations * 0.1),
          });
          i += 3; // Skip ahead
          continue;
        }

        // Check for quiver: requires true oscillating instability (not smooth monotonic intonation)
        if (stdDev > 18 && pitchCv >= TREMOR_THRESHOLDS.MIN_QUIVER_CV && oscillations >= 2) {
          events.push({
            type: 'quiver',
            intensity: stdDev > 28 ? 'pronounced' : stdDev > 22 ? 'noticeable' : 'subtle',
            position: i / pitches.length,
            durationMs: windowSec * 1000,
            confidence: 0.65,
          });
          i += 3;
          continue;
        }
      }

      // Detect voice crack (sudden pitch jump between two strongly voiced frames)
      const prevPitch = pitches[i - 1];
      const currPitch = pitches[i];
      if (voicedMask[i - 1] && voicedMask[i] && prevPitch > 0 && currPitch > 0) {
        const semitones = 12 * Math.log2(currPitch / prevPitch);
        if (Math.abs(semitones) > TREMOR_THRESHOLDS.CRACK_PITCH_JUMP) {
          events.push({
            type: 'crack',
            intensity: Math.abs(semitones) > 9 ? 'pronounced' : 'noticeable',
            position: i / pitches.length,
            durationMs: (hopSize / sampleRate) * 1000,
            confidence: 0.7,
          });
          continue;
        }
      }

      // Detect strain (high pitch with relatively low energy)
      const avgEnergy = energies.slice(i - 2, i + 3).reduce((a, b) => a + b, 0) / 5;
      const energyRatio = avgEnergy / (maxEnergy || 1);

      if (
        mean > TREMOR_THRESHOLDS.STRAIN_PITCH_THRESHOLD &&
        energyRatio < TREMOR_THRESHOLDS.STRAIN_ENERGY_RATIO
      ) {
        events.push({
          type: 'strain',
          intensity: energyRatio < 0.5 ? 'pronounced' : 'noticeable',
          position: i / pitches.length,
          durationMs: ((3 * hopSize) / sampleRate) * 1000,
          confidence: 0.55,
        });
        i += 2;
      }
    }

    // Update stability history
    if (stabilityCount > 0) {
      this.stabilityHistory.push(totalStability / stabilityCount);
      if (this.stabilityHistory.length > this.maxHistory) {
        this.stabilityHistory.shift();
      }
    }

    return events;
  }

  private countOscillations(pitches: number[]): number {
    let oscillations = 0;
    let direction = 0; // 1 = up, -1 = down, 0 = flat

    for (let i = 1; i < pitches.length; i++) {
      const diff = pitches[i] - pitches[i - 1];
      const newDirection = diff > 2 ? 1 : diff < -2 ? -1 : 0;

      if (newDirection !== 0 && newDirection !== direction) {
        oscillations++;
        direction = newDirection;
      }
    }

    return oscillations;
  }

  private aggregateEvents(events: TremorEvent[]): {
    primaryType: TremorType;
    intensity: TremorIntensity;
  } {
    if (events.length === 0) {
      return { primaryType: 'none', intensity: 'subtle' };
    }

    // Count by type
    const typeCounts = new Map<TremorType, number>();
    const intensityCounts = new Map<TremorIntensity, number>();

    for (const e of events) {
      typeCounts.set(e.type, (typeCounts.get(e.type) || 0) + 1);
      intensityCounts.set(e.intensity, (intensityCounts.get(e.intensity) || 0) + 1);
    }

    // Get dominant type
    let primaryType: TremorType = 'none';
    let maxCount = 0;
    typeCounts.forEach((count, type) => {
      if (count > maxCount) {
        maxCount = count;
        primaryType = type;
      }
    });

    // Get dominant intensity (or highest if tie)
    let intensity: TremorIntensity = 'subtle';
    if (intensityCounts.get('pronounced')! >= 1) intensity = 'pronounced';
    else if (intensityCounts.get('noticeable')! >= 2) intensity = 'noticeable';
    else if (intensityCounts.get('noticeable')! >= 1) intensity = 'noticeable';

    return { primaryType, intensity };
  }

  private detectPossibleTears(events: TremorEvent[]): boolean {
    // Require sustained multi-event vocal wavering/cracking so normal lively intonation never fires.
    const quivers = events.filter((e) => e.type === 'quiver').length;
    const cracks = events.filter((e) => e.type === 'crack').length;
    const tremors = events.filter((e) => e.type === 'tremor' && e.intensity !== 'subtle').length;

    return (
      quivers >= 3 ||
      (cracks >= 2 && (quivers >= 1 || tremors >= 1)) ||
      (tremors >= 2 && quivers >= 1)
    );
  }

  private detectPossibleAnxiety(events: TremorEvent[]): boolean {
    // Indicators: high-frequency tremor, strain
    const highFreqTremors = events.filter(
      (e) => e.type === 'tremor' && e.tremorFrequency && e.tremorFrequency > 6
    ).length;
    const strains = events.filter((e) => e.type === 'strain').length;

    return highFreqTremors >= 2 || strains >= 2 || (highFreqTremors >= 1 && strains >= 1);
  }

  private interpretEmotionalState(
    type: TremorType,
    intensity: TremorIntensity,
    tears: boolean,
    anxiety: boolean
  ): string {
    if (tears) {
      return 'Voice shows signs of held-back tears or strong emotion being suppressed.';
    }

    if (anxiety) {
      return 'Voice shows signs of nervousness or anxiety.';
    }

    const interpretations: Record<TremorType, string> = {
      tremor: 'Voice wavering detected - possible nervousness or emotional content.',
      strain: 'Vocal strain detected - user may be struggling to maintain composure.',
      crack: 'Voice cracked - strong emotion breaking through.',
      quiver: 'Voice quiver detected - emotional content being processed.',
      wobble: 'Pitch instability detected - possible uncertainty or distress.',
      none: 'Voice sounds stable.',
    };

    let base = interpretations[type];
    if (intensity === 'pronounced') {
      base += ' (pronounced)';
    }

    return base;
  }

  private generateResponse(type: TremorType, tears: boolean, anxiety: boolean): string {
    if (tears) {
      return "Voice suggests held-back emotion. Be gentle, slow down, and validate: 'I hear this is hard.'";
    }

    if (anxiety) {
      return 'Voice suggests nervousness. Be calm, reassuring, and give them space to breathe.';
    }

    const responses: Record<TremorType, string> = {
      tremor: "Voice is wavering - acknowledge what they're sharing and be present.",
      strain: 'Voice sounds strained - slow down and give them space.',
      crack: "Voice cracked - pause, acknowledge: 'Take your time, I'm here.'",
      quiver: 'Voice is unsteady - be gentle and validate their feelings.',
      wobble: 'Voice seems uncertain - provide reassurance and patience.',
      none: 'Continue conversing naturally.',
    };

    return responses[type];
  }
}

// ============================================================================
// SINGLETON
// ============================================================================

import { createSessionRegistry, registerGlobalRegistry } from '../../utils/session-registry.js';

const voiceTremorRegistry = createSessionRegistry(
  (sessionId: string) => new VoiceTremorDetector(),
  { name: 'VoiceTremor', cleanup: (detector) => detector.reset(), verbose: false }
);

registerGlobalRegistry(voiceTremorRegistry);

export function getVoiceTremorDetector(sessionId: string): VoiceTremorDetector {
  return voiceTremorRegistry.get(sessionId);
}

export function resetVoiceTremorDetector(sessionId: string): void {
  voiceTremorRegistry.reset(sessionId);
}

export function resetAllVoiceTremorDetectors(): void {
  voiceTremorRegistry.resetAll();
}

export function getActiveVoiceTremorCount(): number {
  return voiceTremorRegistry.getActiveCount();
}

export default VoiceTremorDetector;
