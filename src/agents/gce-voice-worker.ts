/**
 * GCE Voice Worker
 *
 * Unified worker for Google Compute Engine deployment.
 * Uses the single-process pattern for optimal GCE performance.
 *
 * Architecture:
 * - Single process handles multiple concurrent sessions
 * - Pre-warmed resources (VAD, TTS connections, persona configs)
 * - Clean orchestrator-based session management
 * - Horizontal scaling via GCE instance group
 *
 * This file has been refactored into focused modules:
 * - gce/warmup.ts - Resource warming
 * - gce/job-executor.ts - Job execution
 * - gce/livekit-connection.ts - WebSocket connection
 *
 * Usage:
 *   node dist/agents/gce-voice-worker.js start
 *   node dist/agents/worker.js start  (backwards compatibility)
 *
 * @module agents/gce-voice-worker
 */

import 'dotenv/config';

import { GCE_WORKER_STARTUP_DELAY_MS, GCE_WORKER_READINESS_DELAY_MS } from '../config/timeouts.js';
import { loadBuildSha } from '../config/build-sha.js';
import { effectiveSettingsLines } from '../config/effective-settings.js';

// ============================================================================
// GLOBAL ERROR HANDLERS (Must be first - prevents process crashes)
// ============================================================================

import { registerGlobalErrorHandlers } from '../utils/safe-fire-and-forget.js';
import { registerInterval } from '../utils/interval-manager.js';
registerGlobalErrorHandlers();

// ============================================================================
// STARTUP LOGGING
// ============================================================================

const _startTime = Date.now();
const log = (msg: string, data?: Record<string, unknown>): void => {
  const dataStr = data ? ` ${JSON.stringify(data)}` : '';
  process.stderr.write(`[${new Date().toISOString()}] [worker] ${msg}${dataStr}\n`);
};

log('🚀 GCE Voice Worker starting', {
  pid: process.pid,
  nodeVersion: process.version,
  env: process.env.NODE_ENV || 'development',
});

// Once per boot, for comparing deployments by hash (no flag: it is cheap observability).
// agent.ts loads it first; this covers starting the worker directly.
loadBuildSha();
for (const line of effectiveSettingsLines()) log(line);

// ============================================================================
// CONFIGURATION
// ============================================================================

const AGENT_NAME = process.env.AGENT_NAME || 'voice-agent';
const LIVEKIT_URL = process.env.LIVEKIT_URL || '';
const LIVEKIT_API_KEY = process.env.LIVEKIT_API_KEY || '';
const LIVEKIT_API_SECRET = process.env.LIVEKIT_API_SECRET || '';

// ============================================================================
// CRITICAL ENV VAR CHECK (Fast-fail before any heavy initialization)
// ============================================================================

/**
 * Critical environment variables required for production operation.
 * Missing any of these will cause the worker to fail immediately with a clear error.
 */
const CRITICAL_ENV_VARS = [
  { name: 'LIVEKIT_URL', value: LIVEKIT_URL, purpose: 'Voice agent connection' },
  { name: 'LIVEKIT_API_KEY', value: LIVEKIT_API_KEY, purpose: 'LiveKit authentication' },
  { name: 'LIVEKIT_API_SECRET', value: LIVEKIT_API_SECRET, purpose: 'LiveKit authentication' },
];

// In production, also require persistence config
if (process.env.NODE_ENV === 'production') {
  CRITICAL_ENV_VARS.push({
    name: 'GOOGLE_CLOUD_PROJECT',
    value: process.env.GOOGLE_CLOUD_PROJECT || '',
    purpose: 'Firestore persistence (required in production)',
  });
}

const missingVars = CRITICAL_ENV_VARS.filter((v) => !v.value);

if (missingVars.length > 0) {
  log('🚨 CRITICAL: Missing required environment variables!');
  log('================================================================================');
  for (const v of missingVars) {
    log(`  ❌ ${v.name} - ${v.purpose}`);
  }
  log('================================================================================');
  log('The worker cannot start without these variables.');
  log('');
  log('To fix: set them with `lk agent update-secrets` (.claude/skills/deploy-agent).');
  log('');
  process.exit(1);
}

// ============================================================================
// PHASE 1: HEALTH SERVER (Immediate)
// ============================================================================

log('Phase 1: Starting health server');

import { startHealthCheckServer } from './shared/health-server.js';
startHealthCheckServer(AGENT_NAME);

// ============================================================================
// PHASE 1.5: START CONTAINER WATCHDOG (Self-monitoring + Auto-cleanup)
// ============================================================================

log('Phase 1.5: Starting container watchdog');

