/**
 * GCE LiveKit Connection — WebSocket registration, job assignment, and keepalive.
 * @module agents/gce/livekit-connection
 */
import { randomUUID } from 'node:crypto';
import { hostname as osHostname } from 'node:os';

import {
  JobStatus,
  JobType,
  ParticipantInfo_State,
  ParticipantPermission,
  ServerMessage,
  WorkerMessage,
  WorkerStatus,
  type Job,
} from '@livekit/protocol';
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import { WebSocket } from 'ws';

import {
  markLivekitConnected,
  markLivekitDisconnected,
  signalWorkerAcceptingJobs,
} from '../shared/worker-readiness.js';
import { createProcessCpuLoadSampler, markFullForRecycle, workerIsFull } from './cpu-load.js';
import { LIVEKIT_TERMINATION, setWorkerId, type JobInfo } from './job-executor.js';
import * as jobRunner from './job-runner.js';

export type LogFn = (msg: string, data?: Record<string, unknown>) => void;

export interface LiveKitConfig {
  url: string;
  apiKey: string;
  apiSecret: string;
  agentName: string;
  /** Optional unique per-process worker identifier (auto-generated if omitted). */
  workerId?: string;
}

export interface CleanupStaleWorkersOptions {
  env?: Readonly<Record<string, string | undefined>>;
  hostname?: string;
  pid?: number;
  isProcessAlive?: (pid: number) => boolean;
  isWorkerAlive?: (worker: {
    identity: string;
    workerId?: string;
    hostname?: string;
    pid?: number;
  }) => Promise<boolean | undefined> | boolean | undefined;
  roomService?: Pick<RoomServiceClient, 'listRooms' | 'listParticipants' | 'removeParticipant'>;
}

interface ParticipantWorkerMeta {
  hostname?: string;
  pid?: number;
  workerId?: string;
}

interface PendingJob {
  job: Job;
  acceptArgs: { name: string; identity: string; metadata: string };
  timestamp: number;
}

interface WebSocketHandlers {
  onOpen: () => void;
  onPong: () => void;
  onMessage: (data: Buffer) => void;
  onClose: (code: number) => void;
  onError: (error: Error) => void;
}

const MAX_RECONNECT_ATTEMPTS = 10;
const PING_INTERVAL_MS = 15_000;
const PONG_TIMEOUT_MS = 30_000;
const PENDING_JOB_TTL_MS = 60_000;

let ws: WebSocket | null = null;
let reconnectAttempts = 0;
let pingInterval: ReturnType<typeof setInterval> | null = null;
let lastPongTime = Date.now();
let isShuttingDown = false;
let reconnectScheduled = false;
const pendingJobs = new Map<string, PendingJob>();
let pendingJobsCleanupInterval: ReturnType<typeof setInterval> | null = null;
let pendingJobsCleanupStarting = false;
let statusUpdateInterval: ReturnType<typeof setInterval> | null = null;
let currentHandlers: WebSocketHandlers | null = null;
let _config: LiveKitConfig;
let _log: LogFn;

function resolveHostname(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const fromEnv = env.HOSTNAME?.trim();
  if (fromEnv) return fromEnv;
  try {
    return osHostname().trim() || 'local';
  } catch {
    return 'local';
  }
}

function sanitizeIdSegment(value: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '');
  return (cleaned || 'local').slice(0, 32);
}

/** Generates a unique per-process worker ID (hostname + PID + UUID suffix) so PID-1 containers never collide. */
export function createWorkerId(options?: {
  hostname?: string;
  pid?: number;
  suffix?: string;
}): string {
  const host = sanitizeIdSegment(options?.hostname ?? resolveHostname());
  const pid = options?.pid ?? process.pid;
  const suffix = sanitizeIdSegment(options?.suffix ?? randomUUID().replace(/-/g, '').slice(0, 12));
  return `${host}-${pid}-${suffix}`;
}

/** Opt-in check for single-host stale worker cleanup (default: disabled for multi-replica safety). */
export function isStaleWorkerCleanupEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env
): boolean {
  const raw = env.CLEANUP_STALE_WORKERS?.trim().toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'on';
}

/** Returns false only when the OS confirms ESRCH (no such local process); fails safe to true. */
export function isLocalProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

let _workerHostname = resolveHostname();
let _workerInstanceId = createWorkerId({ hostname: _workerHostname });

/** Unique per-process worker ID used in LiveKit participant identities and metadata. */
export function getWorkerInstanceId(): string {
  return _workerInstanceId;
}

