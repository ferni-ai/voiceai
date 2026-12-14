/**
 * The job's last-resort session cap (SESSION_FAILSAFE_DISCONNECT).
 *
 * Off, as before: at 2 hours the job only emits its close event. Its one listener is attached
 * after the voice session returns (job-executor.ts), so mid-call the emit does nothing, and a call
 * the session's own clock never ends (session-end-watch.ts) runs on.
 *
 * On: one cap, at MAX_CALL_MS + 10 minutes, so it never ends a call the session's own 3-hour cap
 * would have kept. It ends the room (ROOM_ENDS_WITH_AGENT decides whether to delete it, while the
 * agent can still see who is in it), then disconnects the agent. The disconnect fires the room's
 * 'disconnected' event, which settles the session's wait like any other ending.
 *
 * @module agents/gce/session-failsafe
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { MAX_CALL_MS } from '../voice-agent/phases/session-end-watch.js';

/** The cap with the flag off: what job-executor.ts always had. */
export const LEGACY_FAILSAFE_MS = 2 * 60 * 60_000;
/** The cap with the flag on: after the session's own cap, never before it. */
export const FAILSAFE_MS = MAX_CALL_MS + 10 * 60_000;

/** The slice of the job's room the cap needs, so tests can pass a fake. */
export interface FailsafeRoom {
  readonly isConnected: boolean;
  disconnect: () => Promise<void>;
}

export interface FailsafeJob {
  jobId: string;
  /** False once the job is shutting down: the cap then does nothing. */
  running: () => boolean;
  /** Off: emits the job's close event, as the 2-hour cap always did. */
  emitClose: () => void;
  /** On: ends the room before the agent leaves (endRoomWithAgent); never throws. */
  endRoom: () => Promise<unknown>;
  log: (msg: string, data: Record<string, unknown>) => void;
}

async function endCall(room: FailsafeRoom, job: FailsafeJob): Promise<void> {
  try {
    await job.endRoom();
    if (room.isConnected) await room.disconnect();
  } catch (err) {
    // The error's name only: its message can carry anything.
    const error = err instanceof Error ? err.name : typeof err;
    job.log('Max session duration: ending the call failed', { jobId: job.jobId, error });
  }
}

/** Starts the job's session cap; the returned function cancels it. */
export function armSessionFailsafe(
  room: FailsafeRoom,
  job: FailsafeJob,
  env: Env = process.env
): () => void {
  const on = flagOn('SESSION_FAILSAFE_DISCONNECT', env);
  const maxDurationMs = on ? FAILSAFE_MS : LEGACY_FAILSAFE_MS;
  const timer = setTimeout(() => {
    if (!job.running()) return;
    job.log('⏰ Max session duration reached, forcing cleanup', {
      jobId: job.jobId,
      maxDurationMs,
    });
    if (on) void endCall(room, job);
    else job.emitClose();
  }, maxDurationMs);
  timer.unref();
  return () => clearTimeout(timer);
}
