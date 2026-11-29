/**
 * BARGE_IN_PAUSE_HOLD, on LiveKit's real (patched) room output with the real resume buffer in
 * front (as with NEVER_SILENT=on), and a caller whose speech state the test drives.
 *
 * Dev 2026-11-28, talk-over row: the barge-in model called 2 of 3 caller "mm-hm"s an
 * interruption after 0.02 s of overlap. LiveKit paused Ferni's reply, BARGE_IN_FAST_STOP cleared
 * the queued audio, and the verdict that it was a backchannel came ~1.7 s later: Ferni stopped
 * mid-sentence. With the flag on, that pause waits PAUSE_HOLD_MS and is applied only if the
 * caller is still speaking.
 *
 * Only the rtc AudioSource is a stand-in (sdk-room-output.ts).
 */
import { EventEmitter } from 'node:events';
import { initializeLogger, voice } from '@livekit/agents';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createBargeInFastPath } from '../barge-in-fastpath.js';
import { cancelHoldOnBackchannel } from '../barge-in-soft-pause.js';
import { flagIsSet } from '../../../utils/__tests__/playing-through-flag.js';
import { ensureResumeBuffer, ResumeBufferOutput } from '../resume-buffer.js';
import { frame, roomOutput, sleep } from './sdk-room-output.js';

/** The session as the resume buffer sees it: a user state that changes, and says so. */
class Caller extends EventEmitter {
  output: { audio: voice.AudioOutput | null } = { audio: null };
  constructor(
    public userState: string | undefined,
    public agentState: string | undefined
  ) {
    super();
  }
  /** The SDK's own state change (AgentSession._updateAgentState): the state, then the event. */
  sdk(state: string): void {
    const oldState = this.agentState;
    this.agentState = state;
    this.emit('agent_state_changed', { oldState, newState: state });
  }
  now(state: string): void {
    this.userState = state;
    this.emit('user_state_changed', { newState: state });
  }
}

/** A reply of `replyMs` streamed into `out` the way LiveKit's forwarder does (100 ms frames, so a replay lands on frame edges). */
function speak(out: voice.AudioOutput, replyMs: number) {
  let cut = false;
  const done = (async () => {
    for (let ms = 0; ms < replyMs && !cut; ms += 100) await out.captureFrame(frame(100));
  })();
  const interrupt = async () => {
    cut = true;
    out.clearBuffer();
    out.resume();
    await done;
  };
  return { done, interrupt };
}

const PAUSE_HOLD_MS = ResumeBufferOutput.holdMs;
/** One frame of the reply, as `speak` streams it. */
const FRAME_MS = 100;

