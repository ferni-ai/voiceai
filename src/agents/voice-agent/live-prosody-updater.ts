/**
 * Live windowed prosody & voice biomarker updater for active calls.
 *
 * Gated behind `VOCAL_BIOMARKER_SIDECAR` or `BACKGROUND_VOICE_EMOTION` (both off by default).
 * When enabled, runs periodically inside the audio frame loop to refresh in-memory
 * `userData.voiceEmotion` and `userData.voiceBiomarkers` mid-call without triggering
 * end-of-utterance persistence, learning, or data-channel fan-out.
 *
 * @module agents/voice-agent/live-prosody-updater
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import {
  getVoiceBiomarkerPipeline,
  mapProsodyToVoiceFeatures,
} from '../../speech/voice-biomarkers/index.js';
import type { VoiceEmotionResult } from '../../speech/audio-prosody/index.js';
import type { UserData } from '../shared/types.js';

const LIVE_ANALYSIS_INTERVAL_MS = 2500;

export interface LiveProsodyCallbacks {
  readonly userId?: string;
  readonly userData?: UserData;
  readonly env?: Env;
  readonly onDebug: (fields: Record<string, unknown>, msg: string) => void;
}

export class LiveProsodyUpdater {
  private lastRunAt: number | null = null;
  private inFlight = false;

  maybeUpdate(
    prosodyAnalyzer: { analyze: () => VoiceEmotionResult | null } | null,
    callbacks: LiveProsodyCallbacks,
    now = Date.now()
  ): void {
    const env = callbacks.env ?? process.env;
    if (!flagOn('VOCAL_BIOMARKER_SIDECAR', env) && !flagOn('BACKGROUND_VOICE_EMOTION', env)) return;
    if (!prosodyAnalyzer || !callbacks.userData || this.inFlight) return;
    if (this.lastRunAt === null) {
      this.lastRunAt = now;
      return;
    }
    if (now - this.lastRunAt < LIVE_ANALYSIS_INTERVAL_MS) return;
    this.lastRunAt = now;
    this.inFlight = true;
    void this.run(prosodyAnalyzer, callbacks).finally(() => {
      this.inFlight = false;
    });
  }

  private async run(
    prosodyAnalyzer: { analyze: () => VoiceEmotionResult | null },
    callbacks: LiveProsodyCallbacks
  ): Promise<void> {
    try {
      const voiceEmotion = prosodyAnalyzer.analyze();
      if (!voiceEmotion || !callbacks.userData) return;
      callbacks.userData.voiceEmotion = voiceEmotion;

      if (voiceEmotion.prosody) {
        const voiceFeatures = mapProsodyToVoiceFeatures(voiceEmotion.prosody);
        if (voiceFeatures) {
          const pipeline = getVoiceBiomarkerPipeline();
          const biomarkers = await pipeline.analyze(voiceFeatures, callbacks.userId);
          callbacks.userData.voiceBiomarkers = biomarkers;
        }
      }
    } catch (error) {
      callbacks.onDebug({ error: String(error) }, 'Live prosody update skipped');
    }
  }
}
