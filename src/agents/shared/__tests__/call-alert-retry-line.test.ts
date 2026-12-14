/**
 * CALL_ALERT_RETRY_SAYS_IT (#4785): dev nightly, 2026-12-05. The timer fired as the caller
 * started talking, the alert's reply was cut, and the retry's reply went back to the
 * previous topic without a word about the timer. It still counted as heard. With the flag
 * on, a cut timer alert's retry says one fixed line instead.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { voice } from '@livekit/agents';
import { createCallAlertSpeaker, HEARD_AFTER_MS } from '../call-alerts.js';

const LINE = 'Your tea timer just went off.';
const PLAIN = 'Your timer just went off.';

function fakeHandle() {
  const done: Array<() => void> = [];
  const h = {
    interrupted: false,
    addDoneCallback: (fn: () => void) => done.push(fn),
    finish(interrupted: boolean) {
      h.interrupted = interrupted;
      done.splice(0).forEach((fn) => fn());
    },
  };
  return h;
}

function fakeSession(preferredLanguage?: string) {
  const listeners = new Map<string, Set<(ev: unknown) => void>>();
  const handles: Array<ReturnType<typeof fakeHandle>> = [];
  const newHandle = () => {
    const h = fakeHandle();
    handles.push(h);
    return h;
  };
  const s = {
    agentState: 'listening',
    userState: 'listening',
    userData: { preferredLanguage },
    _activity: { currentSpeech: undefined as unknown, endpointingOpts: { maxDelay: 0 } },
    handles,
    generateReply: vi.fn((_: { instructions: string }) => newHandle()),
    say: vi.fn((_: string) => newHandle()),
    on: (e: string, fn: (ev: unknown) => void) =>
      listeners.set(e, (listeners.get(e) ?? new Set()).add(fn)),
    off: (e: string, fn: (ev: unknown) => void) => listeners.get(e)?.delete(fn),
    emit: (e: string, ev: unknown) => [...(listeners.get(e) ?? [])].forEach((fn) => fn(ev)),
    setAgent(state: string) {
      s.agentState = state;
      s.emit(voice.AgentSessionEventTypes.AgentStateChanged, { newState: state });
    },
    setUser(state: string) {
      s.userState = state;
      s.emit(voice.AgentSessionEventTypes.UserStateChanged, { newState: state });
    },
    play() {
      s._activity.currentSpeech = handles[handles.length - 1];
      s.setAgent('speaking');
    },
    /** Ferni's answer to the caller starts playing. */
    answer() {
      s._activity.currentSpeech = {};
      s.setAgent('speaking');
    },
  };
  return s;
}

type Session = ReturnType<typeof fakeSession>;

const timer = {
  type: 'timer_complete' as const,
  userId: 'u',
  message: "Timer's up for the tea!",
  priority: 'high' as const,
  context: { label: 'tea' },
};

const tick = async (ms = 0) => {
  await vi.advanceTimersByTimeAsync(ms);
};

/** The first reply is cut by the caller, Ferni answers them, then the retry plays. */
async function cutThenRetry(
  s: Session,
  cb: Parameters<ReturnType<typeof createCallAlertSpeaker>>[0]
) {
  const logs: string[] = [];
  const done = createCallAlertSpeaker(s as never, { log: (msg) => logs.push(msg) })(cb);
  await tick();
  s.play();
  await tick(40);
  s.setUser('speaking');
  s.handles[s.handles.length - 1].finish(true);
  s.setUser('listening');
  await tick();
  s.setAgent('thinking');
  await tick(1400);
  s.answer();
  await tick(2000);
  s.setAgent('listening');
  await tick();
  s.play();
  await tick(HEARD_AFTER_MS);
  await done;
  return logs;
}