/** Full LiveKit participant identity for this worker instance. */
export function getAgentParticipantIdentity(): string {
  return `${_config?.agentName || 'voice-agent'}-${_workerInstanceId}`;
}

function buildAcceptArgs(): PendingJob['acceptArgs'] {
  return {
    name: _config.agentName,
    identity: getAgentParticipantIdentity(),
    metadata: JSON.stringify({
      singleProcess: true,
      hostname: _workerHostname,
      pid: process.pid,
      workerId: _workerInstanceId,
    }),
  };
}

// CPU LOAD: real process CPU against the container quota (os.loadavg() reads 0 in LiveKit Cloud).
const cpuLoadSampler = createProcessCpuLoadSampler();
let lastCpuLoad = 0;
const getCpuLoad = (): number => lastCpuLoad;

/** UpdateWorkerStatus with this load and running job count; full at cap or load threshold. */
function sendWorkerStatus(
  load: number,
  label: string
): { activeJobs: number; load: number; full: boolean } {
  const activeJobs = jobRunner.activeJobCount();
  const full = isShuttingDown || workerIsFull(activeJobs, load);
  const status = full ? WorkerStatus.WS_FULL : WorkerStatus.WS_AVAILABLE;
  safeSend(
    new WorkerMessage({
      message: { case: 'updateWorker', value: { load, status, jobCount: activeJobs } },
    }).toBinary(),
    label
  );
  return { activeJobs, load, full };
}

function safeSend(data: Uint8Array, context?: string): boolean {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    _log('WebSocket not ready for send', {
      readyState: ws ? ws.readyState : 'null',
      context: context || 'unknown',
    });
    return false;
  }
  try {
    ws.send(data);
    return true;
  } catch (error) {
    _log('WebSocket send failed', { error: String(error), context: context || 'unknown' });
    return false;
  }
}

function startPingKeepalive(): void {
  if (pingInterval) clearInterval(pingInterval);
  lastPongTime = Date.now();
  pingInterval = setInterval(() => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (Date.now() - lastPongTime > PONG_TIMEOUT_MS) {
      _log('WebSocket appears dead, reconnecting...');
      markLivekitDisconnected();
      ws.terminate();
      scheduleReconnect();
      return;
    }
    try {
      ws.ping();
    } catch (error) {
      _log('Ping failed', { error: String(error) });
    }
  }, PING_INTERVAL_MS);
  pingInterval.unref();
}

export function stopPingKeepalive(): void {
  if (!pingInterval) return;
  clearInterval(pingInterval);
  pingInterval = null;
}

function startPendingJobsCleanup(): void {
  if (pendingJobsCleanupInterval || pendingJobsCleanupStarting) return;
  pendingJobsCleanupStarting = true;
  pendingJobsCleanupInterval = setInterval(() => {
    const now = Date.now();
    let cleaned = 0;
    for (const [jobId, pending] of pendingJobs) {
      if (now - pending.timestamp > PENDING_JOB_TTL_MS) {
        pendingJobs.delete(jobId);
        cleaned++;
        _log('Cleaned up stale pending job', { jobId, ageMs: now - pending.timestamp });
      }
    }
    if (cleaned > 0)
      _log('Pending jobs cleanup complete', { cleaned, remaining: pendingJobs.size });
  }, 30_000);
  pendingJobsCleanupInterval.unref();
  pendingJobsCleanupStarting = false;
}

export function stopPendingJobsCleanup(): void {
  if (!pendingJobsCleanupInterval) return;
  clearInterval(pendingJobsCleanupInterval);
  pendingJobsCleanupInterval = null;
}

