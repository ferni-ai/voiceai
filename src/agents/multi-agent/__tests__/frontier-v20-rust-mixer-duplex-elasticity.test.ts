/**
 * Frontier v20+v21 E2E Suite:
 * 1. Rust multi-track group mixer adapter (`RoomMixInput` + `dominantSpeaker` fail-closed overlap)
 * 2. Elastic `vsHuman` Turn-Length progression (Turn 1: 7-11 words -> Turn 2: 16-24 -> Turn 3: 32-46)
 * 3. Hangover-free acoustic multi-burst barge-in vs 2-syllable backchannel survival
 */

import { describe, expect, it } from 'vitest';
import { AudioFrame } from '@livekit/rtc-node';
import { ReadableStream } from 'node:stream/web';
import { RoomMixInput, MIX_SAMPLE_RATE } from '../../group-conversation/room-mix-input.js';
import { TalkerLedger } from '../../group-conversation/talker-ledger.js';
import { createFastYieldAcousticTracker } from '../duplex-fast-yield.js';
import { buildHumanMicroSpeechDirective } from '../human-micro-speech.js';

function sineFrame(freqHz: number, amp: number): AudioFrame {
  const data = new Int16Array(160);
  for (let i = 0; i < 160; i++) {
    data[i] = Math.round(Math.sin((2 * Math.PI * freqHz * i) / MIX_SAMPLE_RATE) * amp);
  }
  return new AudioFrame(data, MIX_SAMPLE_RATE, 1, 160);
}

function openStreamOf(frames: AudioFrame[]): {
  stream: ReadableStream<AudioFrame>;
  finish: () => void;
} {
  let closeFn: () => void = () => undefined;
  const stream = new ReadableStream<AudioFrame>({
    start(c) {
      for (const f of frames) c.enqueue(f);
      closeFn = () => c.close();
    },
  });
  return { stream, finish: closeFn };
}

describe('Frontier v20+v21: Rust Group Mixer, Elastic vsHuman & Hangover-Free Duplex', () => {
  it('E2E 1: RoomMixInput mixes owner + guest frames cleanly and exposes dominantSpeaker attribution', async () => {
    const ledger = new TalkerLedger('owner_sam');
    const mix = new RoomMixInput(ledger);

    const silentFrames = Array.from({ length: 10 }, () => sineFrame(200, 0));
    const momFrames = Array.from({ length: 10 }, () => sineFrame(260, 6000));

    const tStart = performance.now() - 5;
    const momStream = openStreamOf(momFrames);
    const ownerStream = openStreamOf(silentFrames);
    mix.addTrack('guest_mom', momStream.stream);
    // Yield microtask so guest frames enqueue before owner clock frames arrive
    await new Promise<void>((r) => {
      setTimeout(r, 15);
    });
    mix.addTrack('owner_sam', ownerStream.stream);

    const reader = mix.stream.getReader();
    const outFrames: AudioFrame[] = [];
    for (let i = 0; i < 6; i++) {
      // eslint-disable-next-line no-await-in-loop -- reading mixed audio stream sequentially
      const { done, value } = await reader.read();
      if (done || !value) break;
      outFrames.push(value);
    }
    reader.releaseLock();
    const tEnd = performance.now() + 50;

    expect(outFrames.length).toBeGreaterThanOrEqual(6);
    expect(mix.dominantSpeaker(tStart, tEnd)).toBe('guest_mom');
    momStream.finish();
    ownerStream.finish();
    await mix.close();
  });

  it('E2E 2: LIVING_SONIC_TEXTURE calibrates Turn 1 (7-11) -> Turn 2 (16-24) -> Turn 3 (32-46) for vsHuman length elasticity', () => {
    const env = { LIVING_SONIC_TEXTURE: 'on', HUMAN_DELIGHT_PRESENCE: 'on' };
    const t1 = buildHumanMicroSpeechDirective({
      personaId: 'ferni',
      transcript: 'My cat knocked my coffee mug right off the desk.',
      turnIndex: 1,
      env,
    });
    const t2 = buildHumanMicroSpeechDirective({
      personaId: 'ferni',
      transcript: 'She looked me dead in the eye while doing it.',
      turnIndex: 2,
      env,
    });
    const t3 = buildHumanMicroSpeechDirective({
      personaId: 'ferni',
      transcript: 'I think she is plotting against me.',
      turnIndex: 3,
      env,
    });

    expect(t1?.cue).toContain('7-11');
    expect(t2?.cue).toContain('16-24');
    expect(t3?.cue).toContain('32-46');
  });

  it('E2E 3: hangover-free acoustic frames preserve 2-syllable backchannels while cutting multi-word barge-ins at 680 ms', () => {
    const tuning = { bargeInMinSpeechMs: 460, route: 'web' };

    // 2-syllable "Uh-huh" (180 ms + 80 ms dip + 200 ms = 380 ms voiced) without hangover -> survives!
    const bc = createFastYieldAcousticTracker();
    for (let t = 20; t <= 460; t += 20) {
      const voiced = t <= 180 || t > 260;
      if (voiced) expect(bc.observeSpeech(20, tuning).shouldYield).toBe(false);
      else bc.observeQuiet(20);
    }

    // Real interrupt "Wait, [200ms] sorry..." without 120ms hangover blurring the 200ms gap -> yields!
    const cut = createFastYieldAcousticTracker();
    let yieldedAt: number | null = null;
    for (let t = 20; t <= 800; t += 20) {
      const voiced = t <= 320 || t > 520;
      if (voiced) {
        if (cut.observeSpeech(20, tuning).shouldYield && yieldedAt === null) yieldedAt = t;
      } else {
        cut.observeQuiet(20);
      }
    }
    expect(yieldedAt).not.toBeNull();
    expect(yieldedAt ?? 9999).toBeLessThanOrEqual(620);
  });
});
