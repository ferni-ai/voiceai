/**
 * Live windowed prosody & voice biomarker updater for active calls.
 *
 * Runs periodically inside the audio frame loop (instead of waiting for
 * call disconnect) so `userData.voiceEmotion` and `userData.voiceBiomarkers`
 * are populated mid-call for context builders, pause nods, and empathy.
 *
 * @module agents/voice-agent/live-prosody-updater
 */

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
  readonly onVoiceEmotion: (emotion: VoiceEmotionResult) => Promise<void>;
  readonly onDebug: (fields: Record<string, unknown>, msg: string) => void;
}

export class LiveProsodyUpdater {
  private lastRunAt: number | null = null;
  private inFlight = false;

  maybeUpdate(
    prosodyAnalyzer: { analyze(): VoiceEmotionResult | null } | null,
    callbacks: LiveProsodyCallbacks,
    now = Date.now()
  ): void {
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
    prosodyAnalyzer: { analyze(): VoiceEmotionResult | null },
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
          callbacks.userData.voiceBiomarkers = await pipeline.analyze(
            voiceFeatures,
            callbacks.userId
          );
        }
      }

      await callbacks.onVoiceEmotion(voiceEmotion);
    } catch (error) {
      callbacks.onDebug({ error: String(error) }, 'Live prosody update skipped');
    }
  }
}
