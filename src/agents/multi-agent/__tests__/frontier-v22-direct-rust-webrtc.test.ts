/**
 * Frontier v22 tests: Direct Rust WebRTC Output (`DIRECT_RUST_WEBRTC_OUTPUT`).
 *
 * Proves:
 * 1. Flag off leaves `outputQueueMs` / `roomOutputOptions` untouched (default SDK behavior).
 * 2. Flag on bounds `roomOutputOptions` to 80 ms when `OUTPUT_QUEUE_MS` is unset, while
 *    still honoring an explicit `OUTPUT_QUEUE_MS` override.
 * 3. Hard-cut barge-in drains `rtc.AudioSource.clearQueue()` synchronously even when
 *    JS-side `queuedDuration` reports 0 or sits downstream of `ResumeBufferOutput`.
 */

import { describe, expect, it, vi } from 'vitest';
import type { voice } from '@livekit/agents';
import {
  directRustWebRtcOutputOn,
  flushDirectWebRtcSource,
  resolveDirectOutputQueueMs,
} from '../direct-rust-webrtc-output.js';
import { outputQueueMs, roomOutputOptions } from '../room-output-options.js';
import { drainOutputQueueBeforeClear } from '../duplex-fast-yield.js';

describe('Frontier v22 — Direct Rust WebRTC Output', () => {
  it('defaults off and preserves SDK default queue depth', () => {
    expect(directRustWebRtcOutputOn({})).toBe(false);
    expect(resolveDirectOutputQueueMs(undefined, {})).toBeUndefined();
    expect(outputQueueMs({})).toBeUndefined();
    expect(roomOutputOptions({})).toEqual({});
  });

  it('bounds room output queue to 80 ms when DIRECT_RUST_WEBRTC_OUTPUT=on', () => {
    const env = { DIRECT_RUST_WEBRTC_OUTPUT: 'on' };
    expect(directRustWebRtcOutputOn(env)).toBe(true);
    expect(outputQueueMs(env)).toBe(80);
    expect(roomOutputOptions(env)).toEqual({ outputOptions: { queueSizeMs: 80 } });
  });

  it('honors explicit OUTPUT_QUEUE_MS override over the 80 ms default', () => {
    const env = { DIRECT_RUST_WEBRTC_OUTPUT: 'on', OUTPUT_QUEUE_MS: '60' };
    expect(outputQueueMs(env)).toBe(60);
    expect(roomOutputOptions(env)).toEqual({ outputOptions: { queueSizeMs: 60 } });
  });

  it('flushes rtc.AudioSource synchronously even when JS queuedDuration reads 0', () => {
    const clearQueue = vi.fn();
    const audioSource = { queuedDuration: 0, clearQueue };
    expect(flushDirectWebRtcSource(audioSource, {})).toBe(false);
    expect(clearQueue).not.toHaveBeenCalled();

    const env = { DIRECT_RUST_WEBRTC_OUTPUT: 'on' };
    const output = { audioSource } as unknown as voice.AudioOutput;
    expect(drainOutputQueueBeforeClear(output, env, true)).toBe('source_clear_queue');
    expect(clearQueue).toHaveBeenCalledTimes(1);
  });

  it('flushes downstream rtc.AudioSource alongside ResumeBufferOutput on dropCut', () => {
    const pauseNow = vi.fn();
    const dropCutReply = vi.fn();
    const clearQueue = vi.fn();
    const output = {
      pauseNow,
      dropCutReply,
      nextInChain: {
        audioSource: { queuedDuration: 0, clearQueue },
      },
    } as unknown as voice.AudioOutput;

    const env = { DUPLEX_FAST_YIELD: 'on', DIRECT_RUST_WEBRTC_OUTPUT: 'on' };
    expect(drainOutputQueueBeforeClear(output, env, true)).toBe('resume_buffer_pause');
    expect(pauseNow).toHaveBeenCalledTimes(1);
    expect(dropCutReply).toHaveBeenCalledTimes(1);
    expect(clearQueue).toHaveBeenCalledTimes(1);
  });
});
