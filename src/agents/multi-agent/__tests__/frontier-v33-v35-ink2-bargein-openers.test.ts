/**
 * Frontier v33–v35 E2E Unit Tests:
 * - v33: Ink-2 `frontier` turn profile (`start: 0.78`, `eagerEnd: 0.72`, `end: 0.48`) activated
 *        automatically under `SMART_TURN_VAD_EOT=on` + `PREEMPTIVE_SUBSECOND_BRIDGE=on`, and
 *        preserved (never clamped back to 0.35) by `multimodalEotInkProfile`.
 * - v34: Live WAV-calibrated true 16 kHz consonant-ZCR floor-take (`60 ms` crisp consonant
 *        ZCR >= 0.14 at `rms >= -30 dBFS`, `>= 220 ms` voiced) cuts `"Wait, sorry..."` cleanly
 *        while surviving 100% of live-measured backchannels (`Mm-hmm`, `Yeah`, `Uh-huh`, max
 *        16 kHz ZCR 0.0819).
 * - v35: Sticky `"Oh man,"` example removed from playful directive + per-session opening-phrase
 *        deduplication prevents repeating `"Oh man,"` across consecutive turns.
 */

import { ReadableStream } from 'node:stream/web';
import { describe, expect, it } from 'vitest';
import { INK_TURN_PROFILES, inkTurnProfile } from '../../model-provider/cartesia-cascade.js';
import { multimodalEotInkProfile } from '../../../speech/turn-taking/multimodal-eot.js';
import { createFastYieldAcousticTracker } from '../duplex-fast-yield.js';
import { buildHumanMicroSpeechDirective } from '../human-micro-speech.js';
import { withSonicMicroDisfluency } from '../sonic-micro-disfluency.js';

async function collectText(stream: ReadableStream<unknown>): Promise<string> {
  const reader = stream.getReader();
  let out = '';
  for (;;) {
    // eslint-disable-next-line no-await-in-loop -- streaming reader pull loop
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = value as { delta?: { content?: string } };
    if (chunk.delta?.content) out += chunk.delta.content;
  }
  return out;
}

function makeStream(chunks: string[]): ReadableStream<unknown> {
  return new ReadableStream({
    start(ctrl) {
      for (const text of chunks) ctrl.enqueue({ delta: { content: text } });
      ctrl.close();
    },
  });
}

describe('Frontier v33–v35 — Ink-2 Frontier Profile, WAV-Calibrated Barge-In & Opener Diversity', () => {
  it('v33: activates frontier Ink-2 eager-end (0.72) under SMART_TURN_VAD_EOT + PREEMPTIVE_SUBSECOND_BRIDGE without clamping', () => {
    const env = {
      SMART_TURN_VAD_EOT: 'on',
      PREEMPTIVE_SUBSECOND_BRIDGE: 'on',
      LIVEKIT_EOT_V1_1: 'on',
    };
    const prof = inkTurnProfile(env);
    expect(prof).toEqual(INK_TURN_PROFILES.frontier);
    expect(prof.eagerEndThreshold).toBe(0.72);
    expect(prof.endThreshold).toBe(0.48);

    // Must stay strictly inside Ink-2 valid socket contract: 0.05 <= end <= 0.50 < eager < start
    expect(prof.endThreshold).toBeLessThanOrEqual(0.5);
    expect(prof.endThreshold).toBeLessThan(prof.eagerEndThreshold);
    expect(prof.eagerEndThreshold).toBeLessThan(prof.startThreshold);

    // multimodalEotInkProfile preserves 0.48 on web calls under SMART_TURN_VAD_EOT=on
    const effective = multimodalEotInkProfile(prof, { phone: false }, env);
    expect(effective.endThreshold).toBe(0.48);
    expect(effective.eagerEndThreshold).toBe(0.72);
  });

  it('v34: WAV-calibrated consonant ZCR yields on real "Wait, sorry..." onset while surviving 100% of Mm-hmm/Yeah/Uh-huh', () => {
    const tracker = createFastYieldAcousticTracker();
    const tuning = { bargeInMinSpeechMs: 420, route: 'web' };

    // Live-measured backchannels (t2 Mm-hmm, t3 Yeah, t7 Uh-huh): loud (-13.5 dB) but low true
    // 16 kHz ZCR (<= 0.0819; 3x the legacy 48 kHz-normalized <= 0.0273 scale fixed in #5807)
    for (const peakZcr of [0.0819, 0.0756, 0.0651]) {
      tracker.reset();
      for (let t = 20; t <= 500; t += 20) {
        const v = tracker.observeSpeech(20, tuning, { rmsDb: -13.5, zcr: peakZcr });
        expect(v.shouldYield).toBe(false);
      }
    }

    // Live-measured t5 interrupt ("Wait, sorry..." — crisp W/t/s/r consonants interspersed with
    // vowels, expressed on the true 16 kHz ZCR scale returned by frameZcr since #5807)
    tracker.reset();
    const t5Frames = [
      { rmsDb: -28.4, zcr: 0.4914 },
      { rmsDb: -14.7, zcr: 0.3414 },
      { rmsDb: -14.7, zcr: 0.3414 },
      { rmsDb: -13.3, zcr: 0.0426 },
      { rmsDb: -14.8, zcr: 0.0507 },
      { rmsDb: -25.5, zcr: 0.2751 },
      { rmsDb: -25.5, zcr: 0.2751 },
      { rmsDb: -14.8, zcr: 0.2076 },
      { rmsDb: -14.8, zcr: 0.2076 },
      { rmsDb: -13.8, zcr: 0.0324 },
      { rmsDb: -13.0, zcr: 0.0324 },
      { rmsDb: -17.5, zcr: 0.1137 },
      { rmsDb: -18.9, zcr: 0.3108 },
      { rmsDb: -21.2, zcr: 0.5 },
    ];
    let yieldedAtMs: number | null = null;
    for (let i = 0; i < t5Frames.length; i++) {
      const v = tracker.observeSpeech(20, tuning, t5Frames[i]);
      if (v.shouldYield && yieldedAtMs === null) {
        yieldedAtMs = (i + 1) * 20;
      }
    }
    expect(yieldedAtMs).toBe(220);
  });

  it('v35: removes sticky "Oh man," example and deduplicates repeated stock openers across turns', async () => {
    const directive = buildHumanMicroSpeechDirective({
      transcript: 'My cat knocked water onto my keyboard.',
      turnIndex: 1,
      env: { LIVING_SONIC_TEXTURE: 'on', HUMAN_MICRO_SPEECH_PROSODY: 'on' },
    });
    expect(directive?.cue).not.toContain('Oh man');

    const env = { SONIC_MICRO_DISFLUENCY: 'on' };
    const sid = 'sess-v35-opener-dedup';
    const chatCtx = {
      items: [{ type: 'message', role: 'user', textContent: 'Work was chaotic this week.' }],
    };

    const t1 = await collectText(
      withSonicMicroDisfluency(
        makeStream(['Oh man, cats have zero remorse about that.']),
        chatCtx,
        sid,
        'ferni',
        env
      )
    );
    const t2 = await collectText(
      withSonicMicroDisfluency(
        makeStream(['Oh man, they definitely know the exact second you care.']),
        chatCtx,
        sid,
        'ferni',
        env
      )
    );
    expect(t1).toContain('Oh man,');
    expect(t2).not.toMatch(/Oh man,/i);
    expect(t2).toMatch(/they definitely know/i);
  });
});
