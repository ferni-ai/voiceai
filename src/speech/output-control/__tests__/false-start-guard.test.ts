import { EventEmitter } from 'node:events';
import { ReadableStream } from 'node:stream/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AudioFrame } from '@livekit/rtc-node';
import {
  attachFalseStartGuard,
  isIncompleteShortOpening,
  waitForFalseStartGuard,
} from '../false-start-guard.js';
import { PAUSE_HOLD_DEFAULTS } from '../pause-hold.js';
import { installPauseHold } from '../../../agents/multi-agent/pause-hold-wiring.js';
import { createFirstAudioObserver } from '../../tts-gateway/first-audio-observer.js';
import { createContinuationTTS } from '../../tts-gateway/continuation-tts.js';
import type { ReplyStream } from '../../tts-gateway/providers/cartesia-reply-stream.js';

describe('isIncompleteShortOpening', () => {
  it('flags <=2-word non-terminal reaction/discourse openings like Turn-4 "Ugh, puppy"', () => {
    for (const fragment of [
      'Ugh, puppy',
      'Ugh, puppy, ',
      'Ugh, puppy ',
      'Oh, man, ',
      'Wait, biscuit ',
      '<emotion value="sympathetic"/>Ugh, puppy, ',
      'Yeah, ',
      'Oof, rough ',
    ]) {
      expect(isIncompleteShortOpening(fragment), fragment).toBe(true);
    }
  });

  it('never blocks complete short sentences or full multi-word clauses', () => {
    for (const complete of [
      'Friday? ',
      'Got it. ',
      'Classic Biscuit. ',
      'Yeah. ',
      'At least Biscuit has good taste.',
      "Oh man, that's a rough one, ",
      'Take a breath, ',
      'We could start the morning early,',
      '',
    ]) {
      expect(isIncompleteShortOpening(complete), complete).toBe(false);
    }
  });
});