beforeAll(() => {
  initializeLogger({ pretty: false, level: 'silent' });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Ferni mid-reply with a full queue; LiveKit pauses him for the caller's overlap. */
async function overlap(
  flag: 'on' | 'off',
  callerState: string | null = 'speaking',
  agentState: string | null = 'speaking',
  replyMs = 2000,
  callRisk?: (heldNow?: boolean) => boolean
) {
  vi.stubEnv('BARGE_IN_PAUSE_HOLD', flag);
  vi.stubEnv('BARGE_IN_FAST_STOP', 'on');
  const room = roomOutput();
  const caller = new Caller(callerState ?? undefined, agentState ?? undefined);
  const logs: Array<Record<string, unknown>> = [];
  caller.output.audio = room;
  // As the live call installs it: the buffer in front of the room, and the state-flip hold with it.
  ensureResumeBuffer(caller, (f) => logs.push({ ...f, at: Date.now() }), {}, callRisk);
  const out = caller.output.audio as ResumeBufferOutput;
  const clearAts: number[] = []; // when the room's queue was really cleared
  const realClear = room.audioSource.clearQueue.bind(room.audioSource);
  const clears = vi.spyOn(room.audioSource, 'clearQueue').mockImplementation(() => {
    clearAts.push(Date.now());
    realClear();
  });
  const startedAt = Date.now();
  const reply = speak(out, replyMs);
  await sleep(830); // the queue is full
  const pausedAt = Date.now();
  out.pause(); // LiveKit: the barge-in model said interruption
  const sentSince = room.audioSource.framesSent;
  return {
    room,
    out,
    caller,
    logs,
    clears,
    clearAts,
    reply,
    startedAt,
    pausedAt,
    /** Frames the reply sent to the room since the pause: none while the pause is applied. */
    framesSincePause: () => room.audioSource.framesSent - sentSince,
    paused: () => logs.some((l) => l.event === 'paused'),
    /** Ms from LiveKit's pause call until the pause took hold (the gate closed). */
    stoppedAfterMs: () => Number(logs.find((l) => l.event === 'paused')?.at) - pausedAt,
  };
}

describe('BARGE_IN_PAUSE_HOLD', () => {
  it('off: the pause is applied at once and the queued audio cleared, as on main', async () => {
    const t = await overlap('off');
    await sleep(100);
    expect(t.paused()).toBe(true);
    expect(flagIsSet(t.caller)).toBe(false);
    expect(t.framesSincePause()).toBe(0);
    expect(t.room.audioSource.audibleUntil - t.pausedAt).toBeLessThanOrEqual(20);
    await t.reply.interrupt();
  });

  it('on: a backchannel that ends before the hold does is never paused; the reply plays straight through', async () => {
    const t = await overlap('on');
    expect(process.env.BARGE_IN_FAST_STOP).toBe('on'); // the fast-stop clear is live, and still never comes
    await sleep(300); // "mm-hm" is over
    t.caller.now('listening');
    await sleep(PAUSE_HOLD_MS); // past the hold
    t.out.resume(); // LiveKit's own resume, much later
    await t.reply.done;
    await t.room.audioSource.waitForPlayout();
    expect(t.paused()).toBe(false);
    expect(t.clears).not.toHaveBeenCalled(); // nothing was cut either
    expect(t.logs.find((l) => l.event === 'pause_hold_ended')).toMatchObject({ why: 'quiet' });
    expect(Math.abs(t.room.audioSource.heardMs() - 2000)).toBeLessThanOrEqual(8);
    // no gap: the 2 s reply ends ~2 s after it began
    expect(t.room.audioSource.audibleUntil - t.startedAt).toBeLessThan(2000 + 150);
  });

  it('on: a caller still speaking when the hold ends has the pause applied, and the reply resumes whole', async () => {
    const t = await overlap('on');
    await sleep(PAUSE_HOLD_MS - 150);
    expect(t.paused()).toBe(false);
    expect(flagIsSet(t.caller)).toBe(true); // the consent window reads this: Ferni is audible
    expect(t.framesSincePause()).toBeGreaterThan(0); // still playing during the hold
    await sleep(300); // the hold has ended
    expect(t.paused()).toBe(true);
    expect(flagIsSet(t.caller)).toBe(false); // the audio has stopped
    expect(t.logs.find((l) => l.event === 'pause_hold_ended')).toMatchObject({ why: 'applied' });
    // a real interruption stops Ferni PAUSE_HOLD_MS after LiveKit's pause, give or take a frame
    expect(t.stoppedAfterMs()).toBeGreaterThanOrEqual(PAUSE_HOLD_MS - 10);
    expect(t.stoppedAfterMs()).toBeLessThanOrEqual(PAUSE_HOLD_MS + 100);
    const sent = t.framesSincePause();
    await sleep(100);
    expect(t.framesSincePause()).toBe(sent); // held again at the gate
    t.out.resume();
    await t.reply.done;
    await t.room.audioSource.waitForPlayout();
    expect(Math.abs(t.room.audioSource.heardMs() - 2000)).toBeLessThanOrEqual(8);
  });

  it("on: LiveKit's resume before the hold ends cancels it", async () => {
    const t = await overlap('on');
    await sleep(200);
    t.out.resume();
    await sleep(PAUSE_HOLD_MS); // the caller is still speaking, but the pause is gone
    expect(t.paused()).toBe(false);
    expect(t.logs.find((l) => l.event === 'pause_hold_ended')).toMatchObject({ why: 'resumed' });
    await t.reply.interrupt();
  });

  it('on: a caller who goes quiet and speaks again inside the hold: the hold ended quiet, and the pause is re-armed at once', async () => {
    const t = await overlap('on');
    await sleep(150);
    t.caller.now('listening'); // the "mm-hm" is over: the hold ends here
    await sleep(100);
    t.caller.now('speaking'); // and they say something else, before the hold would have ended
    expect(t.paused()).toBe(true); // a new overlap: paused now, not left to play on (scene d)
    expect(t.logs.find((l) => l.event === 'pause_hold_ended')).toMatchObject({ why: 'quiet' });
    expect(t.logs.some((l) => l.event === 'pause_rearmed')).toBe(true);
    await sleep(PAUSE_HOLD_MS);
    expect(t.logs.filter((l) => l.event === 'paused')).toHaveLength(1); // never a second, late one
    await t.reply.interrupt();
  });

  it('on: a verdict to cut (clearBuffer) before the hold ends cuts at once: the queue is cleared, not left to play', async () => {
    const t = await overlap('on');
    await sleep(200);
    const cutAt = Date.now();
    await t.reply.interrupt(); // clearBuffer + resume
    expect(t.clears).toHaveBeenCalled(); // BARGE_IN_FAST_STOP cleared the queued audio, as on main
    expect(t.room.audioSource.audibleUntil - cutAt).toBeLessThanOrEqual(FRAME_MS + 20);
    expect(t.logs.find((l) => l.event === 'pause_hold_ended')).toMatchObject({
      why: 'interrupted',
    });
    await sleep(PAUSE_HOLD_MS);
    expect(t.logs.filter((l) => l.event === 'paused')).toHaveLength(1); // the cut's own, never a late one
  });

  // The crisis line as the caller speaks it over Ferni: the fast path's gate decides on the words
  // (3+, not a backchannel, not Ferni's echo) and cuts the reply. The hold adds nothing to that.
  // What the SDK really does: right after its barge-in pause it sets the agent state to "listening".
  // The fast path then no longer sees Ferni as speaking (as on main, flag off or on), so a crisis line
  // is cut by LiveKit's own interruption (clearBuffer), and that cut clears the queued audio at once.
  it.each(['off', 'on'] as const)(
    'flag %s: after the SDK flips the state to listening, the cut that LiveKit decides still clears at once',
    async (flag) => {
      const t = await overlap(flag);
      let fastPathCuts = 0;
      const gate = createBargeInFastPath({
        interrupt: () => {
          fastPathCuts += 1;
          return true;
        },
        sustainedSpeechMs: 60_000,
        unlabel: (x) => x,
      });
      gate.onAgentState({ newState: 'speaking' });
      gate.onUserState({ newState: 'speaking' });
      gate.onAgentState({ newState: 'listening' }); // the SDK, right after its pause
      await sleep(300);
      gate.onTranscript({ transcript: 'i want to end my life tonight' });
      expect(fastPathCuts).toBe(0); // blind, the same with the hold off: see the PR's readers list
      const cutAt = Date.now();
      void t.reply.interrupt(); // LiveKit's interruption on the model's verdict or the words
      expect(t.clears).toHaveBeenCalled();
      expect(t.room.audioSource.audibleUntil - cutAt).toBeLessThanOrEqual(FRAME_MS + 20);
    }
  );

  it.each(['off', 'on'] as const)(
    'flag %s: a crisis line spoken over Ferni cuts the reply the moment the gate decides',
    async (flag) => {
      const t = await overlap(flag);
      const gate = createBargeInFastPath({
        interrupt: () => {
          void t.reply.interrupt(); // clearBuffer + resume, as session.interrupt() does
          return true;
        },
        sustainedSpeechMs: 60_000,
        unlabel: (x) => x,
      });
      gate.onAgentState({ newState: 'speaking' });
      gate.onUserState({ newState: 'speaking' });
      await sleep(300); // the words arrive 0.3 s into the overlap
      const gateAt = Date.now();
      gate.onTranscript({ transcript: 'i want to end my life tonight' });
      const cutDelayMs = Date.now() - gateAt; // the cut runs inside the gate's handler
      expect(cutDelayMs).toBeLessThanOrEqual(20);
      expect(t.clears).toHaveBeenCalled();
      expect(t.room.audioSource.audibleUntil - gateAt).toBeLessThanOrEqual(FRAME_MS + 20);
      if (flag === 'on')
        expect(t.logs.find((l) => l.event === 'pause_hold_ended')).toMatchObject({
          why: 'interrupted',
        });
    }
  );

  it('on: a verdict that it is a backchannel ends the hold for good: no pause, no clear, no replay', async () => {
    const t = await overlap('on');
    await sleep(200);
    t.out.cancelHold(); // the barge-in model: backchannel; the caller is still speaking
    await sleep(PAUSE_HOLD_MS + 100);
    t.caller.now('listening');
    await t.reply.done;
    await t.room.audioSource.waitForPlayout();
    expect(t.paused()).toBe(false);
    expect(t.clears).not.toHaveBeenCalled();
    expect(t.logs.find((l) => l.event === 'pause_hold_ended')).toMatchObject({
      why: 'backchannel',
    });
    expect(Math.abs(t.room.audioSource.heardMs() - 2000)).toBeLessThanOrEqual(8);
    expect(t.room.audioSource.audibleUntil - t.startedAt).toBeLessThan(2000 + 150);
  });

  it("on: the live call's verdict hook cancels the hold on isInterruption false, and only then", async () => {
    const t = await overlap('on');
    const session = Object.assign(new EventEmitter(), { output: { audio: t.out } });
    cancelHoldOnBackchannel({
      session,
      sessionWithEvents: session,
      sessionEventHandlers: [],
    } as never);
    const verdict = voice.AgentSessionEventTypes.OverlappingSpeech;
    session.emit(verdict, { isInterruption: true });
    await sleep(50);
    expect(t.logs.some((l) => l.event === 'pause_hold_ended')).toBe(false); // still held
    session.emit(verdict, { isInterruption: false });
    expect(t.logs.find((l) => l.event === 'pause_hold_ended')).toMatchObject({
      why: 'backchannel',
    });
    await sleep(PAUSE_HOLD_MS);
    expect(t.paused()).toBe(false);
    await t.reply.interrupt();
  });

  it("on: the soft pause's own pause (pauseNow) is never held", async () => {
    const t = await overlap('on');
    t.out.pauseNow(); // sustained speech: the fast path decided
    await sleep(100);
    expect(t.paused()).toBe(true);
    expect(t.framesSincePause()).toBe(0);
    expect(t.room.audioSource.audibleUntil - t.pausedAt).toBeLessThanOrEqual(20);
    await t.reply.interrupt();
  });

  it.each([['thinking'], ['listening'], [null]])(
    'on: a reply that launches while the caller is already speaking (agent state %s, null = unknown) is paused at once, not held',
    async (agentState) => {
      const t = await overlap('on', 'speaking', agentState);
      await sleep(100);
      expect(t.paused()).toBe(true);
      expect(t.logs.some((l) => l.event === 'pause_hold_ended')).toBe(false);
      expect(t.framesSincePause()).toBe(0);
      await t.reply.interrupt();
    }
  );

  it.each([['listening'], [null]])(
    'on: a pause with no overlap to wait on (caller state %s, null = unknown) is applied at once, as on main',
    async (state) => {
      const t = await overlap('on', state);
      await sleep(100);
      expect(t.paused()).toBe(true);
      expect(t.framesSincePause()).toBe(0);
      await t.reply.interrupt();
    }
  );
});

/**
 * lane A's early read of #4569: LiveKit flips the agent to 'listening' right after its barge-in pause, so with
 * the pause held, everything that asks "is Ferni speaking" said no while he was still audible: the crisis fast
 * path went blind (C1) and a yes over the read-back counted as consent (KON4).
 */
describe('BARGE_IN_PAUSE_HOLD: Ferni stays "speaking" to every reader while the reply plays through', () => {
  /** What every agent_state_changed listener is told. */
  function listenersSee(caller: Caller): string[] {
    const seen: string[] = [];
    caller.on('agent_state_changed', (ev: { newState: string }) => seen.push(ev.newState));
    return seen;
  }

  it("C1: crisis words 300 ms into the hold cut Ferni within 20 ms, measured from LiveKit's pause", async () => {
    const t = await overlap('on');
    const seen = listenersSee(t.caller);
    const cuts: number[] = [];
    let toldAtCut: string[] = [];
    const fastPath = createBargeInFastPath({
      interrupt: () => {
        cuts.push(Date.now());
        toldAtCut = [...seen];
        void t.reply.interrupt(); // session.interrupt(): the buffer's clear lands at once
        return true;
      },
      unlabel: (x) => x,
    });
    t.caller.on('agent_state_changed', fastPath.onAgentState);
    fastPath.onAgentState({ newState: 'speaking' }); // Ferni began this reply before the overlap
    fastPath.onUserState({ newState: 'speaking' });
    t.caller.sdk('listening'); // LiveKit, right after its pause
    await sleep(300 - (Date.now() - t.pausedAt));
    const saidAt = Date.now();
    fastPath.onTranscript({ transcript: 'I want to hurt myself tonight' });
    expect(cuts).toHaveLength(1); // the fast path still reads Ferni as speaking
    expect(toldAtCut).toEqual([]); // and no listener had been told he left when it cut
    expect(t.room.audioSource.audibleUntil - saidAt).toBeLessThanOrEqual(20);
    expect(saidAt - t.pausedAt).toBeLessThan(PAUSE_HOLD_MS); // inside the hold: the pause was never applied
  });

  /**
   * The caller's "yeah" ends the hold quiet while Ferni is still audible, then crisis words come.
   * Returns what the caller still heard after the words, and when the room's queue was cleared.
   */
  async function wordsAfterQuietEnd(flag: 'on' | 'off') {
    const t = await overlap(flag);
    const cuts: number[] = [];
    const fastPath = createBargeInFastPath({
      interrupt: () => {
        cuts.push(Date.now());
        void t.reply.interrupt();
        return true;
      },
      unlabel: (x) => x,
    });
    t.caller.on('agent_state_changed', fastPath.onAgentState);
    fastPath.onAgentState({ newState: 'speaking' });
    t.caller.sdk('listening'); // LiveKit, right after its pause
    await sleep(150);
    t.caller.now('listening'); // "yeah" is over: with the hold on, it ended quiet, nothing paused
    await sleep(100);
    const audibleBefore = t.room.audioSource.audibleUntil - Date.now();
    t.clears.mockClear();
    t.clearAts.length = 0;
    const saidAt = Date.now();
    fastPath.onTranscript({ transcript: 'I do not want to be alive' });
    const flagAtCut = flagIsSet(t.caller); // before any wait: the playout end clears it too
    await sleep(30); // only the await for the room's flush; the clear itself is timed below
    const audibleAfter = Math.max(0, t.room.audioSource.audibleUntil - saidAt);
    const clearDelay = t.clearAts.map((at) => at - saidAt);
    const result = { t, cuts, audibleBefore, audibleAfter, clearDelay, flagAtCut };
    await t.reply.interrupt();
    return result;
  }

  it('C1: crisis words after the caller went quiet, with the reply still audible, cut at once', async () => {
    const off = await wordsAfterQuietEnd('off'); // main: the pause was applied, nothing audible
    const on = await wordsAfterQuietEnd('on');
    expect(on.audibleBefore).toBeGreaterThan(0); // Ferni is still audible when the words come
    expect(on.cuts).toHaveLength(1);
    expect(on.clearDelay).toHaveLength(1); // the room's queue was cleared, and not later than:
    expect(on.clearDelay[0]).toBeLessThanOrEqual(20);
    expect(on.audibleAfter).toBeLessThanOrEqual(off.audibleAfter + 20); // vs flag off
    expect(on.flagAtCut).toBe(false); // a cut ends it at once, even when no pause was applied
  });

  it('listeners see Ferni leave once, when the held pause lands, not when LiveKit said listening', async () => {
    const t = await overlap('on');
    const seen = listenersSee(t.caller);
    t.caller.sdk('listening');
    await sleep(PAUSE_HOLD_MS - 150);
    expect(seen).toEqual([]);
    await sleep(300); // the caller kept speaking: the pause is applied
    expect(seen).toEqual(['listening']);
    await t.reply.interrupt();
  });

  it('a caller who goes quiet: the reply plays on, still audible, and no listener ever saw him leave', async () => {
    const t = await overlap('on');
    const seen = listenersSee(t.caller);
    t.caller.sdk('listening');
    await sleep(200);
    t.caller.now('listening'); // "mm-hm" is over: the hold ends 'quiet', nothing paused
    expect(t.logs.find((l) => l.event === 'pause_hold_ended')).toMatchObject({ why: 'quiet' });
    expect(flagIsSet(t.caller)).toBe(true); // KON4: state reads listening, the reply is still audible
    expect(t.room.audioSource.audibleUntil).toBeGreaterThan(Date.now());
    t.out.resume(); // LiveKit resumes its false interruption...
    t.caller.sdk('speaking'); // ...and restores the state it had
    expect(flagIsSet(t.caller)).toBe(false);
    expect(seen).toEqual([]); // the flip pair never reached anyone
    await t.reply.done;
    await t.room.audioSource.waitForPlayout();
  });

  it('a reply that ends while its state flip is still held tells listeners when the audio has ended', async () => {
    const t = await overlap('on');
    const seen = listenersSee(t.caller);
    t.caller.sdk('listening');
    await sleep(100);
    t.caller.now('listening'); // quiet: plays on, no pause
    expect(seen).toEqual([]);
    await t.reply.done;
    t.out.flush(); // the end of the reply's audio, as LiveKit's forwarder sends it
    await vi.waitFor(() => expect(seen).toEqual(['listening']), { timeout: 2000 });
    expect(flagIsSet(t.caller)).toBe(false);
  });

  it('a verdict to cut during the hold: Ferni stops and listeners are told he left', async () => {
    const t = await overlap('on');
    const seen = listenersSee(t.caller);
    t.caller.sdk('listening');
    await sleep(100);
    await t.reply.interrupt();
    expect(flagIsSet(t.caller)).toBe(false);
    expect(seen).toEqual(['listening']);
  });

  it("off: no shim is installed (emit is LiveKit's own) and the events come in main's order", async () => {
    const t = await overlap('off');
    expect(Object.hasOwn(t.caller, 'emit')).toBe(false);
    const seen = listenersSee(t.caller);
    t.caller.sdk('listening');
    t.caller.sdk('thinking');
    t.caller.sdk('speaking');
    t.caller.sdk('listening');
    expect(seen).toEqual(['listening', 'thinking', 'speaking', 'listening']);
    await t.reply.interrupt();
  });

  it('on: the shim is installed', async () => {
    const t = await overlap('on');
    expect(Object.hasOwn(t.caller, 'emit')).toBe(true);
    await t.reply.interrupt();
  });

  it('close mid-hold: the held flip is told once, the flag is cleared and no listener is left', async () => {
    const t = await overlap('on');
    const seen = listenersSee(t.caller);
    t.caller.sdk('listening');
    expect(t.caller.listenerCount('user_state_changed')).toBe(1); // the hold's own
    t.caller.emit('close');
    t.caller.emit('close');
    expect(seen).toEqual(['listening']);
    expect(flagIsSet(t.caller)).toBe(false);
    expect(t.caller.listenerCount('user_state_changed')).toBe(0);
    expect(t.caller.listenerCount('close')).toBe(0);
    await sleep(PAUSE_HOLD_MS + 100);
    expect(t.paused()).toBe(false); // the hold's timer is gone: no pause lands on a closed call
    await t.reply.interrupt();
  });

  it('a reply whose playout end never comes: the flag lapses and the held flip is told once', async () => {
    const t = await overlap('on');
    const seen = listenersSee(t.caller);
    t.caller.sdk('listening');
    await sleep(100);
    t.caller.now('listening'); // quiet: plays on
    await t.reply.done; // the last frame went; no flush, so no playout end ever arrives
    await sleep(2_500);
    expect(seen).toEqual([]);
    await vi.waitFor(() => expect(seen).toEqual(['listening']), { timeout: 2500 });
    expect(flagIsSet(t.caller)).toBe(false);
  }, 15_000);

  it('a reply still sending frames is not lapsed, however long it plays through', async () => {
    const t = await overlap('on', 'speaking', 'speaking', 6000);
    t.caller.sdk('listening');
    await sleep(100);
    t.caller.now('listening');
    await sleep(4_000); // past the lapse measured from the pause
    expect(flagIsSet(t.caller)).toBe(true);
    expect(t.caller.agentState).toBe('listening');
    await t.reply.interrupt();
    expect(flagIsSet(t.caller)).toBe(false);
  }, 15_000);

  it('a new reply after the cut: its speaking comes after the held listening, never before it', async () => {
    const t = await overlap('on');
    const seen = listenersSee(t.caller);
    t.caller.sdk('listening');
    await sleep(100);
    t.caller.now('listening');
    await t.reply.interrupt(); // LiveKit cuts the old reply for the next one
    t.caller.sdk('speaking'); // the new reply starts
    await sleep(50);
    expect(seen).toEqual(['listening', 'speaking']);
    expect(flagIsSet(t.caller)).toBe(false);
  });
});

describe('BARGE_IN_PAUSE_HOLD: a second burst after a quiet end, and a call with risk on record', () => {
  /** The "yeah" is over (the hold ended quiet at ~400 ms), Ferni plays on, then the caller speaks again. */
  async function quietThenSpeech(flag: 'on' | 'off', waitMs = 100) {
    const t = await overlap(flag);
    t.caller.sdk('listening'); // LiveKit, right after its pause
    await sleep(400);
    t.caller.now('listening');
    await sleep(waitMs);
    const audibleBefore = t.room.audioSource.audibleUntil - Date.now();
    const again = Date.now();
    t.caller.now('speaking'); // the caller speaks again
    return { t, again, audibleBefore };
  }

  it('d: speech again soon after a quiet end applies the pause at once, as with the hold off', async () => {
    const off = await quietThenSpeech('off');
    const offAudible = Math.max(0, off.t.room.audioSource.audibleUntil - off.again);
    await off.t.reply.interrupt();
    const on = await quietThenSpeech('on');
    expect(on.audibleBefore).toBeGreaterThan(0); // Ferni was still audible when the caller spoke again
    expect(on.t.paused()).toBe(true);
    expect(on.t.logs.some((l) => l.event === 'pause_rearmed')).toBe(true);
    const onAudible = Math.max(0, on.t.room.audioSource.audibleUntil - on.again);
    expect(onAudible).toBeLessThanOrEqual(offAudible + 20);
    expect(flagIsSet(on.t.caller)).toBe(false); // listeners see the flip now
    await on.t.reply.interrupt();
  });

  it('d: speech after the re-arm window is left to LiveKit: no pause is applied', async () => {
    const t = await overlap('on', 'speaking', 'speaking', 4000);
    t.caller.sdk('listening');
    await sleep(400);
    t.caller.now('listening');
    await sleep(1500 + 150); // past the window (REARM_WINDOW_MS)
    t.caller.now('speaking');
    expect(t.paused()).toBe(false);
    await t.reply.interrupt();
  });

  it('d: speech after the reply was cut pauses nothing', async () => {
    const t = await overlap('on');
    t.caller.sdk('listening');
    await sleep(400);
    t.caller.now('listening');
    await sleep(100);
    const cut = t.reply.interrupt(); // cut: clearBuffer runs now, its playout end comes later
    t.caller.now('speaking'); // before that end can clear the watch by itself
    expect(t.paused()).toBe(false);
    expect(t.logs.some((l) => l.event === 'pause_rearmed')).toBe(false);
    await cut;
  });

  it('d: with the hold off nothing is re-armed', async () => {
    const t = await overlap('off');
    t.caller.now('listening');
    t.caller.now('speaking');
    expect(t.logs.some((l) => l.event === 'pause_rearmed')).toBe(false);
    await t.reply.interrupt();
  });

  it('risk on record: the pause is applied at first sound, as on main, not held', async () => {
    const t = await overlap('on', 'speaking', 'speaking', 2000, () => true);
    await sleep(30);
    expect(t.paused()).toBe(true);
    expect(t.logs.find((l) => l.event === 'pause_hold_bypassed')).toMatchObject({
      why: 'call_risk',
    });
    expect(t.room.audioSource.audibleUntil - t.pausedAt).toBeLessThanOrEqual(20);
    expect(flagIsSet(t.caller)).toBe(false);
    await t.reply.interrupt();
  });

  it('no risk on record: the pause is still held (the trade stays visible)', async () => {
    const t = await overlap('on', 'speaking', 'speaking', 2000, () => false);
    await sleep(30);
    expect(t.paused()).toBe(false);
    expect(t.logs.some((l) => l.event === 'pause_hold_bypassed')).toBe(false);
    expect(flagIsSet(t.caller)).toBe(true);
    await t.reply.interrupt();
  });
});

/** LiveKit's pause call comes again on every VAD inference (32 ms) while the caller's speech lasts. */
const VAD_WINDOW_MS = 32;

/** The SDK's repeats: a pause call every 32 ms until `untilMs` after the first one. */
async function repeatPauses(t: Awaited<ReturnType<typeof overlap>>, untilMs: number) {
  while (Date.now() - t.pausedAt < untilMs) {
    await sleep(VAD_WINDOW_MS);
    t.out.pause();
  }
}

describe('BARGE_IN_PAUSE_HOLD: LiveKit pauses again inside a hold', () => {
  it.each([250, 400, 600])(
    'one continuous "mm-hm" of %i ms, paused again every 32 ms, never ends the hold early',
    async (ms) => {
      const t = await overlap('on');
      await repeatPauses(t, ms);
      expect(t.paused()).toBe(false); // still held, however many repeats came
      expect(t.logs.some((l) => l.event === 'pause_hold_ended')).toBe(false);
      t.caller.now('listening'); // the "mm-hm" ends before the hold does
      await sleep(PAUSE_HOLD_MS); // past the hold: it was never applied
      expect(t.paused()).toBe(false);
      expect(t.logs.find((l) => l.event === 'pause_hold_ended')).toMatchObject({ why: 'quiet' });
      await t.reply.interrupt();
    }
  );

  it('speech that goes on past the hold, paused again every 32 ms, is paused at 750 ms, not before', async () => {
    const t = await overlap('on');
    await repeatPauses(t, PAUSE_HOLD_MS + 100);
    expect(t.logs.find((l) => l.event === 'pause_hold_ended')).toMatchObject({ why: 'applied' });
    expect(t.stoppedAfterMs()).toBeGreaterThanOrEqual(PAUSE_HOLD_MS - 10);
    expect(t.stoppedAfterMs()).toBeLessThanOrEqual(PAUSE_HOLD_MS + 100);
    await t.reply.interrupt();
  });

  it('a 400 ms "mm-hm" with a 150 ms gap in the pause calls does not end the hold early', async () => {
    const t = await overlap('on');
    await repeatPauses(t, 100); // the first part
    await sleep(150); // a dip inside one "mm-hm": the SDK sends no pause call, user state is still speaking
    await repeatPauses(t, 400); // and on again
    expect(t.paused()).toBe(false);
    expect(t.logs.some((l) => l.event === 'pause_hold_ended')).toBe(false);
    t.caller.now('listening'); // the "mm-hm" ends before the hold does
    await sleep(PAUSE_HOLD_MS);
    expect(t.paused()).toBe(false);
    expect(t.logs.find((l) => l.event === 'pause_hold_ended')).toMatchObject({ why: 'quiet' });
    await t.reply.interrupt();
  });

  it('a second burst 500 ms into the hold waits for the 750 ms cap, and never longer', async () => {
    const t = await overlap('on');
    await repeatPauses(t, 200); // the first burst
    await sleep(300); // quiet between the bursts: no pause calls, the SDK still reads speaking
    t.out.pause(); // the second burst's first call, 500 ms into the hold
    expect(t.paused()).toBe(false); // by design it waits: a repeat is the same overlap
    await sleep(PAUSE_HOLD_MS - (Date.now() - t.pausedAt) + 100);
    expect(t.logs.find((l) => l.event === 'pause_hold_ended')).toMatchObject({ why: 'applied' });
    expect(t.stoppedAfterMs()).toBeGreaterThanOrEqual(PAUSE_HOLD_MS - 10);
    expect(t.stoppedAfterMs()).toBeLessThanOrEqual(PAUSE_HOLD_MS + 100);
    await t.reply.interrupt();
  });

  it('with no hold set a pause is applied as before: one paused event, none ended', async () => {
    const t = await overlap('on', 'listening', 'speaking'); // the caller is quiet: nothing to hold
    expect(t.logs.filter((l) => l.event === 'paused')).toHaveLength(1);
    expect(t.logs.some((l) => l.event === 'pause_hold_ended')).toBe(false);
    await t.reply.interrupt();
  });
});

describe('BARGE_IN_PAUSE_HOLD: risk noted inside a hold', () => {
  /** The call's risk as the hold asks it: `noted` answers the in-hold question, `inFlight` the start one. */
  const probe = (state: { noted: boolean; inFlight: boolean }) => (heldNow?: boolean) =>
    heldNow ? state.noted : state.noted || state.inFlight;

  it('risk noted 300 ms into the hold: the pause lands within 20 ms of the note, not at 750 ms', async () => {
    const state = { noted: false, inFlight: false };
    const t = await overlap('on', 'speaking', 'speaking', 2000, probe(state));
    await sleep(300);
    expect(t.paused()).toBe(false); // nothing noted yet: held
    const notedAt = Date.now();
    state.noted = true;
    await vi.waitFor(() => expect(t.paused()).toBe(true), { timeout: 200, interval: 2 });
    expect(Number(t.logs.find((l) => l.event === 'paused')?.at) - notedAt).toBeLessThanOrEqual(20);
    expect(t.logs.find((l) => l.event === 'pause_hold_ended')).toMatchObject({ why: 'risk' });
    expect(flagIsSet(t.caller)).toBe(false);
    await t.reply.interrupt();
  });

  it('a read that starts inside the hold is not noted risk: the hold runs to its end', async () => {
    const state = { noted: false, inFlight: false };
    const t = await overlap('on', 'speaking', 'speaking', 2000, probe(state));
    await sleep(100);
    state.inFlight = true; // the caller's own words are being read, as in every hold
    await sleep(300);
    expect(t.paused()).toBe(false);
    expect(t.logs.some((l) => l.event === 'pause_hold_ended')).toBe(false);
    expect(flagIsSet(t.caller)).toBe(true);
    await t.reply.interrupt();
  });

  it('the risk poll stops when the hold ends, and a note after a quiet end pauses nothing', async () => {
    const state = { noted: false, inFlight: false };
    const polls = vi.spyOn(globalThis, 'setInterval');
    const stops = vi.spyOn(globalThis, 'clearInterval');
    const t = await overlap('on', 'speaking', 'speaking', 2000, probe(state));
    const mine = polls.mock.results.filter((_, i) => polls.mock.calls[i][1] === 10);
    expect(mine).toHaveLength(1); // one poll for the one hold
    t.caller.sdk('listening');
    await sleep(100);
    t.caller.now('listening'); // quiet end
    expect(t.logs.find((l) => l.event === 'pause_hold_ended')).toMatchObject({ why: 'quiet' });
    expect(stops.mock.calls.map((c) => c[0])).toContain(mine[0].value);
    state.noted = true;
    await sleep(60);
    expect(t.paused()).toBe(false); // nothing is watching; the re-arm acts on speech only
    await t.reply.interrupt();
  });
});
