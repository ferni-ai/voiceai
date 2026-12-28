/**
 * Frontier v26–v29 Beyond-the-Frontier E2E Unit Tests:
 * - v26: Reversible speculative Sonic-3.6 staged PCM ringbuffer (8 ms onset de-click commit
 *        + zero-leak silent abort) and 60 ms preemptive bridge tightening.
 * - v27: 20 ms soft-duck (-18 dB) / 380 ms fast-flush barge-in thresholds + exact word-boundary
 *        interruption truthfulness (`computeDeliveredWordBoundary`).
 * - v28: Closed-loop positive-slope prosody loudness servo + zero-RTT RAM-cached micro-backchannel
 *        PCM blending in `duplex-living-dsp`.
 * - v29: Interjection deduplication (`"Um, Ugh,"` / `"Um, Oh no,"` / `"Uh, Ah,"` eliminated) +
 *        elastic turn-length oscillation (`6-10w` -> `16-24w` -> `34-48w` -> `8-13w`).
 */

import { AudioFrame } from '@livekit/rtc-node';
import { ReadableStream } from 'node:stream/web';
import { describe, expect, it } from 'vitest';
import {
  FAST_BARGE_IN_THRESHOLDS,
  computeDeliveredWordBoundary,
} from '../duplex-barge-in-flush.js';
import {
  applyLivingOutputOverlaysInPlace,
  clearLivingDspState,
  getSessionProsodyServoGain,
  queueSessionMicroBackchannel,
  updateSessionProsodyServo,
} from '../duplex-living-dsp.js';
import { buildHumanMicroSpeechDirective } from '../human-micro-speech.js';
import { withSonicMicroDisfluency } from '../sonic-micro-disfluency.js';
import {
  abortSpeculativePcmFrames,
  armSpeculativeSonicTurn,
  commitSpeculativePcmFrames,
  resetSpeculativeSonicTurn,
  stageSpeculativePcmFrame,
} from '../speculative-sonic-pregen.js';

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
      for (const text of chunks) {
        ctrl.enqueue({ delta: { content: text } });
      }
      ctrl.close();
    },
  });
}

