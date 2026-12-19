/**
 * Unified Voice Tool Runtime: barge-in AbortSignal, write idempotency,
 * emotion-aware spoken presence, progressive execution, and domain circuits.
 * @module tools/execution/voice-tool-runtime
 */

import { createLogger } from '../../utils/safe-logger.js';
import { circuitBreaker } from './circuit-breaker.js';
import { executeWithProgressiveFeedback } from './progressive-executor.js';
import type { ToolExecutionContext as PresenceCtx } from './semantic-tool-presence.js';
import { toolCache } from './tool-cache.js';
import {
  buildFallbackOutcome,
  finishSlowCompletion,
  isMutatingTool,
  normalizeEmotion,
  safeArgsKey,
  sanitizeToolOutput,
  scopedCacheKey,
  selectProcessOnlyCue,
  type PresenceCue,
  type VoiceToolRunOutcome,
  type VoiceToolRunRequest,
} from './tool-output-guard.js';
import { getToolTimeoutConfig } from './types.js';

const log = createLogger({ module: 'voice-tool-runtime' });
const DEFAULT_INITIAL_CUE_MS = 800;
const DEFAULT_STILL_HERE_CUE_MS = 3500;
const DEFAULT_IDEMPOTENCY_TTL_MS = 5 * 60 * 1000;
const DEFAULT_MAX_OUTPUT_CHARS = 12_000;
const MAX_SESSIONS = 256;
const MAX_ENTRIES = 64;
interface VoiceToolRuntimeOptions {
  initialCueMs?: number;
  stillHereCueMs?: number;
  idempotencyTtlMs?: number;
}
interface VoiceToolRuntime {
  execute: (request: VoiceToolRunRequest) => Promise<VoiceToolRunOutcome>;
  clearSession: (sessionId: string) => void;
}
export type { PresenceCue };
interface IdemRecord {
  status: 'in_flight' | 'done';
  ts: number;
  result?: unknown;
  promise?: Promise<VoiceToolRunOutcome>;
}
interface RunCfg {
  initialCueMs: number;
  stillHereCueMs: number;
  maxChars: number;
  startTime: number;
  cacheKey: string | null;
  presenceCtx: PresenceCtx;
}
const abortedOutcome = (durationMs: number): VoiceToolRunOutcome => ({
  success: false,
  error: 'Tool execution cancelled due to barge-in',
  durationMs,
  aborted: true,
});

function emitCue(
  stage: 'initial' | 'still_here',
  cfg: RunCfg,
  cb: (cue: PresenceCue) => void
): void {
  const isInit = stage === 'initial';
  const elapsed = Math.max(
    isInit ? cfg.initialCueMs : cfg.stillHereCueMs,
    Date.now() - cfg.startTime
  );
  try {
    cb({
      text: selectProcessOnlyCue(isInit ? 'initial' : 'stillHere', cfg.presenceCtx, elapsed),
      stage,
    });
  } catch {
    // Presence cue callbacks are best-effort and must never fail tool execution
  }
}

function finalizeSuccess(
  req: VoiceToolRunRequest,
  cfg: RunCfg,
  raw: unknown,
  emittedInitial: boolean,
  cacheable: boolean,
  usedFallback?: boolean
): VoiceToolRunOutcome {
  const durationMs = Date.now() - cfg.startTime;
  const result = sanitizeToolOutput(raw, cfg.maxChars);
  if (req.domain && !usedFallback) {
    circuitBreaker.recordLatency(req.domain, durationMs);
    circuitBreaker.recordSuccess(req.domain);
    if (cacheable && cfg.cacheKey) toolCache.set(req.toolName, cfg.cacheKey, result, req.domain);
  }
  const timingContext = finishSlowCompletion(
    req.toolName,
    durationMs,
    cfg.initialCueMs,
    emittedInitial,
    cfg.presenceCtx,
    req.onPresenceCue
  );
  return {
    success: true,
    result,
    durationMs,
    fromFallback: usedFallback || undefined,
    timingContext,
  };
}

