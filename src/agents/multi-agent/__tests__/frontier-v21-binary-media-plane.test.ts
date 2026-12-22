/**
 * Frontier v21 E2E Suite:
 * 1. Synchronous hardware queue drain + `dropCutReply()` inside `BARGE_IN_FASTPATH` interrupt hook
 *    (`drainOutputQueueBeforeClear(output, env, true)` cuts `rtc.AudioSource` queue in <1 ms).
 * 2. Zero-copy binary IPC framing (`BinaryMediaPlaneClient` over raw streams) round-trips
 *    `beginReply`, `pushSpeechPcm`, `renderTick`, `immediateHardCut`, and `pushMicPcm`.
 */

import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { voice } from '@livekit/agents';
import { drainOutputQueueBeforeClear } from '../duplex-fast-yield.js';
import { BinaryMediaPlaneClient } from '../rust-media-plane-binary.js';

function encodeBinaryFrame(op: number, payload: Buffer): Buffer {
  const out = Buffer.allocUnsafe(5 + payload.length);
  out.writeUInt8(op, 0);
  out.writeUInt32LE(payload.length, 1);
  payload.copy(out, 5);
  return out;
}

describe('Frontier v21: Synchronous Fastpath Hardware Cut & Binary Media-Plane IPC', () => {
  const savedFastYield = process.env.DUPLEX_FAST_YIELD;

  afterEach(() => {
    if (savedFastYield === undefined) delete process.env.DUPLEX_FAST_YIELD;
    else process.env.DUPLEX_FAST_YIELD = savedFastYield;
  });

  it('E2E 1: drainOutputQueueBeforeClear with dropCut=true synchronously calls pauseNow + dropCutReply', () => {
    process.env.DUPLEX_FAST_YIELD = 'on';
    const order: string[] = [];
    const fakeResumeBuffer = {
      pauseNow: vi.fn(() => order.push('pauseNow')),
      dropCutReply: vi.fn(() => order.push('dropCutReply')),
      nextInChain: {
        audioSource: { queuedDuration: 240, clearQueue: vi.fn() },
      },
    } as unknown as voice.AudioOutput;

    const mode = drainOutputQueueBeforeClear(fakeResumeBuffer, process.env, true);
    expect(mode).toBe('resume_buffer_pause');
    expect(order).toEqual(['pauseNow', 'dropCutReply']);
  });

  it('E2E 2: BinaryMediaPlaneClient round-trips zero-base64 PCM + immediateHardCut + mic report', async () => {
    const toServer = new PassThrough();
    const toClient = new PassThrough();

    // Minimal in-memory mock of `ferni-media-plane --binary` responder
    let rx = Buffer.alloc(0);
    toServer.on('data', (chunk: Buffer) => {
      rx = Buffer.concat([rx, chunk]);
      while (rx.length >= 5) {
        const op = rx.readUInt8(0);
        const len = rx.readUInt32LE(1);
        if (rx.length < 5 + len) break;
        rx = rx.subarray(5 + len);
        if (op === 0x01 || op === 0x02 || op === 0x03 || op === 0xff) {
          const ack = Buffer.alloc(5);
          ack.writeUInt8(op, 0);
          ack.writeFloatLE(op === 0x02 ? 20.0 : op === 0x03 ? 19.5 : 0, 1);
          toClient.write(encodeBinaryFrame(0x81, ack));
        } else if (op === 0x04) {
          const tick = Buffer.alloc(17 + 8);
          tick.writeUInt32LE(42, 0);
          tick.writeFloatLE(20.0, 4);
          tick.writeFloatLE(0.0, 8);
          tick.writeFloatLE(0.0, 12);
          tick.writeUInt8(1, 16);
          toClient.write(encodeBinaryFrame(0x82, tick));
        } else if (op === 0x05) {
          const rep = Buffer.alloc(8);
          rep.writeUInt8(1, 0); // shouldYield
          rep.writeUInt8(2, 1); // burstCount
          rep.writeUInt16LE(400, 2); // totalVoicedMs
          rep.writeFloatLE(-19.5, 4); // rmsDb
          toClient.write(encodeBinaryFrame(0x83, rep));
        }
      }
    });

    // Construct client via private ctor for deterministic stream test
    const Ctor = BinaryMediaPlaneClient as unknown as new (
      r: PassThrough,
      w: PassThrough,
      c: null
    ) => BinaryMediaPlaneClient;
    const client = new Ctor(toClient, toServer, null);

    await client.beginReply();
    const queuedMs = await client.pushSpeechPcm(new Int16Array(480));
    expect(queuedMs).toBeCloseTo(20.0, 1);

    const deliveredMs = await client.immediateHardCut();
    expect(deliveredMs).toBeCloseTo(19.5, 1);

    const tick = await client.renderTick(4, true);
    expect(tick.tickUs).toBe(42);
    expect(tick.interruptFadeComplete).toBe(true);
    expect(tick.pcm?.length).toBe(4);

    const mic = await client.pushMicPcm(new Int16Array(320), true, true);
    expect(mic.shouldYield).toBe(true);
    expect(mic.burstCount).toBe(2);
    expect(mic.totalVoicedMs).toBe(400);

    await client.shutdown();
  });
});