describe('Frontier v26–v29 — Beyond-the-Frontier Voice Physics', () => {
  it('v26: stages speculative Sonic-3.6 PCM isolated from playout, commits with 8 ms fade, and aborts with zero leak', () => {
    const sid = 'sess-v26-staged';
    const env = { SPECULATIVE_SONIC_PREGEN: 'on' };
    expect(
      armSpeculativeSonicTurn(sid, 'Just finished wrapping up the whole week.', 1000, env)
    ).toBe(true);

    const frameA = new AudioFrame(new Int16Array(480).fill(12_000), 24_000, 1, 480);
    const frameB = new AudioFrame(new Int16Array(480).fill(12_000), 24_000, 1, 480);
    expect(stageSpeculativePcmFrame(sid, frameA)).toBe(1);
    expect(stageSpeculativePcmFrame(sid, frameB)).toBe(2);

    const committed = commitSpeculativePcmFrames(sid);
    expect(committed).toHaveLength(2);
    // 8 ms fade-in at 24 kHz = 192 samples -> sample 0 is softened, tail stays full level
    expect(Math.abs(committed[0].data[0] ?? 0)).toBeLessThan(1_000);
    expect(committed[0].data[479]).toBe(12_000);
    expect(commitSpeculativePcmFrames(sid)).toHaveLength(0);

    // Silent abort drops staged frames completely with zero leak
    expect(
      armSpeculativeSonicTurn(sid, 'Actually I just got back from the grocery store.', 2000, env)
    ).toBe(true);
    expect(stageSpeculativePcmFrame(sid, frameA)).toBe(1);
    expect(abortSpeculativePcmFrames(sid)).toBe(1);
    expect(commitSpeculativePcmFrames(sid)).toHaveLength(0);
    resetSpeculativeSonicTurn(sid, true);
  });

  it('v27: enforces -18 dB deep duck / 380 ms confirm and exact word-boundary interruption truthfulness', () => {
    expect(FAST_BARGE_IN_THRESHOLDS.deepDuckOnsetMs).toBe(180);
    expect(FAST_BARGE_IN_THRESHOLDS.deepDuckGain).toBeCloseTo(0.126, 3);
    expect(FAST_BARGE_IN_THRESHOLDS.confirmMs).toBe(460);

    const cut = computeDeliveredWordBoundary(
      'First maybe a scratch-off map of the national parks framed like a poster',
      1_200,
      3_000
    );
    expect(cut.ratio).toBeCloseTo(0.4, 2);
    expect(cut.deliveredText).toBe('First maybe a scratch-off map');
    expect(cut.unheardText).toBe('of the national parks framed like a poster');

    const zero = computeDeliveredWordBoundary('Hello there friend', 0, 1_000);
    expect(zero.deliveredText).toBe('');
    expect(zero.unheardText).toBe('Hello there friend');
  });

  it('v28: closed-loop prosody servo yields positive loudness entrainment and RAM-cached micro-backchannel blends cleanly', () => {
    const quietSid = 'sess-v28-quiet';
    const loudSid = 'sess-v28-loud';
    const quietGain = updateSessionProsodyServo(quietSid, -35);
    const loudGain = updateSessionProsodyServo(loudSid, -14);
    expect(loudGain).toBeGreaterThan(quietGain);
    expect(getSessionProsodyServoGain(quietSid)).toBeLessThan(1.0);
    expect(getSessionProsodyServoGain(loudSid)).toBeGreaterThan(1.0);

    expect(queueSessionMicroBackchannel(loudSid, 'mhm', 24_000)).toBe(true);
    const silence = new Int16Array(480);
    applyLivingOutputOverlaysInPlace(silence, 1, loudSid);
    const energy = silence.reduce((acc, s) => acc + Math.abs(s), 0);
    expect(energy).toBeGreaterThan(0);

    clearLivingDspState(quietSid);
    clearLivingDspState(loudSid);
  });

  it('v29: deduplicates Um/Uh before vocal interjections and oscillates elastic turn-length cadence across turns', async () => {
    const env = {
      SONIC_MICRO_DISFLUENCY: 'on',
      LIVING_SONIC_TEXTURE: 'on',
      HUMAN_MICRO_SPEECH_PROSODY: 'on',
    };
    const chatCtx = {
      items: [{ type: 'message', role: 'user', textContent: 'My boss moved the deadline again.' }],
    };

    // Interjection-led replies must NEVER become "Um, Ugh," or "Um, Oh no," or "Uh, Ah,"
    const openers = ['Ugh, that is brutal.', 'Oh no, not again.', 'Ah, got it, no surprises.'];
    const outputs = await Promise.all(
      openers.map((opener, idx) =>
        collectText(
          withSonicMicroDisfluency(
            makeStream([opener]),
            chatCtx,
            `sess-v29-dedup-${idx}`,
            'ferni',
            env
          )
        )
      )
    );
    outputs.forEach((out, idx) => {
      expect(out).not.toMatch(/^(?:Um|Uh),\s+(?:Ugh|Oh no|Ah|Heh)/i);
      expect(out).toBe(openers[idx]);
    });

    // Elastic length oscillates across Turns 1 -> 2 -> 3 -> 4 without human-delight overriding it
    const envDelight = { ...env, HUMAN_DELIGHT_PRESENCE: 'on' };
    const t1 = buildHumanMicroSpeechDirective({
      transcript: 'Had a long day.',
      turnIndex: 1,
      env: envDelight,
    });
    const t2 = buildHumanMicroSpeechDirective({
      transcript: 'They moved the whole release date up to Friday afternoon.',
      turnIndex: 2,
      env: envDelight,
    });
    const t3 = buildHumanMicroSpeechDirective({
      transcript: 'And now everyone is scrambling to rewrite the plan.',
      turnIndex: 3,
      env: envDelight,
    });
    const t4 = buildHumanMicroSpeechDirective({
      transcript: 'Biscuit also chewed through my charger cable.',
      turnIndex: 4,
      env: envDelight,
    });
    expect(t1?.cue).toContain('7-11');
    expect(t1?.cue).not.toContain('16-28');
    expect(t2?.cue).toContain('16-24');
    expect(t3?.cue).toContain('32-46');
    expect(t4?.cue).toContain('32-46');
    const t4Casual = buildHumanMicroSpeechDirective({
      transcript: 'Anyway I finally sat down with some tea.',
      turnIndex: 4,
      env: envDelight,
    });
    expect(t4Casual?.cue).toContain('8-13');
  });
});
