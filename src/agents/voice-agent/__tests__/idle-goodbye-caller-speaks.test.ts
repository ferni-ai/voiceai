/**
 * Idle timeout (session-idle-timeout.ts, wired by session-state-handler.ts):
 * after IDLE_TIMEOUT's DISCONNECT_THRESHOLD_SECONDS of quiet, Ferni says a
 * short goodbye and the call ends DISCONNECT_DELAY_MS later. A caller who
 * answers the goodbye stays on the call. On a speakerphone the goodbye can come
 * back through the mic, so voice alone only pauses the hang-up: real words cancel
 * it, the goodbye heard back does not, and the MAX_IDLE_GOODBYES-th goodbye in a
 * row with no caller words between them ends the call whatever the mic picks up.
 * These tests drive the real handler with fake timers.
 */
import { voice } from '@livekit/agents';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { cueSay, generateReplyWithContext } = vi.hoisted(() => ({
  cueSay: vi.fn(),
  generateReplyWithContext: vi.fn(),
}));

vi.mock('../../../speech/direction/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../speech/direction/index.js')>()),
  cueSay,
}));
vi.mock('../../shared/safe-generate-reply.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../shared/safe-generate-reply.js')>()),
  generateReplyWithContext,
}));

import { IDLE_TIMEOUT } from '../../shared/constants.js';
import { setupSessionStateHandlers, type SessionStateContext } from '../session-state-handler.js';

const GOODBYE_AT_MS = IDLE_TIMEOUT.DISCONNECT_THRESHOLD_SECONDS * 1000;
/** The actor's goodbye line; it differs from the cue's fallback, so the echo check must use it. */
const GOODBYE_LINE = "Okay, I'll let you go for now. Talk soon, whenever you like.";
const ECHO = 'let you go for now talk soon';
const GARBLED_ECHO = 'lead you go fern out tall soup'; // too few shared words to read as echo
const REAL = "wait, I'm still here";
const WARNING_AT_MS = IDLE_TIMEOUT.WARNING_THRESHOLD_SECONDS * 1000;

function setup() {
  const handlers = new Map<string, Set<(e: unknown) => void>>();
  const session = {
    agentState: 'listening',
    userState: 'listening',
    on: (evt: string, h: (e: unknown) => void) => {
      if (!handlers.has(evt)) handlers.set(evt, new Set());
      handlers.get(evt)?.add(h);
    },
    off: (evt: string, h: (e: unknown) => void) => handlers.get(evt)?.delete(h),
    interrupt: () => undefined,
  };
  const emit = (evt: string, e: unknown) => {
    for (const h of [...(handlers.get(evt) ?? [])]) {
      try {
        h(e);
      } catch {
        // Unrelated work further down the handler may need a live session; not under test.
      }
    }
  };
  const onIdleTimeout = vi.fn();
  const result = setupSessionStateHandlers({
    session,
    sessionPersona: { id: 'ferni', name: 'Ferni' },
    conversationManager: {
      isAgentSpeaking: () => false,
      handleAgentStartedSpeaking: () => undefined,
      handleUserFinishedSpeaking: () => undefined,
    },
    userData: {},
    sessionId: `idle-goodbye-${Math.random().toString(36).slice(2)}`,
    onIdleTimeout,
  } as unknown as SessionStateContext);
  const userAway = () =>
    emit(voice.AgentSessionEventTypes.UserStateChanged, {
      newState: 'away',
      oldState: 'listening',
    });
  const userSpeaks = () =>
    emit(voice.AgentSessionEventTypes.UserStateChanged, {
      newState: 'speaking',
      oldState: 'away',
    });
  const userSaid = (transcript: string) =>
    emit(voice.AgentSessionEventTypes.UserInputTranscribed, { transcript, isFinal: true });
  return { result, onIdleTimeout, userAway, userSpeaks, userSaid };
}

const goodbyesSaid = () =>
  cueSay.mock.calls.filter(([, cue]) => (cue as { moment?: string }).moment === 'idle_goodbye')
    .length;