async function handleServerMessage(msg: ServerMessage): Promise<void> {
  const { message } = msg;
  if (!message) return;

  switch (message.case) {
    case 'register': {
      const workerId = message.value.workerId || _workerInstanceId;
      setWorkerId(workerId);
      _log('Worker registered', { workerId, instanceId: getAgentParticipantIdentity() });
      sendWorkerStatus(0, 'worker-status-available');
      signalWorkerAcceptingJobs();
      _log('Worker ready to accept jobs');

      const activeIds = jobRunner.activeJobIds();
      if (activeIds.length > 0) {
        safeSend(
          new WorkerMessage({
            message: { case: 'migrateJob', value: { jobIds: activeIds } },
          }).toBinary(),
          'migrate-jobs'
        );
        _log('Migrated active jobs after reconnect', { jobIds: activeIds });
      }

      const statusMap: Record<string, JobStatus> = {
        started: JobStatus.JS_RUNNING,
        completed: JobStatus.JS_SUCCESS,
        failed: JobStatus.JS_FAILED,
      };
      jobRunner.setJobLifecycleListener((jobId, event) => {
        if (ws?.readyState !== WebSocket.OPEN) return;
        const jobStatus = statusMap[event];
        if (jobStatus !== undefined) {
          safeSend(
            new WorkerMessage({
              message: { case: 'updateJob', value: { jobId, status: jobStatus } },
            }).toBinary(),
            `job-status-${event}`
          );
        }
        const status = sendWorkerStatus(getCpuLoad(), `worker-status-after-${event}`);
        _log(`Job lifecycle: ${event}`, { jobId, ...status });
      });

      startPendingJobsCleanup();
      if (statusUpdateInterval) clearInterval(statusUpdateInterval);
      statusUpdateInterval = setInterval(() => {
        if (ws?.readyState === WebSocket.OPEN)
          sendWorkerStatus((lastCpuLoad = jobRunner.workerLoad(cpuLoadSampler.sample())), 'status');
      }, 2500);
      statusUpdateInterval.unref();
      break;
    }

    case 'availability': {
      const { job } = message.value;
      if (!job) return;
      _log('Job availability request', {
        jobId: job.id,
        roomName: job.room?.name || 'unknown',
        activeJobs: jobRunner.activeJobCount(),
        instanceId: getAgentParticipantIdentity(),
        hostname: _workerHostname,
      });

      if (isShuttingDown || workerIsFull(jobRunner.activeJobCount(), getCpuLoad())) {
        safeSend(
          new WorkerMessage({
            message: { case: 'availability', value: { jobId: job.id, available: false } },
          }).toBinary(),
          'availability-reject-full'
        );
        _log('Rejected availability — at max capacity', {
          jobId: job.id,
          activeJobs: jobRunner.activeJobCount(),
        });
        return;
      }

      const acceptArgs = buildAcceptArgs();
      pendingJobs.set(job.id, { job, acceptArgs, timestamp: Date.now() });
      const response = new WorkerMessage({
        message: {
          case: 'availability',
          value: {
            jobId: job.id,
            available: true,
            participantIdentity: acceptArgs.identity,
            participantName: acceptArgs.name,
            participantMetadata: acceptArgs.metadata,
          },
        },
      });
      const responseBinary = response.toBinary();
      const sent = safeSend(responseBinary, 'availability-response');
      _log('Availability response sent', {
        jobId: job.id,
        sent,
        binaryLength: responseBinary.length,
        wsState: ws?.readyState,
        responseJson: JSON.stringify(response.toJson()),
      });
      break;
    }

    case 'assignment': {
      const assignment = message.value;
      const jobId = assignment.job?.id;
      _log('Job assignment received', {
        jobId,
        roomName: assignment.job?.room?.name || 'unknown',
        instanceId: getAgentParticipantIdentity(),
        hostname: _workerHostname,
      });
      if (!jobId || !assignment.job) {
        _log('Invalid assignment - no job');
        return;
      }
      const pending = pendingJobs.get(jobId);
      pendingJobs.delete(jobId);
      const jobInfo: JobInfo = {
        job: assignment.job,
        url: assignment.url || _config.url,
        token: assignment.token || '',
        acceptArgs: pending?.acceptArgs || buildAcceptArgs(),
      };
      jobRunner.runJob(jobInfo, _log).catch((error) => {
        _log('Job execution failed', { jobId, error: String(error) });
      });
      break;
    }

    case 'termination': {
      const { jobId } = message.value;
      _log('Job termination received', {
        jobId,
        instanceId: getAgentParticipantIdentity(),
        hostname: _workerHostname,
        timestamp: new Date().toISOString(),
      });
      if (!jobRunner.terminateJob(jobId, LIVEKIT_TERMINATION))
        _log('Terminated job is not running here', { jobId });
      break;
    }

    default:
      _log('Unknown message type', { case: message.case });
  }
}

function scheduleReconnect(): void {
  // Don't reconnect during shutdown - avoids native mutex crash.
  if (isShuttingDown) {
    _log('Skipping reconnect - shutdown in progress');
    return;
  }
  // Guard against double-reconnect when keepalive timeout and onClose fire together.
  if (reconnectScheduled) {
    _log('Reconnect already scheduled, skipping duplicate');
    return;
  }
  reconnectScheduled = true;
  if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
    _log('Max reconnect attempts reached, exiting');
    process.exit(1);
  }
  const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), 30000);
  reconnectAttempts++;
  _log('Scheduling reconnect', { attempt: reconnectAttempts, delayMs: delay });
  setTimeout(() => {
    reconnectScheduled = false;
    if (isShuttingDown) {
      _log('Aborting scheduled reconnect - shutdown in progress');
      return;
    }
    void connectToLiveKit().catch(_log);
  }, delay);
}

