/**
 * BACKCHANNEL_CRISIS_GUARD (#4585): a backchannel word said while Ferni's reply is paused is
 * dropped as BACKCHANNEL_NOT_A_TURN (patches/@livekit__agents@1.9.3.patch). On a call with crisis
 * risk on record that word may be the answer to a safety question, so with the flag on it is a
 * turn and is answered. With the flag on, the resume after a dropped backchannel also gives up at
 * its ~3 s cap instead of resuming over a caller still speaking. Flag off: exactly as main.
 *
 * The SDK rows run the patched onEndOfTurn against the real probe from crisis-resume-bypass.ts
 * and the real crisis-call-risk state, so "crisis call" means what the rest of the call sees.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  noteCrisisRisk,
  resetCrisisCallRisk,
  trackCrisisRead,
} from '../../../services/safety/crisis-call-risk.js';
import { installBackchannelHook } from '../barge-in-fastpath.js';
import { installCrisisCallProbe } from '../crisis-resume-bypass.js';
import { installLiveCallBehaviors } from '../live-call-behaviors.js';

const agentsDist = dirname(createRequire(import.meta.url).resolve('@livekit/agents'));
type OnEndOfTurn = (this: unknown, info: { newTranscript: string }) => Promise<boolean>;

async function onEndOfTurn(): Promise<OnEndOfTurn> {
  const mod = (await import(pathToFileURL(join(agentsDist, 'voice/agent_activity.js')).href)) as {
    AgentActivity: { prototype: { onEndOfTurn: OnEndOfTurn } };
  };
  return mod.AgentActivity.prototype.onEndOfTurn;
}

const CALL = 'call-4585';

/** A crisis read that has not settled: in flight for the rest of the test. */
function stillReading(): Promise<null> {
  return new Promise<null>(() => {
    // never settles
  });
}

/** An AgentActivity with Ferni's reply paused by the caller's voice, the probe installed. */
function pausedActivity(userState: string, sessionId: string | undefined = CALL) {
  const agentSession = {
    userState,
    amd: undefined,
    chatCtx: { items: [] },
    sessionOptions: { turnHandling: { interruption: { minWords: 0 } } },
  };
  installCrisisCallProbe(agentSession, sessionId);
  return {
    agentSession,
    schedulingPaused: false,
    newTurnsBlocked: false,
    stt: {},
    turnDetection: 'stt',
    _currentSpeech: undefined,
    pausedSpeech: { handle: { interrupted: false } },
    closeAbort: { signal: { aborted: false } },
    audioRecognition: { speaking: false, audioTranscript: '', runEOUDetection: vi.fn() },
    logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    cancelPreemptiveGeneration: vi.fn(),
    cancelSpeechPause: vi.fn(async () => undefined),
    cancelSpeechPauseTask: undefined as unknown,
    startFalseInterruptionTimer: vi.fn(),
    cancelFalseInterruptionTimer: vi.fn(),
    createSpeechTask: vi.fn(() => ({ done: false })),
    userTurnCompleted: vi.fn(),
  };
}
type Activity = ReturnType<typeof pausedActivity>;

function logged(a: Activity, line: string): boolean {
  return a.logger.info.mock.calls.some((c) => c[1] === line);
}

/** Dropped as main drops it: no turn, the reply resumes 350 ms on. */
function expectDropped(a: Activity): void {
  expect(logged(a, 'BACKCHANNEL_NOT_A_TURN')).toBe(true);
  expect(logged(a, 'BACKCHANNEL_CRISIS_TURN')).toBe(false);
  expect(a.cancelSpeechPause).not.toHaveBeenCalled();
  expect(a.createSpeechTask).not.toHaveBeenCalled();
  vi.advanceTimersByTime(350);
  expect(a.startFalseInterruptionTimer).toHaveBeenCalledWith(0);
}

/** A turn: the pause is ended the way any other final ends it, the turn is committed, nothing resumes it. */
function expectAnswered(a: Activity): void {
  expect(logged(a, 'BACKCHANNEL_CRISIS_TURN')).toBe(true);
  expect(logged(a, 'BACKCHANNEL_NOT_A_TURN')).toBe(false);
  expect(a.cancelSpeechPause).toHaveBeenCalledTimes(1);
  expect(a.cancelSpeechPauseTask).toBeInstanceOf(Promise);
  expect(a.createSpeechTask).toHaveBeenCalledTimes(1); // userTurnCompleted: the reply to it
  vi.advanceTimersByTime(5000);
  expect(a.startFalseInterruptionTimer).not.toHaveBeenCalled();
}