describe('idle timeout: a caller who speaks after the goodbye stays on the call', () => {
  const prevTurnKeeper = process.env.TURN_KEEPER;
  let call: ReturnType<typeof setup> | undefined;

  beforeAll(() => {
    process.env.TURN_KEEPER = 'off';
  });
  afterAll(() => {
    if (prevTurnKeeper === undefined) delete process.env.TURN_KEEPER;
    else process.env.TURN_KEEPER = prevTurnKeeper;
  });
  beforeEach(() => {
    vi.useFakeTimers();
    cueSay.mockReset();
    cueSay.mockImplementation(
      (_id: string, cue: { moment?: string }, opts?: { onText?: (text: string) => void }) => {
        if (cue.moment === 'idle_goodbye') opts?.onText?.(GOODBYE_LINE);
      }
    );
    generateReplyWithContext.mockReset();
  });
  afterEach(() => {
    call?.result.clearTimers();
    call = undefined;
    vi.useRealTimers();
  });

  it('baseline: a caller who stays quiet hears the goodbye, then the call ends', async () => {
    call = setup();
    call.userAway();
    await vi.advanceTimersByTimeAsync(GOODBYE_AT_MS);
    expect(goodbyesSaid()).toBe(1);
    expect(call.onIdleTimeout).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT.DISCONNECT_DELAY_MS + 1);
    expect(call.onIdleTimeout).toHaveBeenCalledTimes(1);
  });

  it('control: speaking before the goodbye cancels it and the call stays up', async () => {
    call = setup();
    call.userAway();
    await vi.advanceTimersByTimeAsync(WARNING_AT_MS + 1_000);
    call.userSpeaks();
    await vi.advanceTimersByTimeAsync(GOODBYE_AT_MS + IDLE_TIMEOUT.DISCONNECT_DELAY_MS);
    expect(goodbyesSaid()).toBe(0);
    expect(call.onIdleTimeout).not.toHaveBeenCalled();
  });

  it('answering the goodbye ("wait, I\'m still here") keeps the call up', async () => {
    call = setup();
    call.userAway();
    await vi.advanceTimersByTimeAsync(GOODBYE_AT_MS);
    expect(goodbyesSaid()).toBe(1);
    call.userSpeaks();
    await vi.advanceTimersByTimeAsync(1_000);
    call.userSaid(REAL);
    await vi.advanceTimersByTimeAsync(
      IDLE_TIMEOUT.ECHO_CONFIRM_MS + IDLE_TIMEOUT.DISCONNECT_DELAY_MS
    );
    expect(call.onIdleTimeout).not.toHaveBeenCalled();
  });

  it('the call ending (clearTimers) during the goodbye delay disconnects nothing more', async () => {
    call = setup();
    call.userAway();
    await vi.advanceTimersByTimeAsync(GOODBYE_AT_MS);
    expect(goodbyesSaid()).toBe(1);
    call.result.clearTimers();
    await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT.DISCONNECT_DELAY_MS + 1_000);
    expect(call.onIdleTimeout).not.toHaveBeenCalled();
  });

  it('the goodbye heard back (voice, then its own words) still ends the call', async () => {
    call = setup();
    call.userAway();
    await vi.advanceTimersByTimeAsync(GOODBYE_AT_MS);
    call.userSpeaks();
    await vi.advanceTimersByTimeAsync(1_000);
    call.userSaid(ECHO);
    await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT.ECHO_CONFIRM_MS);
    expect(call.onIdleTimeout).toHaveBeenCalledTimes(1);
  });

  it('voice after the goodbye with no words ends the call when the wait is over', async () => {
    call = setup();
    call.userAway();
    await vi.advanceTimersByTimeAsync(GOODBYE_AT_MS);
    call.userSpeaks();
    await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT.ECHO_CONFIRM_MS - 100);
    expect(call.onIdleTimeout).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(call.onIdleTimeout).toHaveBeenCalledTimes(1);
  });

  /** Quiet until the next goodbye, then the caller answers it. */
  async function answerNextGoodbye(c: ReturnType<typeof setup>) {
    c.userAway();
    await vi.advanceTimersByTimeAsync(GOODBYE_AT_MS);
    c.userSpeaks();
    await vi.advanceTimersByTimeAsync(500);
    c.userSaid(REAL);
  }

  it('a caller who answers two goodbyes in a row is still on the call', async () => {
    call = setup();
    await answerNextGoodbye(call);
    await answerNextGoodbye(call);
    await vi.advanceTimersByTimeAsync(
      IDLE_TIMEOUT.ECHO_CONFIRM_MS + IDLE_TIMEOUT.DISCONNECT_DELAY_MS
    );
    expect(goodbyesSaid()).toBe(2);
    expect(call.onIdleTimeout).not.toHaveBeenCalled();
  });

  it('caller words 5 s after a stopped goodbye start the count again, so the 3rd goodbye can be answered', async () => {
    call = setup();
    await answerNextGoodbye(call);
    await answerNextGoodbye(call);
    await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT.ECHO_CONFIRM_MS + 1_000);
    call.userSaid('so anyway, about dinner on friday');
    await answerNextGoodbye(call);
    await vi.advanceTimersByTimeAsync(
      IDLE_TIMEOUT.ECHO_CONFIRM_MS + IDLE_TIMEOUT.DISCONNECT_DELAY_MS
    );
    expect(goodbyesSaid()).toBe(3);
    expect(call.onIdleTimeout).not.toHaveBeenCalled();
  });

  /** 30 simulated minutes where every goodbye comes back through the mic as voice + `heard`. */
  async function speakerphoneLoop(c: ReturnType<typeof setup>, heard: string) {
    c.userAway();
    let seen = 0;
    for (let t = 0; t < 30 * 60_000; t += 1_000) {
      await vi.advanceTimersByTimeAsync(1_000);
      if (goodbyesSaid() === seen) continue;
      seen = goodbyesSaid();
      await vi.advanceTimersByTimeAsync(500);
      c.userSpeaks();
      await vi.advanceTimersByTimeAsync(1_000);
      c.userSaid(heard);
      await vi.advanceTimersByTimeAsync(500);
      c.userAway();
      t += 2_000;
    }
  }

  it('speakerphone loop, clean echo: one goodbye, one hang-up in 30 minutes', async () => {
    call = setup();
    await speakerphoneLoop(call, ECHO);
    expect(goodbyesSaid()).toBe(1);
    expect(call.onIdleTimeout).toHaveBeenCalledTimes(1);
  });

  it('speakerphone loop, echo too garbled to recognise: three goodbyes, then one hang-up', async () => {
    call = setup();
    await speakerphoneLoop(call, GARBLED_ECHO);
    expect(goodbyesSaid()).toBe(IDLE_TIMEOUT.MAX_IDLE_GOODBYES);
    expect(call.onIdleTimeout).toHaveBeenCalledTimes(1);
  });
});
