/**
 * Idle timeout (session-state-handler.ts): after IDLE_TIMEOUT's
 * DISCONNECT_THRESHOLD_SECONDS of quiet, Ferni says a short goodbye and the
 * call ends DISCONNECT_DELAY_MS later. A caller who speaks after the goodbye
 * line starts is still on the call, so the call must not end under them.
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
  return { result, onIdleTimeout, userAway, userSpeaks };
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

  it('speaking after the goodbye line starts keeps the call up', async () => {
    call = setup();
    call.userAway();
    await vi.advanceTimersByTimeAsync(GOODBYE_AT_MS);
    expect(goodbyesSaid()).toBe(1);
    call.userSpeaks();
    await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT.DISCONNECT_DELAY_MS + 1_000);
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
});