describe('BACKCHANNEL_CRISIS_GUARD: a backchannel during a paused reply (patched)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    installBackchannelHook();
    resetCrisisCallRisk();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    resetCrisisCallRisk();
    delete (globalThis as { __FERNI_IS_BACKCHANNEL?: unknown }).__FERNI_IS_BACKCHANNEL;
  });

  it.each(['Yeah.', 'yes', 'Okay.'])(
    'on: crisis script said earlier in the call, then "yeah" during the pause, is answered: %s',
    async (said) => {
      vi.stubEnv('BACKCHANNEL_CRISIS_GUARD', 'on');
      noteCrisisRisk(CALL); // the crisis script, a few turns back
      const run = await onEndOfTurn();
      const a = pausedActivity('listening');
      await run.call(a, { newTranscript: said });
      expectAnswered(a);
    }
  );

  it('on: a call with no crisis risk is unchanged, the backchannel is dropped', async () => {
    vi.stubEnv('BACKCHANNEL_CRISIS_GUARD', 'on');
    noteCrisisRisk('another-call'); // risk on some other call is not this one's
    const run = await onEndOfTurn();
    const a = pausedActivity('listening');
    await run.call(a, { newTranscript: 'Yeah.' });
    expectDropped(a);
  });

  it('off: a crisis call is exactly main, the backchannel is dropped', async () => {
    noteCrisisRisk(CALL);
    const run = await onEndOfTurn();
    const a = pausedActivity('listening');
    await run.call(a, { newTranscript: 'Yeah.' });
    expectDropped(a);
  });

  it("on: only this turn's own crisis read in flight is not a crisis call", async () => {
    vi.stubEnv('BACKCHANNEL_CRISIS_GUARD', 'on');
    void trackCrisisRead(CALL, 'Yeah.', stillReading());
    const run = await onEndOfTurn();
    const a = pausedActivity('listening');
    await run.call(a, { newTranscript: 'Yeah.' });
    expectDropped(a);
  });

  it("on: an earlier turn's read still in flight counts, the backchannel is answered", async () => {
    vi.stubEnv('BACKCHANNEL_CRISIS_GUARD', 'on');
    void trackCrisisRead(CALL, 'about the weekend, mostly', stillReading());
    const run = await onEndOfTurn();
    const a = pausedActivity('listening');
    await run.call(a, { newTranscript: 'Yeah.' });
    expectAnswered(a);
  });

  it('on: no probe on the session counts as risk (fail closed)', async () => {
    vi.stubEnv('BACKCHANNEL_CRISIS_GUARD', 'on');
    const run = await onEndOfTurn();
    const a = pausedActivity('listening');
    delete (a.agentSession as { __ferniCrisisCall?: unknown }).__ferniCrisisCall;
    await run.call(a, { newTranscript: 'Yeah.' });
    expectAnswered(a);
  });

  it('on: a probe that throws counts as risk (fail closed)', async () => {
    vi.stubEnv('BACKCHANNEL_CRISIS_GUARD', 'on');
    const run = await onEndOfTurn();
    const a = pausedActivity('listening');
    (a.agentSession as { __ferniCrisisCall?: unknown }).__ferniCrisisCall = () => {
      throw new Error('probe down');
    };
    await run.call(a, { newTranscript: 'Yeah.' });
    expectAnswered(a);
  });

  it('on: a caller still talking 3.5 s on is never talked over; the end of turn decides', async () => {
    vi.stubEnv('BACKCHANNEL_CRISIS_GUARD', 'on');
    const run = await onEndOfTurn();
    const a = pausedActivity('speaking');
    await run.call(a, { newTranscript: 'Yeah,' });
    vi.advanceTimersByTime(3500);
    expect(a.startFalseInterruptionTimer).not.toHaveBeenCalled();
    a.agentSession.userState = 'listening'; // they stop: the resume has already given up
    vi.advanceTimersByTime(1000);
    expect(a.startFalseInterruptionTimer).not.toHaveBeenCalled();
    expect(a.pausedSpeech).toBeDefined();
  });

  it('off: the cap still resumes over a caller still talking, as on main', async () => {
    const run = await onEndOfTurn();
    const a = pausedActivity('speaking');
    await run.call(a, { newTranscript: 'Yeah,' });
    vi.advanceTimersByTime(3500);
    expect(a.startFalseInterruptionTimer).toHaveBeenCalledWith(0);
  });
});

describe('crisisCallProbe', () => {
  /** The probe installed for one call, read back the way the patched SDK reads it. */
  const crisisCallProbe = (sessionId: string | undefined) => {
    const session: { __ferniCrisisCall?: (latest: string) => boolean } = {};
    installCrisisCallProbe(session, sessionId);
    return session.__ferniCrisisCall as (latest: string) => boolean;
  };
  beforeEach(() => resetCrisisCallRisk());
  afterEach(() => resetCrisisCallRisk());

  it('reads crisis risk noted on the call', () => {
    const probe = crisisCallProbe(CALL);
    expect(probe('Yeah.')).toBe(false);
    noteCrisisRisk(CALL);
    expect(probe('Yeah.')).toBe(true);
  });

  it('a call with no session id counts as risk', () => {
    expect(crisisCallProbe(undefined)('Yeah.')).toBe(true);
    expect(crisisCallProbe('')('Yeah.')).toBe(true);
  });

  it('every live call installs it, for that call', () => {
    for (const flag of ['INTERRUPT_TRACE', 'BARGE_IN_FASTPATH', 'TURN_KEEPER']) {
      vi.stubEnv(flag, 'off');
    }
    const session: Record<string, unknown> = { on: () => undefined, interrupt: () => undefined };
    installLiveCallBehaviors({
      session: session as never,
      sessionWithEvents: session as never,
      sessionEventHandlers: [],
      cleanupFunctions: [],
      sessionId: CALL,
      userId: 'u1',
    });
    const probe = session.__ferniCrisisCall as (latest: string) => boolean;
    expect(probe('Yeah.')).toBe(false);
    noteCrisisRisk(CALL);
    expect(probe('Yeah.')).toBe(true);
    vi.unstubAllEnvs();
  });

  it('installs on the session the patched SDK reads', () => {
    const session: { __ferniCrisisCall?: (latest: string) => boolean } = {};
    installCrisisCallProbe(session, CALL);
    noteCrisisRisk(CALL);
    expect(session.__ferniCrisisCall?.('Yeah.')).toBe(true);
  });
});
