/**
 * GCE Job Executor
 *
 * Handles running voice agent jobs in-process on GCE.
 * Extracted from gce-voice-worker.ts for maintainability.
 *
 * @module agents/gce/job-executor
 */

import { JobContext, JobProcess, runWithJobContextAsync } from '@livekit/agents';
import type { Job } from '@livekit/protocol';
import { Room, RoomEvent, TrackKind } from '@livekit/rtc-node';
import { EventEmitter } from 'node:events';

import { InProcessInferenceExecutor } from '../core/inference-executor.js';
import { pipelineSpanStitcher } from '../../observability/tracing/pipeline-span-stitcher.js';
import { traceCallMemory } from '../shared/call-memory-trace.js';
import { watchCallLoop } from '../shared/loop-watch.js';
import { watchTimeToFirstWord } from '../shared/time-to-first-word.js';
import { installLiveKitToolFactory } from '../../tools/adapters/livekit-tool.js';
import { runFullVoiceAgentEntry } from '../voice-agent-entry/index.js';
import { emptyRoomGraceMs } from './empty-room-grace.js';
import { endRoomWithAgent } from './room-ends-with-agent.js';
import { armSessionFailsafe } from './session-failsafe.js';
// Work that runs after each call ends (extraction, person model): registered once per process.
import '../after-call-register.js';
// The one journal store, for the tools that write it during a call (CALL_JOURNAL).
import '../journal-store-register.js';
// After a call, the verified owner's reminders and commitments become follow-ups (FOLLOW_THROUGH_IMPORT).
import '../voice-agent-entry/follow-through-import-register.js';
// A win the owner told Ferni comes back as a follow-up a week later (GOOD_NEWS_CALLBACK).
import '../voice-agent-entry/good-news-callback-register.js';
// Letters to future you are kept for the account's owner (futureSelfLetter).
import '../voice-agent-entry/future-letter-register.js';
// An unverified phone caller's first name and a one-line summary, by hashed number (RETURNING_CALLER).
import '../voice-agent-entry/returning-caller-register.js';
// Which sessions may read their own texts with Ferni (readSMS refuses all until this loads).
import '../voice-agent-entry/sms-owner-register.js';
// The errand store for the errand tools (ERRANDS; they refuse until this loads).
import '../voice-agent-entry/errand-store-register.js';
// The shared phone code step for the phone link tools (PHONE_LINK_BY_VOICE).
import '../voice-agent-entry/phone-link-register.js';
// A phone caller's family circle, for identifyUser (nobody is in it until this loads).
import '../voice-agent-entry/family-circle-register.js';
// Which sessions may hear about the texts Ferni sent them (CALL_KNOWS_RECENT_TEXTS).
import '../voice-agent-entry/recent-texts-owner-register.js';
// A caller's own cohort flags for code that runs after their call (config/person-flag.ts).
import '../person-flag-register.js';
// Finished workflows tell their owner (services/owner-reports, DONE_REPORTS).
import '../../services/outreach/owner-report-register.js';
// Calendar reads treat event titles as data (CALENDAR_TITLE_GUARD); unregistered, every title is "An event".
import '../../services/coach-media/calendar-title-guard-register.js';
// What a caller asks Ferni to remember, written where recall reads it (REMEMBER_TO_RECALL).
import '../remembered-fact-store-register.js';

// Domain tools build through the tool factory port (tools/ports/tool-factory.ts). Every process
// that runs a call loads this module (the worker and each job child), so the LiveKit adapter is
// installed here, once per process.
installLiveKitToolFactory();

// ============================================================================
// TYPES
// ============================================================================

export interface JobInfo {
  job: Job;
  url: string;
  token: string;
  acceptArgs: {
    name: string;
    identity: string;
    metadata: string;
  };
}

export interface JobMetrics {
  totalJobs: number;
  completedJobs: number;
  failedJobs: number;
  activeJobs: number;
}

export type LogFn = (msg: string, data?: Record<string, unknown>) => void;

// ============================================================================
// JOB METRICS
// ============================================================================

let totalJobs = 0;
let completedJobs = 0;
let failedJobs = 0;
let activeJobs = 0;
let _workerId = `worker-${process.pid}`;

/**
 * Get current job metrics
 */
export function getJobMetrics(): JobMetrics {
  return { totalJobs, completedJobs, failedJobs, activeJobs };
}

/**
 * Set the worker ID for job execution
 */
export function setWorkerId(id: string): void {
  _workerId = id;
}

/** The worker's LiveKit id. */
export function getWorkerId(): string {
  return _workerId;
}

/**
 * Get active job count
 */
export function getActiveJobs(): number {
  return activeJobs;
}

// Callback invoked on job lifecycle changes (start, complete, fail).
// Used by livekit-connection to send immediate UpdateJobStatus + UpdateWorkerStatus to LiveKit.
let onJobLifecycle: ((jobId: string, event: 'started' | 'completed' | 'failed') => void) | null =
  null;

