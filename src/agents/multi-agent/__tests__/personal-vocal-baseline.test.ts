import { afterEach, describe, expect, it } from 'vitest';
import {
  cacheVocalBaseline,
  clearCachedVocalBaseline,
  getCachedVocalBaseline,
  isVocalBaselineErased,
  type VocalBaselineSnapshot,
} from '../../../intelligence/voice-biomarkers/index.js';
import { eraseVocalBaselineForUser } from '../../../services/stores/vocal-baseline-store.js';
import type { PerceptionFrameReport } from '../../../speech/turn-taking/index.js';
import {
  AudioProsodySubtextTracker,
  clearSessionProsodySubtext,
  consumeSessionProsodySubtext,
} from '../audio-prosody-subtext.js';
import {
  attachFrontierV5FrameHub,
  commitSessionProsodyTurn,
  feedFrontierV5Frame,
} from '../frontier-v5-frame-hub.js';

const ZERO_PCM = new Int16Array(320);

function makeBaseline(opts: {
  energyDb: number;
  speechRateWps: number;
  sampleCount?: number;
  pitchSt?: number;
  breathiness?: number;
}): VocalBaselineSnapshot {
  return {
    schemaVersion: 1,
    pitchSt: opts.pitchSt ?? 11.4,
    energyDb: opts.energyDb,
    speechRateWps: opts.speechRateWps,
    jitter: 0.012,
    shimmer: 0.028,
    breathiness: opts.breathiness ?? 0.14,
    hnrDb: 18,
    spectralTiltDb: -2,
    sampleCount: opts.sampleCount ?? 5,
    windowDays: 30,
    updatedAtMs: 1_700_000_000_000,
    createdAtMs: 1_699_000_000_000,
  };
}

function makeReport(opts: {
  energyDb: number;
  speechRate: number;
  creak?: number;
  f0Slope?: number;
  prox?: number;
  sceneEvent?: PerceptionFrameReport['sceneEvent'];
}): PerceptionFrameReport {
  return {
    cleanedPcm: ZERO_PCM,
    pGenuine: 0.96,
    echoReturnLossDb: 28,
    lagMs: 24,
    isDoubleTalk: false,
    wouldSuppress: false,
    terminalF0SlopeHzPerS: opts.f0Slope ?? 10,
    energyTrendDbPerS: 0,
    finalSyllableLengthening: 1.0,
    glottalCreakIndex: opts.creak ?? 0.1,
    hasTrailingInhale: false,
    silenceMs: 180,
    voicedMs: 2000,
    micProximityScore: opts.prox ?? 0.5,
    noiseFloorDb: -56,
    sceneEvent: opts.sceneEvent ?? null,
    entrainment: {
      tempoRatio: 1.0,
      gainTrimDb: 0,
      warmthShelfDb: 0,
      intimacyMode: false,
      callerEnergyDb: opts.energyDb,
      callerSpeechRate: opts.speechRate,
    },
    primarySpeakerScore: 0.94,
    isSecondarySpeaker: false,
    speakerEnrolled: true,
  };
}

const TEST_USERS = [
  'user-pvb-off',
  'user-pvb-energetic',
  'user-pvb-soft',
  'user-pvb-hub',
  'user-pvb-erased',
  'user-pvb-guest-skip',
  'user-pvb-readonly',
];