import { startWatchdog, stopWatchdog } from '../services/deployment/container-watchdog.js';
startWatchdog({
  diskWarningPercent: 70,
  diskCriticalPercent: 85,
  diskEmergencyPercent: 95,
  autoCleanupEnabled: true,
  diskCheckIntervalMs: 60_000,
  memoryCheckIntervalMs: 30_000,
  healthReportIntervalMs: 3600_000,
});

log('✅ Container watchdog started');

// Start Ops Orchestrator (unified monitoring & alerting)
import { startOpsOrchestrator } from '../services/ops-orchestrator.js';
startOpsOrchestrator({
  costHourlyWarning: 5,
  costDailyWarning: 50,
  costDailyCritical: 100,
  latencyP99Warning: 2000,
  latencyP99Critical: 5000,
  errorRateWarning: 0.05,
  errorRateCritical: 0.1,
});

log('✅ Ops orchestrator started');

// Start Call Quality Monitor (disconnect patterns, connection success rates)
import { flushBqEvents } from '../services/analytics/bq-events.js';
import { stopBTHTelemetry } from '../services/better-than-human-validation/index.js';
import { startCallQualityMonitor } from '../services/analytics/call-quality-monitor.js';
startCallQualityMonitor({
  connectionSuccessRateWarning: 0.95,
  connectionSuccessRateCritical: 0.9,
  firstResponseTimeWarningMs: 3000,
  firstResponseTimeCriticalMs: 5000,
  disconnectRateWarning: 0.05,
  disconnectRateCritical: 0.1,
  qualityCheckIntervalMs: 60_000,
  alertCooldownMs: 300_000,
  enableSlack: true,
});

log('✅ Call quality monitor started');

// ============================================================================
// PHASE 2: LOAD MODULES
// ============================================================================

log('Phase 2: Loading modules');
const moduleLoadStart = Date.now();

// Import extracted GCE modules
import {
  warmupResources,
  getJobMetrics,
  initLiveKitConnection,
  connectToLiveKit,
  cleanupStaleWorkers,
  closeConnection,
  drainForRecycle,
  pendingJobCount,
  prepareForShutdown,
  stopPingKeepalive,
  stopPendingJobsCleanup,
} from './gce/index.js';

import { getWorkerInstanceId, isStaleWorkerCleanupEnabled } from './gce/livekit-connection.js';
import { markLivekitDisconnected, signalPrewarmComplete } from './shared/worker-readiness.js';
import { setActiveJobsSource } from './shared/worker-status.js';

// Crash analytics, memory event workers, knowledge capture, orphan cleanups.
import { getCrashSummary } from './shared/crash-analytics.js';
import { warmCallPath } from './gce/call-path-warmup.js';
import { startProcessRuntime } from './gce/process-runtime.js';
import {
  activeJobCount,
  drainJobRunner,
  jobExecutorMode,
  startJobRunner,
} from './gce/job-runner.js';
import { drainTimeoutMs } from './gce/drain.js';
import { drainMemoryWork } from './gce/drain-memory-work.js';
import { exitAfterFlush, holdEventLoop } from './gce/exit-worker.js';
import { startWorkerRecycle } from './gce/worker-recycle.js';
import { initializeSdkLogger } from './gce/sdk-logger-options.js';
log('Phase 2.5: Starting async background workers');
const processRuntime = startProcessRuntime(log);

const moduleLoadTime = Date.now() - moduleLoadStart;
log('Modules loaded', { moduleLoadTimeMs: moduleLoadTime });

// Initialize LiveKit SDK logger: JSON lines when deployed, pretty locally.
// LOG_LEVEL=debug for verbose turn monitoring and startup logging.
initializeSdkLogger();

// GET /worker reports the calls running now
setActiveJobsSource(activeJobCount);

// Initialize LiveKit connection module
initLiveKitConnection(
  {
    url: LIVEKIT_URL,
    apiKey: LIVEKIT_API_KEY,
    apiSecret: LIVEKIT_API_SECRET,
    agentName: AGENT_NAME,
  },
  log
);

// ============================================================================
// MAIN STARTUP
// ============================================================================