function removeWebSocketHandlers(): void {
  if (!ws || !currentHandlers) return;
  ws.off('open', currentHandlers.onOpen);
  ws.off('pong', currentHandlers.onPong);
  ws.off('message', currentHandlers.onMessage);
  ws.off('close', currentHandlers.onClose);
  ws.off('error', currentHandlers.onError);
  currentHandlers = null;
}

function parseParticipantWorkerMeta(metadata: string | undefined): ParticipantWorkerMeta | null {
  if (!metadata) return null;
  try {
    const parsed: unknown = JSON.parse(metadata);
    if (!parsed || typeof parsed !== 'object') return null;
    const rec = parsed as Record<string, unknown>;
    const pid =
      typeof rec.pid === 'number' && Number.isInteger(rec.pid) && rec.pid > 0 ? rec.pid : undefined;
    return {
      hostname: typeof rec.hostname === 'string' && rec.hostname ? rec.hostname : undefined,
      pid,
      workerId: typeof rec.workerId === 'string' && rec.workerId ? rec.workerId : undefined,
    };
  } catch {
    return null;
  }
}

async function getStaleReason(
  participant: { identity?: string; metadata?: string; state?: ParticipantInfo_State },
  ctx: {
    agentPrefix: string;
    selfIdentity: string;
    selfWorkerId: string;
    currentHostname: string;
    currentPid: number;
    isProcessAlive: (pid: number) => boolean;
    isWorkerAlive?: CleanupStaleWorkersOptions['isWorkerAlive'];
  }
): Promise<string | null> {
  const identity = participant.identity || '';
  if (!identity.startsWith(ctx.agentPrefix) || identity === ctx.selfIdentity) return null;
  const meta = parseParticipantWorkerMeta(participant.metadata);
  if (meta?.workerId === ctx.selfWorkerId) return null;

  if (ctx.isWorkerAlive) {
    const alive = await ctx.isWorkerAlive({
      identity,
      workerId: meta?.workerId,
      hostname: meta?.hostname,
      pid: meta?.pid,
    });
    if (alive === true) return null;
    if (alive === false) return 'expired_lease';
  }
  if (participant.state === ParticipantInfo_State.DISCONNECTED) return 'participant_disconnected';
  if (
    meta?.hostname &&
    meta.hostname === ctx.currentHostname &&
    meta.pid !== undefined &&
    meta.pid !== ctx.currentPid &&
    !ctx.isProcessAlive(meta.pid)
  ) {
    return 'dead_local_process';
  }
  return null;
}

/**
 * Opt-in cleanup for demonstrably dead/stale agent participants (single-host dev mode).
 * Disabled by default (`CLEANUP_STALE_WORKERS` unset/false) so multi-replica scale-out
 * and rolling deploys never evict active calls on sibling replicas.
 */
export async function cleanupStaleWorkers(options: CleanupStaleWorkersOptions = {}): Promise<void> {
  const env = options.env ?? process.env;
  if (!isStaleWorkerCleanupEnabled(env)) {
    _log?.('Skipping stale worker cleanup (CLEANUP_STALE_WORKERS not enabled)', {
      workerId: _workerInstanceId,
    });
    return;
  }

  const roomService =
    options.roomService ??
    new RoomServiceClient(
      _config.url.replace('wss://', 'https://').replace('ws://', 'http://'),
      _config.apiKey,
      _config.apiSecret
    );
  const ctx = {
    agentPrefix: `${_config.agentName}-`,
    selfIdentity: getAgentParticipantIdentity(),
    selfWorkerId: _workerInstanceId,
    currentHostname: options.hostname ?? (options.env?.HOSTNAME?.trim() || _workerHostname),
    currentPid: options.pid ?? process.pid,
    isProcessAlive: options.isProcessAlive ?? isLocalProcessAlive,
    isWorkerAlive: options.isWorkerAlive,
  };

  try {
    const rooms = await roomService.listRooms();
    for (const room of rooms) {
      if (!room.name) continue;
      const participants = await roomService.listParticipants(room.name);
      for (const participant of participants) {
        const identity = participant.identity || '';
        const staleReason = await getStaleReason(participant, ctx);
        if (!staleReason) continue;

        _log('Removing demonstrably stale agent participant', {
          room: room.name,
          identity,
          reason: staleReason,
          workerId: _workerInstanceId,
        });
        try {
          await roomService.removeParticipant(room.name, identity);
          _log('Stale participant removed', { room: room.name, identity, reason: staleReason });
        } catch (removeErr) {
          _log('Could not remove stale participant (may have already left)', {
            room: room.name,
            identity,
            error: String(removeErr),
          });
        }
      }
    }
  } catch (error) {
    _log('Stale worker cleanup failed (non-blocking)', { error: String(error) });
  }
}

