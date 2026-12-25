/**
 * BARGE_IN_PAUSE_HOLD on a live call: installLiveCallBehaviors sends the barge-in model's verdict
 * to the held pause (cancelHoldOnBackchannel), so a backchannel ends the hold for good and the
 * reply plays on. barge-in-pause-hold.sdk.test.ts pins the hook itself; this pins that every
 * live call installs it (#4608).
 */
import { voice } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installLiveCallBehaviors } from '../live-call-behaviors.js';
import { ResumeBufferOutput } from '../resume-buffer.js';
import { RoomOutput } from './fake-room-output.js';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** A live call with the hold on: Ferni mid-reply, the caller talking over him, LiveKit's pause held. */
function heldPause() {
  for (const f of ['INTERRUPT_TRACE', 'TURN_KEEPER']) vi.stubEnv(f, 'off');
  vi.stubEnv('BARGE_IN_SOFT_PAUSE', 'on'); // puts the resume buffer in front of the room output
  vi.stubEnv('BARGE_IN_PAUSE_HOLD', 'on');
  const handlers = new Map<string, Array<(ev: unknown) => void>>();
  const room = new RoomOutput();
  const session = {
    on: (event: string, h: (ev: unknown) => void) =>
      handlers.set(event, [...(handlers.get(event) ?? []), h]),
    interrupt: vi.fn(),
    output: { audio: room as voice.AudioOutput },
    _activity: { currentSpeech: { allowInterruptions: true } },
    agentState: 'speaking',
    userState: 'speaking',
  };
  installLiveCallBehaviors({
    session: session as never,
    sessionWithEvents: session,
    sessionEventHandlers: [],
    cleanupFunctions: [],
    sessionId: 'pause-hold-call',
    userId: undefined,
  });
  const out = session.output.audio;
  expect(out).toBeInstanceOf(ResumeBufferOutput);
  out.pause(); // LiveKit: the barge-in model called the overlap an interruption
  expect(room.calls).toEqual([]); // held, not applied
  const emit = (event: string, ev: unknown) => handlers.get(event)?.forEach((h) => h(ev));
  return { room, emit };
}

describe('a live call with BARGE_IN_PAUSE_HOLD on', () => {
  it('a caller still speaking when the hold ends has the pause applied', () => {
    const c = heldPause();
    vi.advanceTimersByTime(ResumeBufferOutput.holdMs + 100);
    expect(c.room.calls).toContain('pause');
  });

  it('a backchannel verdict during the hold cancels it: the reply is never paused', () => {
    const c = heldPause();
    c.emit(voice.AgentSessionEventTypes.OverlappingSpeech, { isInterruption: false });
    vi.advanceTimersByTime(ResumeBufferOutput.holdMs + 100);
    expect(c.room.calls).not.toContain('pause');
  });
});
