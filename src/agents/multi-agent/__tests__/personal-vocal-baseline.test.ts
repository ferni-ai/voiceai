import { afterEach, describe, expect, it } from 'vitest';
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
import {
  clearPersonalVocalBaseline,
  getPersonalVocalBaseline,
  personalVocalBaselineOn,
  updatePersonalVocalBaseline,
} from '../personal-vocal-baseline.js';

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

describe('PERSONAL_VOCAL_BASELINE (rolling per-user vocal baseline)', () => {
  afterEach(() => {
    clearPersonalVocalBaseline();
    clearSessionProsodySubtext('sess-pvb-e2e');
  });

  it('defaults off and leaves AudioProsodySubtextTracker behavior unchanged when off', () => {
    expect(personalVocalBaselineOn({})).toBe(false);
    const envOff = { AUDIO_DIRECT_PROSODY_VECTOR: 'on' };
    const tracker = new AudioProsodySubtextTracker('user-flag-off');

    for (let i = 0; i < 3; i++) {
      tracker.observeReport(makeReport({ energyDb: -12, speechRate: 3.5, creak: 0.1 }));
      tracker.summarize('Tell me about the weekend plan', envOff);
      tracker.resetTurn();
    }
    expect(getPersonalVocalBaseline('user-flag-off')).toBeNull();

    // Without personal baseline, a drop to -19 dBFS / 2.5 wps stays neutral against population floors
    tracker.observeReport(makeReport({ energyDb: -19, speechRate: 2.5, creak: 0.28 }));
    const drop = tracker.summarize('Yeah work was long today', envOff);
    expect(drop?.label).toBe('neutral');
  });

  it('catches personal energy and pace drops in an energetic caller without mentioning metrics', () => {
    const envOn = {
      AUDIO_DIRECT_PROSODY_VECTOR: 'on',
      PERSONAL_VOCAL_BASELINE: 'on',
    };
    const tracker = new AudioProsodySubtextTracker('user-energetic');

    // Calibrate 3 clean energetic turns (-12 dBFS, 3.5 wps, creak 0.10)
    for (let i = 0; i < 3; i++) {
      tracker.observeReport(makeReport({ energyDb: -12, speechRate: 3.5, creak: 0.1 }));
      const p = tracker.summarize('Had a great morning walk before meetings', envOn);
      expect(p?.label).toBe('neutral');
      tracker.resetTurn();
    }
    expect(getPersonalVocalBaseline('user-energetic')?.calibratedTurns).toBe(3);

    // Turn 4: drops 7 dB and slows ~29% — still above population floor (-26 dB / 2.3 wps),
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
    const baseline = getPersonalVocalBaseline('user-energetic');
    expect(baseline?.calibratedTurns).toBe(3);
    expect(baseline?.energyDb).toBeCloseTo(-12, 1);
  });

  it('avoids false-positive fatigue reads on a naturally soft-spoken caller', () => {
    const envOn = {
      AUDIO_DIRECT_PROSODY_VECTOR: 'on',
      PERSONAL_VOCAL_BASELINE: 'on',
    };
    const tracker = new AudioProsodySubtextTracker('user-soft');

    // Naturally soft, unhurried speaker (-27 dBFS, 2.1 wps, creak 0.36)
    for (let i = 0; i < 3; i++) {
      tracker.observeReport(makeReport({ energyDb: -27, speechRate: 2.1, creak: 0.36 }));
      tracker.summarize('Reading a quiet book this evening', envOn);
      tracker.resetTurn();
    }

    // Turn 4 at their normal baseline reads neutral instead of false-positive heavy_exhausted
    tracker.observeReport(makeReport({ energyDb: -27, speechRate: 2.1, creak: 0.36 }));
    const normal = tracker.summarize('Thinking about cooking pasta tonight', envOn);
    expect(normal?.label).toBe('neutral');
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
      userId: 'user-hub-e2e',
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

  it('bounds tracked users in LRU memory', () => {
    const envOn = { PERSONAL_VOCAL_BASELINE: 'on' };
    for (let i = 0; i < 270; i++) {
      updatePersonalVocalBaseline(
        `user-${i}`,
        { energyDb: -16, speechRateWps: 3.0, glottalCreak: 0.1 },
        false,
        envOn
      );
    }
    expect(getPersonalVocalBaseline('user-0')).toBeNull();
    expect(getPersonalVocalBaseline('user-269')).not.toBeNull();
  });
});
