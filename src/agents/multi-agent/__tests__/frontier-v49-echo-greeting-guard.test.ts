/**
 * Frontier v49: speakerphone echo greeting deadlock guard.
 *
 * When speakerphone echo triggers BARGE_IN_FASTPATH during a non-interruptible
 * reply (e.g. call greeting with `allowInterruptions: false`), soft-pause
 * returns false and the fast path falls back to `interrupt()`. Draining the
 * hardware queue (`ResumeBufferOutput.pauseNow()` + `dropCutReply()`) BEFORE
 * `session.interrupt()` destroys the greeting's playout buffer even though
 * `session.interrupt()` throws, deadlocking the call at 0 turns forever.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { voice } from '@livekit/agents';
import { interruptFastPathReply } from '../barge-in-soft-pause.js';
import { installLiveCallBehaviors } from '../live-call-behaviors.js';
import { SUSTAINED_SPEECH_MS } from '../barge-in-fastpath.js';

function fakeResumeBuffer() {
  return {
    canPause: true,
    pause: vi.fn(),
    resume: vi.fn(),
    pauseNow: vi.fn(),
    dropCutReply: vi.fn(),
    clearBuffer: vi.fn(),
    audioSource: { queuedDuration: 240, clearQueue: vi.fn() },
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('frontier v49: interruptFastPathReply greeting echo deadlock guard', () => {
  it('never drains or drops ResumeBufferOutput when non-interruptible greeting rejects interrupt()', () => {
    const rb = fakeResumeBuffer();
    const session = {
      output: { audio: rb as unknown as voice.AudioOutput },
      _activity: { currentSpeech: { allowInterruptions: false, interrupted: false } },
      interrupt: vi.fn(() => {
        throw new Error('cannot interrupt non-interruptible speech');
      }),
    };

    const ok = interruptFastPathReply(session as never, 'sess-echo-greeting', {
      DUPLEX_FAST_YIELD: 'on',
    });

    expect(ok).toBe(false);
    expect(session.interrupt).toHaveBeenCalledTimes(1);
    expect(rb.pauseNow).not.toHaveBeenCalled();
    expect(rb.dropCutReply).not.toHaveBeenCalled();
    expect(rb.audioSource.clearQueue).not.toHaveBeenCalled();
  });

  it('never drains ResumeBufferOutput if session.interrupt() throws on an interruptible reply', () => {
    const rb = fakeResumeBuffer();
    const session = {
      output: { audio: rb as unknown as voice.AudioOutput },
      _activity: { currentSpeech: { allowInterruptions: true, interrupted: false } },
      interrupt: vi.fn(() => {
        throw new Error('speech already closed');
      }),
    };

    const ok = interruptFastPathReply(session as never, 'sess-throw', {
      DUPLEX_FAST_YIELD: 'on',
    });

    expect(ok).toBe(false);
    expect(rb.pauseNow).not.toHaveBeenCalled();
    expect(rb.dropCutReply).not.toHaveBeenCalled();
  });

  it('drains ResumeBufferOutput synchronously right after session.interrupt() succeeds on an interruptible reply', () => {
    const rb = fakeResumeBuffer();
    const order: string[] = [];
    rb.pauseNow.mockImplementation(() => order.push('pauseNow'));
    rb.dropCutReply.mockImplementation(() => order.push('dropCutReply'));
    const speech = { allowInterruptions: true, interrupted: false };
    const session = {
      output: { audio: rb as unknown as voice.AudioOutput },
      _activity: { currentSpeech: speech },
      interrupt: vi.fn(() => {
        order.push('interrupt');
        // Real LiveKit SpeechHandle flips interrupted=true synchronously inside interrupt()
        speech.interrupted = true;
      }),
    };

    const ok = interruptFastPathReply(session as never, 'sess-ok', {
      DUPLEX_FAST_YIELD: 'on',
    });

    expect(ok).toBe(true);
    expect(order).toEqual(['interrupt', 'pauseNow', 'dropCutReply']);
  });

  it('never drains a non-interruptible greeting even when mock interrupt() does not throw', () => {
    const rb = fakeResumeBuffer();
    const session = {
      output: { audio: rb as unknown as voice.AudioOutput },
      _activity: { currentSpeech: { allowInterruptions: false, interrupted: false } },
      interrupt: vi.fn(),
    };

    const ok = interruptFastPathReply(session as never, 'sess-non-int-mock', {
      DUPLEX_FAST_YIELD: 'on',
    });

    expect(ok).toBe(true);
    expect(session.interrupt).toHaveBeenCalledTimes(1);
    expect(rb.pauseNow).not.toHaveBeenCalled();
    expect(rb.dropCutReply).not.toHaveBeenCalled();
  });

  it('live wiring: sustained speakerphone echo during greeting leaves audio output unpaused with DUPLEX_FAST_YIELD=on', () => {
    vi.useFakeTimers();
    vi.stubEnv('INTERRUPT_TRACE', 'off');
    vi.stubEnv('TURN_KEEPER', 'off');
    vi.stubEnv('BARGE_IN_SOFT_PAUSE', 'on');
    vi.stubEnv('DUPLEX_FAST_YIELD', 'on');

    const handlers = new Map<string, Array<(ev: unknown) => void>>();
    const calls: string[] = [];
    const clearQueue = vi.fn();
    class FakeRoomOutput extends voice.AudioOutput {
      readonly audioSource = { queuedDuration: 300, clearQueue };
      constructor() {
        super(24000, undefined, { pause: true });
      }
      override async captureFrame(): Promise<void> {}
      override flush(): void {}
      override clearBuffer(): void {
        calls.push('clearBuffer');
      }
      override pause(): void {
        calls.push('pause');
      }
      override resume(): void {
        calls.push('resume');
      }
    }
    const room = new FakeRoomOutput();
    const session = {
      on: (event: string, h: (ev: unknown) => void) =>
        handlers.set(event, [...(handlers.get(event) ?? []), h]),
      interrupt: vi.fn(() => {
        throw new Error('cannot interrupt non-interruptible greeting');
      }),
      output: { audio: room as voice.AudioOutput },
      _activity: { currentSpeech: { allowInterruptions: false, interrupted: false } },
    };

    installLiveCallBehaviors({
      session: session as never,
      sessionWithEvents: session,
      sessionEventHandlers: [],
      cleanupFunctions: [],
      sessionId: 'sess-live-echo',
      userId: undefined,
    });

    const emit = (event: string, ev: unknown) => handlers.get(event)?.forEach((h) => h(ev));
    emit('agent_state_changed', { newState: 'speaking' });
    emit('user_state_changed', { newState: 'speaking' });
    vi.advanceTimersByTime(SUSTAINED_SPEECH_MS + 50);

    expect(session.interrupt).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([]);
    expect(clearQueue).not.toHaveBeenCalled();
  });
});