async function runCore(
  req: VoiceToolRunRequest,
  mutating: boolean,
  cfg: RunCfg
): Promise<VoiceToolRunOutcome> {
  const { toolName, domain, signal, onPresenceCue, hardTimeoutMs, executor } = req;
  let emittedInitial = false;

  if (!mutating) {
    const onFb = onPresenceCue
      ? (_p: string, type: string): void => {
          if (type === 'acknowledgment') {
            emittedInitial = true;
            emitCue('initial', cfg, onPresenceCue);
          } else if (type === 'update') {
            emitCue('still_here', cfg, onPresenceCue);
          }
        }
      : undefined;
    const hardTimeout =
      hardTimeoutMs ?? Math.max(getToolTimeoutConfig(toolName).hardTimeout, 10_000);
    const prog = await executeWithProgressiveFeedback(toolName, executor, onFb, {
      acknowledgmentAt: cfg.initialCueMs,
      updateAt: cfg.stillHereCueMs,
      hardTimeout,
      signal,
      disableGlobalCache: true,
    });
    const durationMs = Date.now() - cfg.startTime;
    if (prog.aborted) return abortedOutcome(durationMs);
    if (prog.success) {
      return finalizeSuccess(req, cfg, prog.data, emittedInitial, true, prog.usedFallback);
    }
    if (domain) circuitBreaker.recordFailure(domain);
    const err = prog.error || 'Tool failed';
    return buildFallbackOutcome(req, cfg.cacheKey, durationMs, cfg.maxChars, err);
  }

  const timers = onPresenceCue
    ? [
        setTimeout(() => {
          emittedInitial = true;
          emitCue('initial', cfg, onPresenceCue);
        }, cfg.initialCueMs),
        setTimeout(() => emitCue('still_here', cfg, onPresenceCue), cfg.stillHereCueMs),
      ]
    : [];
  try {
    return finalizeSuccess(req, cfg, await executor(), emittedInitial, false);
  } catch (err) {
    const durationMs = Date.now() - cfg.startTime;
    if (domain) circuitBreaker.recordFailure(domain);
    log.warn({ toolName, domain, durationMs }, 'Mutating tool execution failed');
    return { success: false, error: String(err), durationMs };
  } finally {
    timers.forEach((t) => clearTimeout(t));
  }
}

/** Create a unified voice tool runtime instance. */
export function createVoiceToolRuntime(options: VoiceToolRuntimeOptions = {}): VoiceToolRuntime {
  const initialCueMs = options.initialCueMs ?? DEFAULT_INITIAL_CUE_MS;
  const stillHereCueMs = options.stillHereCueMs ?? DEFAULT_STILL_HERE_CUE_MS;
  const idemTtlMs = options.idempotencyTtlMs ?? DEFAULT_IDEMPOTENCY_TTL_MS;
  const stores = new Map<string, Map<string, IdemRecord>>();

  const getStore = (sessionId: string): Map<string, IdemRecord> => {
    let store = stores.get(sessionId);
    if (!store) {
      if (stores.size >= MAX_SESSIONS) stores.delete(stores.keys().next().value as string);
      store = new Map<string, IdemRecord>();
      stores.set(sessionId, store);
    }
    return store;
  };

  const execute = async (req: VoiceToolRunRequest): Promise<VoiceToolRunOutcome> => {
    const startTime = Date.now();
    const maxChars = req.maxOutputChars ?? DEFAULT_MAX_OUTPUT_CHARS;
    if (req.signal?.aborted) return abortedOutcome(0);
    const argsKey = safeArgsKey(req.args);
    const cacheKey = scopedCacheKey(req.sessionId, req.args);
    if (req.domain && (circuitBreaker.shouldSkip(req.domain) || req.isExternalHealthy === false)) {
      const msg = `Service '${req.domain}' is unavailable`;
      return buildFallbackOutcome(req, cacheKey, Date.now() - startTime, maxChars, msg, true);
    }

    const mutating = isMutatingTool(req.toolName);
    const useIdem = Boolean(
      req.sessionId && req.sessionId !== 'unknown' && (mutating || req.idempotencyKey)
    );
    const idemKey = req.idempotencyKey
      ? `k:${req.idempotencyKey}`
      : `fp:${req.toolName.toLowerCase()}:${argsKey}`;
    if (useIdem) {
      const store = getStore(req.sessionId);
      const existing = store.get(idemKey);
      if (existing?.status === 'done' && Date.now() - existing.ts <= idemTtlMs) {
        return { success: true, result: existing.result, durationMs: 0, deduplicated: true };
      }
      if (existing?.status === 'in_flight' && existing.promise) {
        return { ...(await existing.promise), deduplicated: true };
      }
      store.delete(idemKey);
    }

    const presenceCtx: PresenceCtx = {
      toolName: req.toolName,
      sessionId: req.sessionId,
      userId: req.userId ?? '',
      personaId: req.personaId ?? 'ferni',
      startTime,
      userEmotion: normalizeEmotion(req.callerEmotion),
    };
    const cfg: RunCfg = {
      initialCueMs,
      stillHereCueMs,
      maxChars,
      startTime,
      cacheKey,
      presenceCtx,
    };
    const promise = runCore(req, mutating, cfg);
    if (!useIdem) return promise;

    const store = getStore(req.sessionId);
    if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value as string);
    store.set(idemKey, { status: 'in_flight', ts: Date.now(), promise });
    try {
      const outcome = await promise;
      if (outcome.success) {
        store.set(idemKey, { status: 'done', ts: Date.now(), result: outcome.result });
      } else {
        store.delete(idemKey);
      }
      return outcome;
    } catch (err) {
      store.delete(idemKey);
      throw err;
    }
  };

  return { execute, clearSession: (sessionId: string) => stores.delete(sessionId) };
}