async function main(): Promise<void> {
  // Phase 3: Warm call resources here, or, with one process per call, start the
  // pool so its children warm them (docs/plans/2026-10-10-process-per-job.md).
  if (jobExecutorMode() === 'process') {
    startJobRunner(log);
  } else {
    log('Phase 3: Warming resources');
    const warmupResult = await warmupResources(log);
    await warmCallPath(log); // what a first call would load mid-reply (call-path-warmup.ts)
    if (warmupResult.durationMs > 15000) {
      log('⚠️ Warmup verification: warmup took >15s - check for broken or slow modules', {
        durationMs: warmupResult.durationMs,
      });
    }
  }

  // Phase 4: Connect to LiveKit (only run stale worker cleanup when explicitly opted in)
  if (isStaleWorkerCleanupEnabled()) {
    log('Phase 4: Cleaning up stale workers and connecting to LiveKit', {
      workerId: getWorkerInstanceId(),
    });
    await cleanupStaleWorkers();
  } else {
    log('Phase 4: Connecting to LiveKit', {
      workerId: getWorkerInstanceId(),
    });
  }
  await connectToLiveKit();

  // Signal that prewarm is complete and worker is ready
  signalPrewarmComplete();
  log('✅ Startup complete - worker ready for jobs');

  // WORKER_RECYCLE: past WORKER_RECYCLE_RSS_MB, take no new calls and exit once they end.
  startWorkerRecycle({
    rssBytes: () => process.memoryUsage.rss(),
    activeJobs: activeJobCount,
    pendingJobs: pendingJobCount,
    jobsRun: () => getJobMetrics().totalJobs,
    drain: drainForRecycle,
    exit: () => void shutdown('WORKER_RECYCLE'),
    log,
  });

  // Diagnostic summary with crash analytics
  registerInterval(
    'gce-worker-diagnostics',
    () => {
      const metrics = getJobMetrics();
      const crashSummary = getCrashSummary();
      log('Diagnostic summary', {
        uptimeMs: Date.now() - _startTime,
        memoryMB: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
        ...metrics,
        activeJobs: activeJobCount(), // the children's calls in process mode
        crashes: crashSummary.totalCrashes,
        activeSessions: crashSummary.activeSessions,
        crashRate: crashSummary.crashRate,
      });
    },
    60000
  );

  const totalStartupTime = Date.now() - _startTime;
  log('✅ GCE Voice Worker ready', {
    totalStartupMs: totalStartupTime,
    moduleLoadMs: moduleLoadTime,
    mode: 'SINGLE_PROCESS',
  });
}

// ============================================================================
// GRACEFUL SHUTDOWN
// ============================================================================

let isShuttingDown = false;

/** Memory work a call left running (drain-memory-work.ts); run it before exit. */
async function drainBatchedMemoryWork(timeoutMs: number): Promise<void> {
  try {
    log('Batched memory work drained', { ...(await drainMemoryWork(timeoutMs)) });
  } catch (error) {
    log('Batched memory drain failed (continuing shutdown)', { error: String(error) });
  }
}

const shutdown = async (signal: string): Promise<void> => {
  if (isShuttingDown) {
    log('Shutdown already in progress, ignoring duplicate signal');
    return;
  }
  isShuttingDown = true;
  holdEventLoop(); // Node must not end the process before step 7 (exit-worker.ts)

  log(`Received ${signal}, shutting down...`, { activeJobs: activeJobCount() });

  // 1. Stop watchdog and health monitor
  try {
    stopWatchdog();
    log('Container watchdog stopped');
  } catch {
    // Ignore
  }

  // 2. Disable reconnects (the native mutex crash) and report full, so LiveKit sends no
  // new jobs; the connection stays open so it doesn't re-dispatch the calls still running.
  prepareForShutdown();

  // 3. Keep the calls alive until they end (drain.ts: 30 min, like LiveKit's SDK), in
  // this process or in the pool's children, then stop the job runner.
  const drain = await drainJobRunner(drainTimeoutMs(), {
    pollMs: GCE_WORKER_STARTUP_DELAY_MS,
    onWait: (activeJobs, waitedMs) => log('Waiting for active jobs...', { activeJobs, waitedMs }),
  });
  log('Drain finished', { ...drain });

  // 4. Now stop the timers and close the connection.
  processRuntime.stop();
  markLivekitDisconnected();
  stopPingKeepalive();
  stopPendingJobsCleanup();
  closeConnection();

  // 6. Run memory work the calls left (deep extraction, knowledge capture: max 10 s; after-call tasks: max 30 s)
  await drainBatchedMemoryWork(10_000);
  // 6b. Send buffered analytics rows (bq-events.ts; nothing when BQ_EVENTS is off), max 5s
  await flushBqEvents(5_000);
  // 6c. Send buffered BTH capability events (nothing when BTH_TELEMETRY_FLUSH is off), max 5s
  await stopBTHTelemetry(5_000);

  const metrics = getJobMetrics();
  log('Shutdown complete', {
    totalJobs: metrics.totalJobs,
    completedJobs: metrics.completedJobs,
    failedJobs: metrics.failedJobs,
  });

  await new Promise<void>((resolve) => {
    setTimeout(resolve, GCE_WORKER_READINESS_DELAY_MS);
  });

  // 7. Exit cleanly, once the logs above are written out
  await exitAfterFlush(0);
};

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

// ============================================================================
// ENTRY POINT
// ============================================================================

main().catch((error) => {
  log('❌ Worker startup failed', { error: String(error) });
  process.exit(1);
});
