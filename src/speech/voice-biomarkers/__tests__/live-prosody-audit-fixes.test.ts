/**
 * Regression tests for live prosody/biomarker fixes:
 * - prosody-mapper dBFS normalization including 0 dBFS peak loudness
 * - voice-biomarkers stateHistory recording and bounded user eviction
 * - LiveProsodyUpdater flag gating (off by default) & in-memory-only mid-call updates
 */
import { describe, expect, it, vi } from 'vitest';
import { LiveProsodyUpdater } from '../../../agents/voice-agent/live-prosody-updater.js';
import type { UserData } from '../../../agents/shared/types.js';
import type { VoiceEmotionResult } from '../../audio-prosody/index.js';
import {
  getVoiceBiomarkerPipeline,
  mapProsodyToVoiceFeatures,
  resetVoiceBiomarkerPipeline,
} from '../index.js';

type ProsodyInput = NonNullable<Parameters<typeof mapProsodyToVoiceFeatures>[0]>;
const prosodyWithEnergy = (energyMean: number): ProsodyInput => ({ energyMean }) as ProsodyInput;

describe('mapProsodyToVoiceFeatures dBFS normalization', () => {
  it('maps dBFS range [-60, 0] linearly into [0, 1] including 0 dBFS peak loudness', () => {
    expect(mapProsodyToVoiceFeatures(prosodyWithEnergy(-60))?.energy).toBe(0);
    expect(mapProsodyToVoiceFeatures(prosodyWithEnergy(-30))?.energy).toBeCloseTo(0.5, 4);
    expect(mapProsodyToVoiceFeatures(prosodyWithEnergy(-0.01))?.energy).toBeCloseTo(1, 3);
    expect(mapProsodyToVoiceFeatures(prosodyWithEnergy(0))?.energy).toBe(1);
    expect(mapProsodyToVoiceFeatures(prosodyWithEnergy(-90))?.energy).toBe(0);
    // Already-normalized positive (0, 1] inputs pass through clamped
    expect(mapProsodyToVoiceFeatures(prosodyWithEnergy(0.7))?.energy).toBeCloseTo(0.7, 4);
    expect(mapProsodyToVoiceFeatures(prosodyWithEnergy(1.5))?.energy).toBe(1);
  });
});

describe('VoiceBiomarkerPipeline stateHistory tracking and bounding', () => {
  it('records analyzed states per user and evicts oldest users past the cap', async () => {
    resetVoiceBiomarkerPipeline();
    const pipeline = getVoiceBiomarkerPipeline();
    const uid = 'biomarker-test-user-main';
    await pipeline.analyze({ pitchMean: 180, energy: 0.6 }, uid);
    expect(await pipeline.getStateHistory(uid)).toHaveLength(1);

    resetVoiceBiomarkerPipeline();
    const fresh = getVoiceBiomarkerPipeline();
    for (let i = 0; i < 505; i++) {
      await fresh.analyze({ pitchMean: 170, energy: 0.5 }, `cap-user-${i}`);
    }
    expect(await fresh.getStateHistory('cap-user-0')).toHaveLength(0);
    expect(await fresh.getStateHistory('cap-user-504')).toHaveLength(1);
    resetVoiceBiomarkerPipeline();
  });
});

describe('LiveProsodyUpdater flag gating and windowing', () => {
  const sampleEmotion = {
    primary: 'calm',
    confidence: 0.85,
    stressLevel: 0.2,
    prosody: { pitchMean: 175, energyMean: -18, speechRate: 2.5 },
  } as unknown as VoiceEmotionResult;

  it('is a no-op when VOCAL_BIOMARKER_SIDECAR and BACKGROUND_VOICE_EMOTION are off', () => {
    const updater = new LiveProsodyUpdater();
    const analyze = vi.fn(() => sampleEmotion);
    const userData = {} as UserData;
    const onDebug = vi.fn();

    updater.maybeUpdate({ analyze }, { userId: 'u-off', userData, env: {}, onDebug }, 1000);
    updater.maybeUpdate({ analyze }, { userId: 'u-off', userData, env: {}, onDebug }, 5000);

    expect(analyze).not.toHaveBeenCalled();
    expect(userData.voiceEmotion).toBeUndefined();
  });

  it('updates in-memory userData after 2.5s window when VOCAL_BIOMARKER_SIDECAR=on', async () => {
    const updater = new LiveProsodyUpdater();
    const analyze = vi.fn(() => sampleEmotion);
    const userData = {} as UserData;
    const onDebug = vi.fn();
    const env = { VOCAL_BIOMARKER_SIDECAR: 'on' };

    // First frame anchors window (does not analyze 10ms audio)
    updater.maybeUpdate({ analyze }, { userId: 'u-on', userData, env, onDebug }, 1000);
    expect(analyze).not.toHaveBeenCalled();

    // After 2500ms window, refreshes in-memory voiceEmotion + voiceBiomarkers
    updater.maybeUpdate({ analyze }, { userId: 'u-on', userData, env, onDebug }, 3600);
    await vi.waitFor(() => expect(userData.voiceBiomarkers).toBeDefined());
    expect(userData.voiceEmotion).toBe(sampleEmotion);
    expect(analyze).toHaveBeenCalledTimes(1);
  });
});
