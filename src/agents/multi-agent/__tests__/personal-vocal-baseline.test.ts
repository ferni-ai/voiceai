import { afterEach, describe, expect, it } from 'vitest';
import {
  clearCachedVocalBaseline,
  getCachedVocalBaseline,
  isVocalBaselineErased,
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

function makeReport(opts: {
  energyDb: number;
  speechRate: number;
  creak?: number;
  f0Slope?: number;
  prox?: number;
  sceneEvent?: PerceptionFrameReport['sceneEvent'];
}): PerceptionFrameReport {
  return {
    cleanedPcm: new Int16Array(320),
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
];

describe('PERSONAL_VOCAL_BASELINE (unified rolling per-user baseline)', () => {
  afterEach(() => {
    for (const u of TEST_USERS) clearCachedVocalBaseline(u, false);
    clearSessionProsodySubtext('sess-pvb-e2e');
  });

  it('defaults off and leaves AudioProsodySubtextTracker behavior unchanged when off', () => {
    const envOff = { AUDIO_DIRECT_PROSODY_VECTOR: 'on' };
    const tracker = new AudioProsodySubtextTracker('user-pvb-off');

    for (let i = 0; i < 3; i++) {
      tracker.observeReport(makeReport({ energyDb: -12, speechRate: 3.5, creak: 0.1 }));
      tracker.summarize('Tell me about the weekend plan', envOff);
      tracker.resetTurn();
    }
    expect(getCachedVocalBaseline('user-pvb-off')).toBeUndefined();

    // Without personal baseline, a drop to -19 dBFS / 2.5 wps stays neutral against population floors
    tracker.observeReport(makeReport({ energyDb: -19, speechRate: 2.5, creak: 0.28 }));
    const drop = tracker.summarize('Yeah work was long today', envOff);
    expect(drop?.label).toBe('neutral');
  });

  it('catches personal energy and pace drops in an energetic caller without poisoning baseline', () => {
    const envOn = {
      AUDIO_DIRECT_PROSODY_VECTOR: 'on',
      PERSONAL_VOCAL_BASELINE: 'on',
    };
    const tracker = new AudioProsodySubtextTracker('user-pvb-energetic');

    // Calibrate 3 clean energetic turns (-12 dBFS, 3.5 wps, creak 0.10)
    for (let i = 0; i < 3; i++) {
      tracker.observeReport(makeReport({ energyDb: -12, speechRate: 3.5, creak: 0.1 }));
      const p = tracker.summarize('Had a great morning walk before meetings', envOn);
      expect(p?.label).toBe('neutral');
      tracker.resetTurn();
    }
    expect(getCachedVocalBaseline('user-pvb-energetic')?.sampleCount).toBe(3);

    // Turn 4: drops 7 dB and slows ~29% — above population floor (-26 dB / 2.3 wps),
    // but clearly depleted relative to *their* own voice.
    tracker.observeReport(makeReport({ energyDb: -19, speechRate: 2.5, creak: 0.28 }));
    const depleted = tracker.summarize('Yeah work was long today', envOn);
    expect(depleted?.label).toBe('heavy_exhausted');
    expect(depleted?.summary).toContain('without mentioning voice metrics or volume');
    tracker.resetTurn();

    // Turn 5: dismissive "I'm fine" with rising F0 (+10) but -6 dB below personal baseline
    tracker.observeReport(makeReport({ energyDb: -18, speechRate: 3.2, creak: 0.12, f0Slope: 10 }));
    const guarded = tracker.summarize("I'm fine", envOn);
    expect(guarded?.label).toBe('incongruent_guarded');
    expect(guarded?.summary).toContain(
      'without interrogating or mentioning how their voice sounds'
    );

    // Neither distressed turn poisoned the calibrated healthy baseline
    const baseline = getCachedVocalBaseline('user-pvb-energetic');
    expect(baseline?.sampleCount).toBe(3);
    expect(baseline?.energyDb).toBeCloseTo(-12, 1);
  });

  it('avoids false-positive fatigue reads on a naturally soft-spoken caller', () => {
    const envOn = {
      AUDIO_DIRECT_PROSODY_VECTOR: 'on',
      PERSONAL_VOCAL_BASELINE: 'on',
    };
    const tracker = new AudioProsodySubtextTracker('user-pvb-soft');

    // Naturally soft, unhurried speaker (-27 dBFS, 2.1 wps, mild creak 0.26)
    for (let i = 0; i < 3; i++) {
      tracker.observeReport(makeReport({ energyDb: -27, speechRate: 2.1, creak: 0.26 }));
      tracker.summarize('Reading a quiet book this evening', envOn);
      tracker.resetTurn();
    }
    expect(getCachedVocalBaseline('user-pvb-soft')?.sampleCount).toBe(3);

    // Turn 4 at their normal soft volume and pace (even at population creak threshold 0.36, delta +0.10 < 0.16)
    tracker.observeReport(makeReport({ energyDb: -27, speechRate: 2.1, creak: 0.36 }));
    const normal = tracker.summarize('Thinking about cooking pasta tonight', envOn);
    expect(normal?.label).toBe('neutral');
  });

  it('respects GDPR account erasure via eraseVocalBaselineForUser and refuses post-erase writes', async () => {
    const envOn = {
      AUDIO_DIRECT_PROSODY_VECTOR: 'on',
      PERSONAL_VOCAL_BASELINE: 'on',
    };
    const tracker = new AudioProsodySubtextTracker('user-pvb-erased');

    for (let i = 0; i < 3; i++) {
      tracker.observeReport(makeReport({ energyDb: -12, speechRate: 3.5, creak: 0.1 }));
      tracker.summarize('Normal morning update', envOn);
      tracker.resetTurn();
    }
    expect(getCachedVocalBaseline('user-pvb-erased')?.sampleCount).toBe(3);

    // Erase account vocal baseline
    await eraseVocalBaselineForUser('user-pvb-erased', null);
    expect(isVocalBaselineErased('user-pvb-erased')).toBe(true);
    expect(getCachedVocalBaseline('user-pvb-erased')).toBeUndefined();

    // Live session after erase must NOT re-create the baseline or use erased state
    tracker.observeReport(makeReport({ energyDb: -19, speechRate: 2.5, creak: 0.28 }));
    const postEraseDrop = tracker.summarize('Yeah work was long today', envOn);
    expect(postEraseDrop?.label).toBe('neutral');
    tracker.resetTurn();

    tracker.observeReport(makeReport({ energyDb: -12, speechRate: 3.5, creak: 0.1 }));
    tracker.summarize('Another clean turn after erase', envOn);
    expect(getCachedVocalBaseline('user-pvb-erased')).toBeUndefined();
  });

  it('skips baseline updates when skipBaselineUpdate is true (non-owner on shared mic)', () => {
    const envOn = {
      AUDIO_DIRECT_PROSODY_VECTOR: 'on',
      PERSONAL_VOCAL_BASELINE: 'on',
    };
    const tracker = new AudioProsodySubtextTracker('user-pvb-guest-skip');
    tracker.observeReport(makeReport({ energyDb: -12, speechRate: 3.5, creak: 0.1 }));
    tracker.summarize('Guest speaking on shared mic', envOn, true);
    expect(getCachedVocalBaseline('user-pvb-guest-skip')).toBeUndefined();
  });

  it('wires end-to-end through attachFrontierV5FrameHub into consumeSessionProsodySubtext', () => {
    const envOn = {
      AUDIO_DIRECT_PROSODY_VECTOR: 'on',
      PERSONAL_VOCAL_BASELINE: 'on',
    };
    const session = {};
    const detach = attachFrontierV5FrameHub({
      session,
      sessionId: 'sess-pvb-e2e',
      userId: 'user-pvb-hub',
      env: envOn,
    });

    for (let i = 0; i < 3; i++) {
      feedFrontierV5Frame(
        session,
        makeReport({ energyDb: -11, speechRate: 3.6, creak: 0.08 }),
        0.1,
        false,
        i * 1000
      );
      commitSessionProsodyTurn(session, 'Feeling energized after that run', envOn);
    }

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