/**
 * Register a callback that fires on job lifecycle events.
 */
export function setOnJobLifecycle(
  cb: (jobId: string, event: 'started' | 'completed' | 'failed') => void
): void {
  onJobLifecycle = cb;
}

// Track active job IDs for migrateJob after reconnect
const activeJobIds = new Set<string>();

// Running jobs' contexts, so a LiveKit termination can end the session.
const runningContexts = new Map<string, JobContext>();

/** The shutdown reason when LiveKit terminates a job (livekit-connection.ts). */
export const LIVEKIT_TERMINATION = 'livekit_termination';

/** Ends a running job's session (LiveKit terminated it). False if it isn't running here. */
export function shutdownJob(jobId: string, reason: string): boolean {
  const ctx = runningContexts.get(jobId);
  if (!ctx) return false;
  ctx.shutdown(reason);
  return true;
}

/**
 * Get IDs of all currently active jobs (for migrateJob after reconnect).
 */
export function getActiveJobIds(): string[] {
  return Array.from(activeJobIds);
}

// ============================================================================
// JOB EXECUTION
// ============================================================================

/**
 * Run a voice agent job in-process.
 *
 * This is the main entry point for job execution on GCE.
 * Handles room connection, session lifecycle, and cleanup.
 */
export async function runJobInProcess(info: JobInfo, log: LogFn): Promise<void> {
  const jobId = info.job.id;
  const startTime = Date.now();

  activeJobs++;
  totalJobs++;
  activeJobIds.add(jobId);

  log('Starting job', {
    jobId,
    roomName: info.job.room?.name,
    activeJobs,
    totalJobs,
  });
  // LOOP_STALL / LOOP_SUMMARY: event-loop blocks the caller hears as audio hangs.
  const finishLoopWatch = watchCallLoop(jobId);
  // CALL_MEMORY / HEAP_SAMPLE (CALL_MEMORY_TRACE=on): what the call's process holds as it runs.
  const finishMemoryTrace = traceCallMemory(jobId);

  // Notify LiveKit immediately that this job is running (UpdateJobStatus JS_RUNNING)
  try {
    onJobLifecycle?.(jobId, 'started');
  } catch {
    /* non-critical */
  }

  const room = new Room();
  // TTFW_METRIC: one "Time to first word" line per call; a no-op when off.
  const ttfw = watchTimeToFirstWord(room, jobId);
  const closeEvent = new EventEmitter();
  let connected = false;
  let shutdown = false;
  const ending = { liveKitEnded: false, sessionFailed: false }; // for ROOM_ENDS_WITH_AGENT
  let reconnectCount = 0;
  let lastQuality: string | undefined;

  // === CONNECTION STABILITY MONITORING ===

  // The last-resort session cap, so no call runs on forever (session-failsafe.ts).
  const cancelFailsafe = armSessionFailsafe(room, {
    jobId,
    running: () => !shutdown,
    emitClose: () => closeEvent.emit('close', false),
    endRoom: async () =>
      endRoomWithAgent(room, { jobId, roomName: info.job.room?.name, ...ending }, log),
    log,
  });

  // Track disconnection
  room.on(RoomEvent.Disconnected, () => {
    if (!shutdown) {
      log('Room disconnected', { jobId, reconnectCount });
      cancelFailsafe();
      closeEvent.emit('close', false);
    }
  });

  // Detect when all remote participants leave — prevents zombie sessions
  // When the user disconnects, Room.Disconnected does NOT fire (the agent is still connected).
  // A dropped connection gets a grace period to rejoin; a hang-up doesn't (empty-room-grace.ts).
  let emptyRoomTimer: ReturnType<typeof setTimeout> | null = null;

  room.on(RoomEvent.ParticipantDisconnected, (participant) => {
    const remaining = room.remoteParticipants?.size ?? 0;
    const graceMs = emptyRoomGraceMs(participant?.disconnectReason);
    log('👋 Participant left', {
      jobId,
      participant: participant?.identity,
      remainingParticipants: remaining,
      disconnectReason: participant?.disconnectReason,
    });

    if (remaining === 0 && !shutdown) {
      log('🕐 Room empty, starting grace period', { jobId, graceMs });
      emptyRoomTimer = setTimeout(() => {
        const currentRemaining = room.remoteParticipants?.size ?? 0;
        if (currentRemaining === 0 && !shutdown) {
          log('🚪 Room still empty after grace period, closing session', { jobId });
          cancelFailsafe();
          closeEvent.emit('close', true, 'all_participants_left');
        }
      }, graceMs);
    }
  });

  // Cancel empty room timer if someone rejoins
  room.on(RoomEvent.ParticipantConnected, () => {
    if (emptyRoomTimer) {
      log('👤 Participant rejoined, cancelling empty room timer', { jobId });
      clearTimeout(emptyRoomTimer);
      emptyRoomTimer = null;
    }
  });

  // Track reconnection attempts - critical for debugging drops
  room.on(RoomEvent.Reconnecting, () => {
    reconnectCount++;
    log('🔄 Room reconnecting', { jobId, attempt: reconnectCount });
  });

  room.on(RoomEvent.Reconnected, () => {
    log('✅ Room reconnected', { jobId, totalReconnects: reconnectCount });
  });

  // Track connection quality changes - early warning for drops
  room.on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
    const qualityStr = String(quality);
    if (qualityStr !== lastQuality) {
      lastQuality = qualityStr;
      if (qualityStr === 'poor' || qualityStr === 'lost') {
        log('⚠️ Connection quality degraded', {
          jobId,
          quality: qualityStr,
          participant: participant?.identity,
        });
      }
    }
  });

  // Track audio subscription failures - can cause mic drops
  room.on(RoomEvent.TrackSubscriptionFailed, (trackSid, participant, reason) => {
    log('❌ Track subscription failed', {
      jobId,
      trackSid,
      participant: participant?.identity,
      reason,
    });
  });

  // Track mute state changes - helps debug audio issues
  room.on(RoomEvent.TrackMuted, (publication, participant) => {
    if (publication.kind === TrackKind.KIND_AUDIO) {
      log('🔇 Audio track muted', {
        jobId,
        participant: participant?.identity,
        trackSid: publication.sid,
      });
    }
  });

  room.on(RoomEvent.TrackUnmuted, (publication, participant) => {
    if (publication.kind === TrackKind.KIND_AUDIO) {
      log('🔊 Audio track unmuted', {
        jobId,
        participant: participant?.identity,
        trackSid: publication.sid,
      });
    }
  });

  const onConnect = () => {
    connected = true;
    ttfw.agentJoined();
    pipelineSpanStitcher.markLivekitIngest(jobId);
    log('Room connected', { jobId });
  };

  const onShutdown = (reason: string) => {
    shutdown = true;
    ending.liveKitEnded ||= reason === LIVEKIT_TERMINATION;
    log('Shutdown requested', { jobId, reason });
    closeEvent.emit('close', true, reason);
  };

  const proc = new JobProcess();
  const runningJobInfo = {
    acceptArguments: info.acceptArgs,
    job: info.job,
    url: info.url,
    token: info.token,
    workerId: _workerId,
  } as unknown as import('@livekit/agents').RunningJobInfo;

  const ctx = new JobContext(
    proc,
    runningJobInfo,
    room,
    onConnect,
    onShutdown,
    new InProcessInferenceExecutor()
  );

  runningContexts.set(jobId, ctx);
  try {
    const unconnectedTimeout = setTimeout(() => {
      if (!connected && !shutdown) {
        log('WARNING: Room not connected after 10s', { jobId });
      }
    }, 10000);

    await pipelineSpanStitcher.runWithCall(jobId, () =>
      runWithJobContextAsync(ctx, async () => {
        try {
          await runFullVoiceAgentEntry(ctx);
        } catch (sessionError) {
          log('Session error', { jobId, error: String(sessionError) });
          ending.sessionFailed = true;
          throw sessionError;
        } finally {
          clearTimeout(unconnectedTimeout);
        }
      })
    );

    // Wait for graceful close
    await new Promise<void>((resolve) => {
      if (!ctx.room.isConnected) {
        resolve();
        return;
      }
      const timeout = setTimeout(() => resolve(), 30000);
      closeEvent.once('close', () => {
        clearTimeout(timeout);
        resolve();
      });
    });

    completedJobs++;
    activeJobs--;
    activeJobIds.delete(jobId);
    try {
      onJobLifecycle?.(jobId, 'completed');
    } catch {
      /* non-critical */
    }
    log('Job completed', {
      jobId,
      durationMs: Date.now() - startTime,
      success: true,
    });
  } catch (error) {
    failedJobs++;
    activeJobs--;
    activeJobIds.delete(jobId);
    try {
      onJobLifecycle?.(jobId, 'failed');
    } catch {
      /* non-critical */
    }
    log('Job failed', {
      jobId,
      durationMs: Date.now() - startTime,
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  } finally {
    finishLoopWatch();
    ttfw.finish();
    pipelineSpanStitcher.endCall(jobId);
    runningContexts.delete(jobId);
    cancelFailsafe();
    if (emptyRoomTimer) clearTimeout(emptyRoomTimer);
    // ROOM_ENDS_WITH_AGENT, while the agent still sees who is in the room.
    await endRoomWithAgent(ctx.room, { jobId, roomName: info.job.room?.name, ...ending }, log);
    try {
      if (ctx.room.isConnected) {
        await ctx.room.disconnect();
      }
    } catch {
      // Ignore disconnect errors
    }
    await finishMemoryTrace(); // after cleanup: what the call never let go
  }
}
