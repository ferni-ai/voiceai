/**
 * Frontier v23–v25 E2E Unit Tests:
 * - v23: Sub-800 ms VAP acoustic unpunctuated EOT speculation + 60 ms endpointing tightening
 *        (while holding incomplete trailing connectors & setup clauses with 0 false starts).
 * - v24: Tightened multi-burst floor-take yield (300 ms voiced / 40 ms burst 2) while preserving
 *        100% 2-syllable backchannel survival ("Uh-huh" 180+80+200 ms, "Mm-hmm" 460 ms).
 * - v25: Breath-valley backchannel activation on 1.4 s+ monologue clauses (140–320 ms valley,
 *        80 ms guard, 0.65 VAP shift block) + Wave 0 Frontier flag graduation manifest validity.
 */

import { describe, expect, it, vi } from 'vitest';
import { createVapPreEotSpeculator } from '../vap-pre-eot-speculator.js';
import { createFastYieldAcousticTracker } from '../duplex-fast-yield.js';
import { BreathValleyBackchannelArbiter } from '../breath-valley-backchannel.js';
import {
  GRADUATION_MANIFEST,
  getGraduationEntry,
  validateGraduationManifest,
} from '../../../config/flag-graduation-manifest.js';
import { FLAG_MANIFEST } from '../../../config/flag-manifest.js';

const vapProj = (pShift: number, pBackchannel: number) => ({
  pNowCaller: 0.2,
  pFutureCaller: 1 - pShift,
  pShift,
  pHold: 1 - pShift,
  pBackchannel,
  pInterrupt: 0.05,
  entropy: 0.3,
  speculativeTrigger: pShift >= 0.6,
  backchannelTrigger: pBackchannel >= 0.6,
  usingNativeVap: true,
  usingOnnx: true,
  timestampMs: 1000,
});

describe('Frontier v23–v25 — Sub-800 ms EOU, Fast Duplex Yield, Breath-Valley & Flag Graduation', () => {
  it('v23: fires 60 ms acoustic pre-EOT on strong VAP drop even before Ink-2 punctuation, while holding trailing connectors', () => {
    const onAcousticEot = vi.fn().mockReturnValue(60);
    const spec = createVapPreEotSpeculator({
      sessionId: 'sess-v23-test',
      endpointActuator: {
        onAcousticEot,
        restoreBaseDelay: vi.fn(),
        snapshot: vi.fn(),
      } as unknown as Parameters<typeof createVapPreEotSpeculator>[0]['endpointActuator'],
      env: { VAP_PRE_EOT_SPECULATION: 'on' },
    });
    expect(spec).not.toBeNull();
    if (!spec) throw new Error('expected speculator');

    // Mid-sentence trailing connector must NOT speculate even at high pShift
    spec.observeTranscript('I went to the store and', true);
    const heldConnector = spec.onSpeculativeTurnShift(vapProj(0.9, 0.1), 1000);
    expect(heldConnector).toBe(false);
    expect(onAcousticEot).not.toHaveBeenCalled();

    // Complete unpunctuated final clause with strong acoustic pShift >= 0.82 fires at 60 ms
    spec.observeTranscript('Just got home from work', true);
    const fired = spec.onSpeculativeTurnShift(vapProj(0.85, 0.1), 1200);
    expect(fired).toBe(true);
    expect(onAcousticEot).toHaveBeenCalledWith(
      expect.objectContaining({
        endTurn: true,
        recommendedWaitMs: 60,
        reason: 'vap_acoustic_unpunct_speculation',
      })
    );
  });

  it('v24: cuts multi-burst floor-take at 280 ms voiced while surviving 2-syllable backchannels 100%', () => {
    const tracker = createFastYieldAcousticTracker();
    const tuning = { bargeInMinSpeechMs: 420 };

    // 2-syllable "Uh-huh": 180 ms + 80 ms dip + 200 ms = 380 ms voiced, gap < 120 ms -> survives
    for (let t = 20; t <= 460; t += 20) {
      if (t > 180 && t <= 260) {
        tracker.observeQuiet(20);
      } else {
        const res = tracker.observeSpeech(20, tuning);
        expect(res.shouldYield).toBe(false);
      }
    }

    tracker.reset();
    // Multi-word floor take: 260 ms ("Wait,") + 140 ms pause + 100 ms ("sorry") -> yields at 280 ms voiced
    // (v61, #5911: MULTI_BURST_VOICED_MS 260, so the first 20 ms frame of the second burst yields)
    let yieldedAtVoiced: number | null = null;
    for (let t = 20; t <= 520; t += 20) {
      if (t > 260 && t <= 400) {
        tracker.observeQuiet(20);
      } else {
        const res = tracker.observeSpeech(20, tuning);
        if (res.shouldYield && yieldedAtVoiced === null) {
          yieldedAtVoiced = res.totalVoicedMs;
        }
      }
    }
    expect(yieldedAtVoiced).toBe(280);
  });

  it('v25: activates breath-valley backchannel on 1.4 s monologue clauses and validates Wave 0 Frontier flag graduations', () => {
    const arbiter = new BreathValleyBackchannelArbiter('ferni');
    const armed = arbiter.observeFrame({
      report: {
        silenceMs: 150,
        voicedMs: 1450,
        energyTrendDbPerS: -1.8,
        hasTrailingInhale: false,
        isDoubleTalk: false,
      },
      nowMs: 5000,
      agentSpeaking: false,
      vapEndProb: 0.58,
    });
    expect(armed.reason).toBe('armed_in_breath_valley');

    const fired = arbiter.observeFrame({
      report: {
        silenceMs: 240,
        voicedMs: 1450,
        energyTrendDbPerS: -1.8,
        hasTrailingInhale: false,
        isDoubleTalk: false,
      },
      nowMs: 5090,
      agentSpeaking: false,
      vapEndProb: 0.58,
    });
    expect(fired.action).toBe('fire');
    expect(fired.token).toBe('Mm');

    const errors = validateGraduationManifest(
      new Set(Object.keys(FLAG_MANIFEST)),
      GRADUATION_MANIFEST
    );
    expect(errors).toEqual([]);
    expect(getGraduationEntry('GROUP_CALL')?.disposition).toBe('promote_wave0');
    expect(getGraduationEntry('DIRECT_RUST_WEBRTC_OUTPUT')?.disposition).toBe('promote_wave0');
    expect(getGraduationEntry('RUST_MEDIA_PLANE_BINARY')?.disposition).toBe('promote_wave0');
  });
});