describe('attachFalseStartGuard', () => {
  let detach: (() => void) | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(200_000);
  });

  afterEach(() => {
    detach?.();
    detach = null;
    vi.useRealTimers();
  });

  it('adds zero delay when the caller is quiet', async () => {
    const s = new EventEmitter();
    detach = attachFalseStartGuard(s, 'fsg-quiet');
    const start = Date.now();
    await waitForFalseStartGuard('fsg-quiet');
    expect(Date.now() - start).toBe(0);
  });

  it('holds first audio while caller is speaking Turn-4 continuation so superseded reply does not leak', async () => {
    const s = new EventEmitter();
    detach = attachFalseStartGuard(s, 'fsg-turn4');
    // Caller resumed speaking ("So, that was fun.") just before the reply's first PCM frame.
    s.emit('user_state_changed', { newState: 'speaking' });

    const observe = createFirstAudioObserver({ sessionId: 'fsg-turn4', startTime: Date.now() });
    let released = false;
    const holdPromise = observe.hold().then(() => {
      released = true;
    });

    await vi.advanceTimersByTimeAsync(400);
    expect(released).toBe(false);

    // Caller finishes speaking -> brief settle window (150ms), then releases.
    s.emit('user_state_changed', { newState: 'listening' });
    await vi.advanceTimersByTimeAsync(200);
    await holdPromise;
    expect(released).toBe(true);
  });

  it('never hangs past the bounded 1200ms cap even if caller keeps speaking', async () => {
    const s = new EventEmitter();
    detach = attachFalseStartGuard(s, 'fsg-cap');
    s.emit('user_state_changed', { newState: 'speaking' });

    const start = Date.now();
    let released = false;
    const p = waitForFalseStartGuard('fsg-cap').then(() => {
      released = true;
    });
    while (!released && Date.now() - start < 1400) {
      await vi.advanceTimersByTimeAsync(25);
    }
    await p;
    expect(released).toBe(true);
    expect(Date.now() - start).toBeGreaterThanOrEqual(1200);
    expect(Date.now() - start).toBeLessThanOrEqual(1250);
  });

  it('caps wordless phone-line speech so background noise cannot wedge first audio', async () => {
    const s = new EventEmitter();
    detach = attachFalseStartGuard(s, 'fsg-phone', { phone: true, maxHoldMs: 5000 });
    s.emit('user_state_changed', { newState: 'speaking' });
    const start = Date.now();
    let released = false;
    const p = waitForFalseStartGuard('fsg-phone').then(() => {
      released = true;
    });
    while (!released && Date.now() - start < 2000) {
      await vi.advanceTimersByTimeAsync(25);
    }
    await p;
    expect(released).toBe(true);
    expect(Date.now() - start).toBeLessThanOrEqual(1400);
  });

  it('cleans up listeners and gate on detach', async () => {
    const s = new EventEmitter();
    const cleanup = attachFalseStartGuard(s, 'fsg-detach');
    expect(s.listenerCount('user_state_changed')).toBe(1);
    cleanup();
    expect(s.listenerCount('user_state_changed')).toBe(0);
    s.emit('user_state_changed', { newState: 'speaking' });
    const start = Date.now();
    await waitForFalseStartGuard('fsg-detach');
    expect(Date.now() - start).toBe(0);
  });

  it('wakes up and resolves immediately when detached mid-hold', async () => {
    const s = new EventEmitter();
    const cleanup = attachFalseStartGuard(s, 'fsg-detach-mid-hold');
    s.emit('user_state_changed', { newState: 'speaking' });
    const start = Date.now();
    let resolved = false;
    const pending = waitForFalseStartGuard('fsg-detach-mid-hold').then(() => {
      resolved = true;
    });
    await vi.advanceTimersByTimeAsync(25);
    expect(resolved).toBe(false);
    // Detaching wakes the active sleeper immediately without waiting for the 1200ms cap.
    cleanup();
    await pending;
    expect(resolved).toBe(true);
    expect(Date.now() - start).toBe(25);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('installPauseHold never double-holds past PAUSE_HOLD_DEFAULTS.maxMs when PAUSE_HOLD=on', async () => {
    const saved = process.env.PAUSE_HOLD;
    process.env.PAUSE_HOLD = 'on';
    const cleanups: Array<() => void> = [];
    try {
      const s = new EventEmitter();
      await installPauseHold({
        session: s,
        sessionId: 'no-double-hold',
        cleanupFunctions: cleanups,
      });
      s.emit('user_state_changed', { newState: 'speaking' });
      const start = Date.now();
      let done = false;
      const observe = createFirstAudioObserver({ sessionId: 'no-double-hold', startTime: start });
      const p = observe.hold().then(() => {
        done = true;
      });
      while (!done && Date.now() - start < PAUSE_HOLD_DEFAULTS.maxMs + 500) {
        // eslint-disable-next-line no-await-in-loop -- advancing fake clock until hold releases
        await vi.advanceTimersByTimeAsync(25);
      }
      await p;
      expect(done).toBe(true);
      expect(Date.now() - start).toBeLessThanOrEqual(PAUSE_HOLD_DEFAULTS.maxMs + 25);
    } finally {
      for (const fn of cleanups) fn();
      if (saved === undefined) delete process.env.PAUSE_HOLD;
      else process.env.PAUSE_HOLD = saved;
    }
  });
});

describe('continuation-tts short opening false-start guard', () => {
  it('gives "Ugh, puppy " a bounded grace wait so the full reply joins before pushing to TTS', async () => {
    const pushes: string[] = [];
    const reply: ReplyStream = {
      push: (t) => pushes.push(t),
      end: () => undefined,
      cancel: () => undefined,
      async *[Symbol.asyncIterator]() {
        yield new ArrayBuffer(4);
      },
    };
    const stream = createContinuationTTS({
      textStream: new ReadableStream<string>({
        async start(c) {
          c.enqueue('Ugh, puppy ');
          await new Promise<void>((r) => {
            setTimeout(r, 45);
          });
          c.enqueue('teeth are relentless. At least Biscuit has good taste.');
          c.close();
        },
      }),
      reply,
      sanitize: (chunk) => ({ text: chunk.trim(), prosody: {} }),
      openingTags: () => '',
      toFrames: (pcm) => [{ bytes: pcm.byteLength } as unknown as AudioFrame],
      onFirstAudio: () => undefined,
      onError: () => undefined,
      firstChunkWaitMs: 30,
    });
    for await (const _f of stream) {
      // drain
    }
    expect(pushes[0]).toBe('Ugh, puppy teeth are relentless. ');
    expect(pushes[0]).not.toBe('Ugh, puppy ');
  });
});