describe('a timer alert cut before it was heard', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('is retried with the fixed line, not a second reply from Ferni', async () => {
    vi.stubEnv('CALL_ALERT_RETRY_SAYS_IT', 'on');
    const s = fakeSession();
    const logs = await cutThenRetry(s, timer);
    expect(s.generateReply).toHaveBeenCalledTimes(1); // the first try only
    expect(s.say).toHaveBeenCalledTimes(1);
    expect(s.say).toHaveBeenCalledWith(LINE);
    expect(logs).toEqual(['CALL_ALERT_RETRY', 'CALL_ALERT_SPOKEN']);
  });

  it('on an English-variant call too', async () => {
    vi.stubEnv('CALL_ALERT_RETRY_SAYS_IT', 'on');
    const s = fakeSession('en-GB');
    await cutThenRetry(s, timer);
    expect(s.say).toHaveBeenCalledWith(LINE);
  });

  it("with no userData yet (LiveKit's getter throws), the call is taken as English", async () => {
    vi.stubEnv('CALL_ALERT_RETRY_SAYS_IT', 'on');
    const s = fakeSession();
    Object.defineProperty(s, 'userData', {
      get: () => {
        throw new Error('Voice agent userData is not set');
      },
    });
    await cutThenRetry(s, timer);
    expect(s.say).toHaveBeenCalledWith(LINE);
  });

  it('on a call in another language, Ferni is asked again, so it is said in that language', async () => {
    vi.stubEnv('CALL_ALERT_RETRY_SAYS_IT', 'on');
    const s = fakeSession('es');
    await cutThenRetry(s, timer);
    expect(s.say).not.toHaveBeenCalled();
    expect(s.generateReply).toHaveBeenCalledTimes(2);
  });

  it('other alerts are still asked of Ferni on the retry', async () => {
    vi.stubEnv('CALL_ALERT_RETRY_SAYS_IT', 'on');
    const s = fakeSession();
    await cutThenRetry(s, {
      ...timer,
      type: 'countdown_milestone' as never,
      message: 'Ten minutes left',
    });
    expect(s.say).not.toHaveBeenCalled();
    expect(s.generateReply).toHaveBeenCalledTimes(2);
  });

  it('with the flag off, the retry asks Ferni again, as before', async () => {
    const s = fakeSession();
    const logs = await cutThenRetry(s, timer);
    expect(s.say).not.toHaveBeenCalled();
    expect(s.generateReply).toHaveBeenCalledTimes(2);
    expect(logs).toEqual(['CALL_ALERT_RETRY', 'CALL_ALERT_SPOKEN']);
  });

  describe("the retry names the timer's label", () => {
    const retried = async (label: unknown) => {
      vi.stubEnv('CALL_ALERT_RETRY_SAYS_IT', 'on');
      const s = fakeSession();
      await cutThenRetry(s, { ...timer, context: { label } });
      return s.say.mock.calls.map((c) => c[0]);
    };

    it('a labelled timer is named', async () => {
      expect(await retried('pasta')).toEqual(['Your pasta timer just went off.']);
    });

    it('a label ending in "timer" is named once', async () => {
      expect(await retried('Pasta timer')).toEqual(['Your Pasta timer just went off.']);
    });

    it.each([[undefined], [''], ['   '], ['Timer'], ['timer'], [42]])(
      'no usable label (%j): the plain line',
      async (label) => {
        expect(await retried(label)).toEqual([PLAIN]);
      }
    );

    it('a long label is cut at a word, within 40 characters', async () => {
      const [line] = await retried(
        'the sourdough loaf that goes in the oven after the second rise'
      );
      expect(line).toBe('Your the sourdough loaf that goes in the oven timer just went off.');
      const label = line.slice('Your '.length, -' timer just went off.'.length);
      expect(label.length).toBeLessThanOrEqual(40);
    });

    it('a cut that falls mid-word keeps only whole words', async () => {
      // the 40th character is the "c" of "comes"
      expect(await retried('move the car before the street sweeper comes by')).toEqual([
        'Your move the car before the street sweeper timer just went off.',
      ]);
    });

    it('a short word left dangling by the cut is dropped', async () => {
      expect(await retried('check the roast that is resting in the oven and baste it')).toEqual([
        'Your check the roast that is resting timer just went off.',
      ]);
    });

    it('a "timer" left last by the cut is said once', async () => {
      // the cut keeps "ask the vet about the cat medicine timer"
      expect(await retried('ask the vet about the cat medicine timer refill please')).toEqual([
        'Your ask the vet about the cat medicine timer just went off.',
      ]);
    });

    const pad = (n: number, rest: string): string => `${'z'.repeat(n)} ${rest}`;
    it.each([
      [pad(24, 'egg timer for the end of it all'), pad(24, 'egg')],
      [pad(22, 'oven timer with a lid on top please'), pad(22, 'oven')],
    ])('a "timer" bared by dropping dangling words is said once (%s)', async (label, said) => {
      expect(await retried(label)).toEqual([`Your ${said} timer just went off.`]);
    });

    it('repeated trailing "timer"s are said once, or not at all on their own', async () => {
      expect(await retried('pasta timer timer')).toEqual(['Your pasta timer just went off.']);
      expect(await retried('Timer TIMER')).toEqual([PLAIN]);
    });

    it('markup, brackets and line breaks are taken out', async () => {
      expect(await retried('<b>eggs</b> [soft]\n{boiled} *now*')).toEqual([
        'Your eggs soft boiled now timer just went off.',
      ]);
    });

    it('with two timers, each retry names its own', async () => {
      vi.stubEnv('CALL_ALERT_RETRY_SAYS_IT', 'on');
      const s = fakeSession();
      await cutThenRetry(s, { ...timer, context: { label: 'pasta' } });
      // The first retry plays out before the second timer fires.
      s.handles[s.handles.length - 1].finish(false);
      s._activity.currentSpeech = undefined;
      s.setAgent('listening');
      await tick();
      await cutThenRetry(s, { ...timer, context: { label: 'laundry' } });
      expect(s.say.mock.calls.map((c) => c[0])).toEqual([
        'Your pasta timer just went off.',
        'Your laundry timer just went off.',
      ]);
    });
  });

  describe("when the line can't be said, the retry asks Ferni, as with the flag off", () => {
    // Realtime pipelines with no TTS throw from say, as does a session not running or AMD running.
    it.each([
      [
        'say throws',
        () => {
          throw new Error('trying to generate speech from text without a TTS model');
        },
      ],
      ['say gives no speech handle', () => undefined],
    ])('%s: Ferni is asked once, and the alert is heard', async (_, sayImpl) => {
      vi.stubEnv('CALL_ALERT_RETRY_SAYS_IT', 'on');
      const s = fakeSession();
      s.say.mockImplementation(sayImpl as never);
      const logs = await cutThenRetry(s, timer);
      expect(s.say).toHaveBeenCalledTimes(1);
      expect(s.generateReply).toHaveBeenCalledTimes(2); // the first try, then the retry
      expect(s.generateReply.mock.calls[1][0].instructions).toContain('tea');
      expect(logs).toEqual([
        'CALL_ALERT_RETRY',
        'CALL_ALERT_RETRY_LINE_FAILED',
        'CALL_ALERT_SPOKEN',
      ]);
    });

    it('when say speaks, Ferni is not asked as well: one alert, not two', async () => {
      vi.stubEnv('CALL_ALERT_RETRY_SAYS_IT', 'on');
      const s = fakeSession();
      const logs = await cutThenRetry(s, timer);
      expect(s.say).toHaveBeenCalledTimes(1);
      expect(s.generateReply).toHaveBeenCalledTimes(1);
      expect(s.handles).toHaveLength(2); // the cut first try and the line
      expect(logs).not.toContain('CALL_ALERT_RETRY_LINE_FAILED');
    });
  });

  it('the first try is always Ferni in his own words', async () => {
    vi.stubEnv('CALL_ALERT_RETRY_SAYS_IT', 'on');
    const s = fakeSession();
    const done = createCallAlertSpeaker(s as never, { log: () => undefined })(timer);
    await tick();
    s.play();
    await tick(HEARD_AFTER_MS);
    await done;
    expect(s.say).not.toHaveBeenCalled();
    expect(s.generateReply).toHaveBeenCalledTimes(1);
  });
});