describe('PERSONAL_VOCAL_BASELINE (read-only consumer of rolling vocal baseline)', () => {
  afterEach(() => {
    for (const u of TEST_USERS) clearCachedVocalBaseline(u, false);
    clearSessionProsodySubtext('sess-pvb-e2e');
  });

  it('defaults off and leaves AudioProsodySubtextTracker behavior unchanged when off', () => {
    const envOff = { AUDIO_DIRECT_PROSODY_VECTOR: 'on' };
    cacheVocalBaseline('user-pvb-off', makeBaseline({ energyDb: -12, speechRateWps: 3.5 }));
    const tracker = new AudioProsodySubtextTracker('user-pvb-off');

    // Without flag on, a drop to -19 dBFS / 2.5 wps stays neutral against population floors
    tracker.observeReport(makeReport({ energyDb: -19, speechRate: 2.5, creak: 0.28 }));
    const drop = tracker.summarize('Yeah work was long today', envOff);
    expect(drop?.label).toBe('neutral');
  });

  it('catches personal energy and pace drops in an energetic caller', () => {
    const envOn = {
      AUDIO_DIRECT_PROSODY_VECTOR: 'on',
      PERSONAL_VOCAL_BASELINE: 'on',
    };
    cacheVocalBaseline('user-pvb-energetic', makeBaseline({ energyDb: -12, speechRateWps: 3.5 }));
    const tracker = new AudioProsodySubtextTracker('user-pvb-energetic');

    // Drops 7 dB and slows ~29%: above population floor (-26 dB / 2.3 wps),
    // but clearly depleted relative to this caller's own voice.
    tracker.observeReport(makeReport({ energyDb: -19, speechRate: 2.5, creak: 0.28 }));
    const depleted = tracker.summarize('Yeah work was long today', envOn);
    expect(depleted?.label).toBe('heavy_exhausted');
    expect(depleted?.summary).toContain('without mentioning voice metrics or volume');
    tracker.resetTurn();

    // Dismissive "I'm fine" with rising F0 (+10) but -6 dB below personal baseline
    tracker.observeReport(makeReport({ energyDb: -18, speechRate: 3.2, creak: 0.12, f0Slope: 10 }));
    const guarded = tracker.summarize("I'm fine", envOn);
    expect(guarded?.label).toBe('incongruent_guarded');
    expect(guarded?.summary).toContain(
      'without interrogating or mentioning how their voice sounds'
    );
  });

  it('avoids false-positive fatigue and guarded-delivery reads on a naturally soft-spoken caller', () => {
    const envOn = {
      AUDIO_DIRECT_PROSODY_VECTOR: 'on',
      PERSONAL_VOCAL_BASELINE: 'on',
    };
    cacheVocalBaseline('user-pvb-soft', makeBaseline({ energyDb: -27, speechRateWps: 2.1 }));
    const tracker = new AudioProsodySubtextTracker('user-pvb-soft');

    // Normal soft volume and pace does not trigger population fatigue floor
    tracker.observeReport(makeReport({ energyDb: -27, speechRate: 2.1, creak: 0.36 }));
    const normal = tracker.summarize('Thinking about cooking pasta tonight', envOn);
    expect(normal?.label).toBe('neutral');
    tracker.resetTurn();

    // Routine "I'm fine" at their normal soft volume with lively rising F0 and low creak stays neutral
    tracker.observeReport(makeReport({ energyDb: -27, speechRate: 2.1, creak: 0.12, f0Slope: 12 }));
    const routineDismissive = tracker.summarize("I'm fine", envOn);
    expect(routineDismissive?.label).toBe('neutral');
  });

  it('never mutates pitchSt, breathiness, or sampleCount in the shared biomarker baseline', () => {
    const envOn = {
      AUDIO_DIRECT_PROSODY_VECTOR: 'on',
      PERSONAL_VOCAL_BASELINE: 'on',
    };
    const seeded = makeBaseline({
      energyDb: -14,
      speechRateWps: 3.4,
      sampleCount: 6,
      pitchSt: 13.75,
      breathiness: 0.09,
    });
    cacheVocalBaseline('user-pvb-readonly', seeded);
    const tracker = new AudioProsodySubtextTracker('user-pvb-readonly');

    tracker.observeReport(makeReport({ energyDb: -22, speechRate: 2.3, creak: 0.42 }));
    tracker.summarize('Long day', envOn);
    tracker.resetTurn();

    tracker.observeReport(makeReport({ energyDb: -13, speechRate: 3.6, creak: 0.38 }));
    tracker.summarize('Feeling better now', envOn);

    const after = getCachedVocalBaseline('user-pvb-readonly');
    expect(after).toEqual(seeded);
    expect(after?.pitchSt).toBe(13.75);
    expect(after?.breathiness).toBe(0.09);
    expect(after?.sampleCount).toBe(6);
  });

  it('respects GDPR account erasure via eraseVocalBaselineForUser and stays empty after erase', async () => {
    const envOn = {
      AUDIO_DIRECT_PROSODY_VECTOR: 'on',
      PERSONAL_VOCAL_BASELINE: 'on',
    };
    cacheVocalBaseline('user-pvb-erased', makeBaseline({ energyDb: -12, speechRateWps: 3.5 }));
    expect(getCachedVocalBaseline('user-pvb-erased')?.sampleCount).toBe(5);

    await eraseVocalBaselineForUser('user-pvb-erased', null);
    expect(isVocalBaselineErased('user-pvb-erased')).toBe(true);
    expect(getCachedVocalBaseline('user-pvb-erased')).toBeUndefined();

    const tracker = new AudioProsodySubtextTracker('user-pvb-erased');
    tracker.observeReport(makeReport({ energyDb: -19, speechRate: 2.5, creak: 0.28 }));
    const postEraseDrop = tracker.summarize('Yeah work was long today', envOn);
    expect(postEraseDrop?.label).toBe('neutral');
    expect(getCachedVocalBaseline('user-pvb-erased')).toBeUndefined();
  });

  it('skips personal baseline when skipPersonalBaseline is true (non-owner on shared mic)', () => {
    const envOn = {
      AUDIO_DIRECT_PROSODY_VECTOR: 'on',
      PERSONAL_VOCAL_BASELINE: 'on',
    };
    cacheVocalBaseline('user-pvb-guest-skip', makeBaseline({ energyDb: -12, speechRateWps: 3.5 }));
    const tracker = new AudioProsodySubtextTracker('user-pvb-guest-skip');
    tracker.observeReport(makeReport({ energyDb: -19, speechRate: 2.5, creak: 0.28 }));
    const guestTurn = tracker.summarize('Guest speaking on shared mic', envOn, true);
    expect(guestTurn?.label).toBe('neutral');
  });

  it('wires end-to-end through attachFrontierV5FrameHub into consumeSessionProsodySubtext', () => {
    const envOn = {
      AUDIO_DIRECT_PROSODY_VECTOR: 'on',
      PERSONAL_VOCAL_BASELINE: 'on',
    };
    cacheVocalBaseline('user-pvb-hub', makeBaseline({ energyDb: -11, speechRateWps: 3.6 }));
    const session = {};
    const detach = attachFrontierV5FrameHub({
      session,
      sessionId: 'sess-pvb-e2e',
      userId: 'user-pvb-hub',
      env: envOn,
    });

    feedFrontierV5Frame(
      session,
      makeReport({ energyDb: -18, speechRate: 2.4, creak: 0.25 }),
      0.1,
      false,
      4000
    );
    commitSessionProsodyTurn(session, 'Just a lot going on right now', envOn);

    const cue = consumeSessionProsodySubtext('sess-pvb-e2e');
    expect(cue).toContain('heavy_exhausted');
    expect(cue).toContain('without mentioning voice metrics or volume');
    detach();
  });
});