/** Connect to LiveKit server via WebSocket. */
export async function connectToLiveKit(): Promise<void> {
  if (ws) {
    try {
      ws.terminate();
    } catch {
      // ignore — may already be closed
    }
  }
  removeWebSocketHandlers();

  const token = new AccessToken(_config.apiKey, _config.apiSecret);
  token.addGrant({ agent: true });
  const jwt = await token.toJwt();

  const baseUrl = new URL(_config.url);
  baseUrl.protocol = baseUrl.protocol.replace('http', 'ws');
  const url = new URL(`${baseUrl.toString()}agent`);
  _log('Connecting to LiveKit', { url: url.toString() });

  return new Promise((resolve, reject) => {
    ws = new WebSocket(url.toString(), { headers: { authorization: `Bearer ${jwt}` } });
    currentHandlers = {
      onOpen: () => {
        _log('Connected to LiveKit server');
        reconnectAttempts = 0;
        markLivekitConnected();
        startPingKeepalive();
        const registerMsg = new WorkerMessage({
          message: {
            case: 'register',
            value: {
              type: JobType.JT_ROOM,
              version: '0.1.0',
              agentName: _config.agentName,
              allowedPermissions: new ParticipantPermission({
                canPublish: true,
                canSubscribe: true,
                canPublishData: true,
                canUpdateMetadata: true,
                hidden: false,
                agent: true,
              }),
            },
          },
        });
        safeSend(registerMsg.toBinary(), 'register');
        resolve();
      },
      onPong: () => {
        lastPongTime = Date.now();
      },
      onMessage: (data: Buffer) => {
        void (async () => {
          try {
            const msg = new ServerMessage();
            msg.fromBinary(new Uint8Array(data));
            await handleServerMessage(msg);
          } catch (error) {
            _log('Error handling message', { error: String(error) });
          }
        })();
      },
      onClose: (code: number) => {
        _log('WebSocket closed', { code });
        markLivekitDisconnected();
        stopPingKeepalive();
        scheduleReconnect();
      },
      onError: (error: Error) => {
        _log('WebSocket error', { error: error.message });
        reject(error);
      },
    };
    ws.on('open', currentHandlers.onOpen);
    ws.on('pong', currentHandlers.onPong);
    ws.on('message', currentHandlers.onMessage);
    ws.on('close', currentHandlers.onClose);
    ws.on('error', currentHandlers.onError);
  });
}

/** Prepare for shutdown - prevents reconnect attempts (call before closeConnection). */
export function prepareForShutdown(): void {
  isShuttingDown = true;
  _log('LiveKit connection prepared for shutdown - reconnect disabled');
}

/** WORKER_RECYCLE (worker-recycle.ts): no new jobs from now on; reconnects stay on for the calls. */
export function drainForRecycle(): void {
  markFullForRecycle();
  if (ws?.readyState === WebSocket.OPEN) sendWorkerStatus(lastCpuLoad, 'worker-status-draining');
}

/** Jobs accepted (availability) whose assignment hasn't arrived yet. */
export const pendingJobCount = (): number => pendingJobs.size;

/** Close the WebSocket connection gracefully. */
export function closeConnection(): void {
  isShuttingDown = true;
  if (statusUpdateInterval) {
    clearInterval(statusUpdateInterval);
    statusUpdateInterval = null;
  }
  stopPendingJobsCleanup();
  stopPingKeepalive();
  removeWebSocketHandlers();
  try {
    ws?.close();
  } catch {
    // Ignore close errors
  }
}

/** Initialize the LiveKit connection module (must be called before connectToLiveKit). */
export function initLiveKitConnection(config: LiveKitConfig, log: LogFn): void {
  _config = config;
  _log = log;
  isShuttingDown = false;
  _workerHostname = resolveHostname();
  _workerInstanceId = config.workerId || createWorkerId({ hostname: _workerHostname });
}
