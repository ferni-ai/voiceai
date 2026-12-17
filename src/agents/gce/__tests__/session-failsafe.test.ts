/**
 * SESSION_FAILSAFE_DISCONNECT: the job's last-resort cap ends the call (on), or emits the job's
 * close event at 2 hours exactly as before (off). session-failsafe.ts.
 */
import { EventEmitter } from 'node:events';

import { DisconnectReason } from '@livekit/rtc-node';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_CALL_MS, waitForSessionEnd } from '../../voice-agent/phases/session-end-watch.js';
import { armSessionFailsafe } from '../session-failsafe.js';

const ON = { SESSION_FAILSAFE_DISCONNECT: 'on' };
const OFF = { SESSION_FAILSAFE_DISCONNECT: 'off' };
const MINUTE = 60_000;
// The caps session-failsafe.ts uses (not exported): FAILSAFE_MS = MAX_CALL_MS + 10 minutes,
// LEGACY_FAILSAFE_MS = the 2 hours job-executor.ts always had.
const FAILSAFE_MS = MAX_CALL_MS + 10 * MINUTE;
const LEGACY_FAILSAFE_MS = 2 * 60 * MINUTE;

/** A room whose disconnect fires 'disconnected', as @livekit/rtc-node's Room does. */
class FakeRoom extends EventEmitter {
  isConnected = true;
  remoteParticipants = { size: 1 };
  disconnects = 0;
  async disconnect(): Promise<void> {
    this.disconnects++;
    this.isConnected = false;
    this.emit('disconnected', DisconnectReason.CLIENT_INITIATED);
  }
}

function job(order: string[] = []) {
  return {
    jobId: 'AJ_failsafe_test',
    running: vi.fn(() => true),
    emitClose: vi.fn(() => order.push('close')),
    endRoom: vi.fn(async () => order.push('endRoom')),
    log: vi.fn(),
  };
}

describe('session failsafe', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("on: one cap after the call's own 3-hour cap, never before it", async () => {
    const j = job();
    armSessionFailsafe(new FakeRoom(), j, ON);
    await vi.advanceTimersByTimeAsync(MAX_CALL_MS);
    expect(j.endRoom).not.toHaveBeenCalled();
  });

  it('off: at 2 hours it only emits the close event, as before', async () => {
    const room = new FakeRoom();
    const j = job();
    armSessionFailsafe(room, j, OFF);
    await vi.advanceTimersByTimeAsync(LEGACY_FAILSAFE_MS - 1_000);
    expect(j.emitClose).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(j.emitClose).toHaveBeenCalledTimes(1);
    expect(j.endRoom).not.toHaveBeenCalled();
    expect(room.disconnects).toBe(0);
  });

  it('on: nothing at 2 or 3 hours; at MAX_CALL_MS + 10 min it ends the room, then leaves it', async () => {
    const room = new FakeRoom();
    const order: string[] = [];
    const j = job(order);
    room.on('disconnected', () => order.push('disconnected'));
    armSessionFailsafe(room, j, ON);
    await vi.advanceTimersByTimeAsync(FAILSAFE_MS - 1_000);
    expect(j.emitClose).not.toHaveBeenCalled();
    expect(j.endRoom).not.toHaveBeenCalled();
    expect(room.disconnects).toBe(0);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(order).toEqual(['endRoom', 'disconnected']);
    expect(room.disconnects).toBe(1);
  });

  it('on: a session whose own clock never ends settles when the failsafe disconnects', async () => {
    const room = new FakeRoom();
    // A wait whose idle and cap never fire, with noise on the line all along.
    const ended = waitForSessionEnd(room, { idleMs: 24 * 60 * MINUTE, maxMs: 24 * 60 * MINUTE });
    armSessionFailsafe(room, job(), ON);
    let reason = 'still-open';
    void ended.then((r) => (reason = r));
    let speaking = true;
    const speak = (): void => {
      if (!speaking) return;
      room.emit('activeSpeakersChanged', [{ identity: 'caller' }]);
      setTimeout(speak, MINUTE);
    };
    speak();
    await vi.advanceTimersByTimeAsync(FAILSAFE_MS - MINUTE);
    expect(reason).toBe('still-open');
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    speaking = false;
    expect(reason).not.toBe('still-open');
    expect(room.disconnects).toBe(1);
  });

  it('does nothing once the job is shutting down, or after it is cancelled', async () => {
    const armed = [ON, OFF].flatMap((env) => {
      const stopping = job();
      stopping.running.mockReturnValue(false);
      const a = new FakeRoom();
      armSessionFailsafe(a, stopping, env);
      const cancelled = job();
      const b = new FakeRoom();
      armSessionFailsafe(b, cancelled, env)();
      return [
        [stopping, a],
        [cancelled, b],
      ] as const;
    });
    await vi.advanceTimersByTimeAsync(FAILSAFE_MS + MINUTE);
    expect(armed).toHaveLength(4);
    for (const [j, room] of armed) {
      expect(j.emitClose).not.toHaveBeenCalled();
      expect(j.endRoom).not.toHaveBeenCalled();
      expect(room.disconnects).toBe(0);
    }
  });

  it('on: an agent already out of the room is not disconnected again', async () => {
    const room = new FakeRoom();
    room.isConnected = false;
    const j = job();
    armSessionFailsafe(room, j, ON);
    await vi.advanceTimersByTimeAsync(FAILSAFE_MS);
    expect(j.endRoom).toHaveBeenCalledTimes(1);
    expect(room.disconnects).toBe(0);
  });

  it('on: a failed disconnect is logged by error name only, never its message', async () => {
    const room = new FakeRoom();
    room.disconnect = () => Promise.reject(new TypeError('room of Alex Rivera'));
    const j = job();
    armSessionFailsafe(room, j, ON);
    await vi.advanceTimersByTimeAsync(FAILSAFE_MS);
    expect(j.log).toHaveBeenCalledWith('Max session duration: ending the call failed', {
      jobId: 'AJ_failsafe_test',
      error: 'TypeError',
    });
    expect(JSON.stringify(j.log.mock.calls)).not.toContain('Alex');
  });
});
