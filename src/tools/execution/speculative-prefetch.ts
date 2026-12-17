/**
 * Allowlisted Speculative Read-Only Tool Prefetcher (confidence >= 0.85, 15s TTL).
 * @module tools/execution/speculative-prefetch
 */
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'speculative-prefetch' });
export const SPECULATIVE_PREFETCH_MIN_CONFIDENCE = 0.85;
export const SPECULATIVE_PREFETCH_TTL_MS = 15_000;
const MAX_IN_FLIGHT_GLOBAL = 64;
const MAX_IN_FLIGHT_PER_SESSION = 4;
const DIVERGENCE_MIN_OVERLAP = 0.5;
const SPECULATIVE_PREFETCH_LOOKUPS = new Set([
  'getweatherforecast',
  'getcalendartoday',
  'getcalendarweek',
  'getreminders',
  'gettasks',
  'getduehabits',
  'getcommitments',
  'getpremeetingbriefing',
  'getsleepsummary',
  'getnotes',
  'getbills',
  'getcurrentcontext',
  'getnews',
]);

interface PrefetchCacheSink {
  has?: (sid: string, tool: string, args: Record<string, unknown>) => boolean;
  set: (
    sid: string,
    tool: string,
    args: Record<string, unknown>,
    val: unknown,
    ttl: number
  ) => void;
}
interface SpeculativePrefetchRequest {
  sessionId: string;
  toolName: string;
  args: Record<string, unknown>;
  confidence: number;
  interimTranscript?: string;
  signal?: AbortSignal;
  executor: (signal: AbortSignal) => Promise<unknown>;
}
interface SpeculativePrefetchOutcome {
  status: 'cached' | 'deduped' | 'already_cached' | 'aborted' | 'skipped' | 'rejected' | 'failed';
  reason?: string;
}
interface SpeculativePrefetcherOptions {
  cache: PrefetchCacheSink;
  minConfidence?: number;
  ttlMs?: number;
  maxInFlightPerSession?: number;
}
interface SpeculativePrefetcher {
  prefetch: (req: SpeculativePrefetchRequest) => Promise<SpeculativePrefetchOutcome>;
  onInterimTranscript: (sessionId: string, interimTranscript: string) => number;
  cancelSession: (sessionId: string, reason?: string) => number;
  getInFlightCount: (sessionId?: string) => number;
}
interface InFlightPrefetch {
  key: string;
  sessionId: string;
  tokens: ReadonlySet<string>;
  controller: AbortController;
  promise: Promise<SpeculativePrefetchOutcome>;
}

export const isSpeculativePrefetchEligible = (toolName: string): boolean =>
  Boolean(toolName) && SPECULATIVE_PREFETCH_LOOKUPS.has(toolName.trim().toLowerCase());
function stableNormalize(value: unknown, depth = 0): unknown {
  if (depth > 4 || value == null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.slice(0, 20).map((i) => stableNormalize(i, depth + 1));
  const sorted: Record<string, unknown> = {};
  for (const k of Object.keys(value as Record<string, unknown>).sort()) {
    try {
      sorted[k] = stableNormalize((value as Record<string, unknown>)[k], depth + 1);
    } catch {
      sorted[k] = '__unreadable__';
    }
  }
  return sorted;
}
const makePrefetchKey = (sid: string, tool: string, args: Record<string, unknown>): string => {
  const lower = tool.trim().toLowerCase();
  try {
    return `${sid}::${lower}::${JSON.stringify(stableNormalize(args))}`;
  } catch {
    return `${sid}::${lower}::__unserializable__`;
  }
};
const tokenize = (text?: string): Set<string> =>
  new Set(
    (text ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2)
  );

function hasDiverged(baseline: ReadonlySet<string>, nextText: string): boolean {
  if (baseline.size < 2) return false;
  const next = tokenize(nextText);
  if (next.size === 0) return false;
  let overlap = 0;
  for (const token of baseline) if (next.has(token)) overlap++;
  return overlap / baseline.size < DIVERGENCE_MIN_OVERLAP;
}
export function createSpeculativePrefetcher(
  options: SpeculativePrefetcherOptions
): SpeculativePrefetcher {
  const minConfidence = options.minConfidence ?? SPECULATIVE_PREFETCH_MIN_CONFIDENCE;
  const ttlMs = options.ttlMs ?? SPECULATIVE_PREFETCH_TTL_MS;
  const maxPerSession = options.maxInFlightPerSession ?? MAX_IN_FLIGHT_PER_SESSION;
  const inFlight = new Map<string, InFlightPrefetch>();

  const cancelWhere = (pred: (e: InFlightPrefetch) => boolean, reason: string): number => {
    let n = 0;
    for (const entry of Array.from(inFlight.values())) {
      if (!pred(entry)) continue;
      inFlight.delete(entry.key);
      if (!entry.controller.signal.aborted) entry.controller.abort(new Error(reason));
      n++;
    }
    return n;
  };
  const getInFlightCount = (sessionId?: string): number =>
    sessionId
      ? [...inFlight.values()].filter((e) => e.sessionId === sessionId).length
      : inFlight.size;
  const cancelSession = (sessionId: string, reason = 'session_cancelled'): number =>
    cancelWhere((e) => e.sessionId === sessionId, reason);
  const onInterimTranscript = (sessionId: string, text: string): number => {
    const n = cancelWhere(
      (e) => e.sessionId === sessionId && hasDiverged(e.tokens, text),
      'interim_transcript_diverged'
    );
    if (n > 0) log.debug({ sessionId, cancelled: n }, 'Aborted diverged prefetches');
    return n;
  };

  const prefetch = async (req: SpeculativePrefetchRequest): Promise<SpeculativePrefetchOutcome> => {
    const { sessionId, toolName, args, confidence, interimTranscript, signal, executor } = req;
    if (!sessionId || sessionId === 'unknown')
      return { status: 'skipped', reason: 'missing_session' };
    if (!isSpeculativePrefetchEligible(toolName))
      return { status: 'rejected', reason: 'not_eligible' };
    if (confidence < minConfidence) return { status: 'skipped', reason: 'low_confidence' };
    if (signal?.aborted) return { status: 'aborted', reason: 'caller_aborted' };
    if (options.cache.has?.(sessionId, toolName, args)) return { status: 'already_cached' };

    const key = makePrefetchKey(sessionId, toolName, args);
    const existing = inFlight.get(key);
    if (existing) {
      await existing.promise;
      return { status: 'deduped' };
    }
    cancelWhere((e) => e.sessionId === sessionId && e.key !== key, 'superseded_by_new_prediction');
    if (getInFlightCount(sessionId) >= maxPerSession || inFlight.size >= MAX_IN_FLIGHT_GLOBAL) {
      return { status: 'skipped', reason: 'in_flight_cap' };
    }

    const controller = new AbortController();
    const onAbort = (): void => {
      if (!controller.signal.aborted) controller.abort(new Error('caller_aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const startedAt = Date.now();
    let onInternalAbort: (() => void) | undefined;
    const abortSentinel = Symbol('prefetch_aborted');
    const internalAbortPromise = new Promise<typeof abortSentinel>((resolve) => {
      if (controller.signal.aborted) {
        resolve(abortSentinel);
        return;
      }
      onInternalAbort = () => resolve(abortSentinel);
      controller.signal.addEventListener('abort', onInternalAbort, { once: true });
    });

    let finish!: (outcome: SpeculativePrefetchOutcome) => void;
    const promise = new Promise<SpeculativePrefetchOutcome>((resolve) => {
      finish = resolve;
    });
    inFlight.set(key, { key, sessionId, tokens: tokenize(interimTranscript), controller, promise });

    void (async () => {
      try {
        const execPromise = Promise.resolve(executor(controller.signal));
        execPromise.catch(() => undefined);
        const result = await Promise.race([execPromise, internalAbortPromise]);
        if (result === abortSentinel || controller.signal.aborted) {
          finish({ status: 'aborted', reason: 'aborted_before_cache' });
          return;
        }
        if (Date.now() - startedAt > ttlMs) {
          finish({ status: 'skipped', reason: 'ttl_exceeded' });
          return;
        }
        if (result == null) {
          finish({ status: 'skipped', reason: 'empty_result' });
          return;
        }
        options.cache.set(sessionId, toolName, args, result, ttlMs);
        log.debug({ sessionId, toolName, ttlMs }, 'Speculative prefetch populated cache');
        finish({ status: 'cached' });
      } catch {
        finish(
          controller.signal.aborted
            ? { status: 'aborted', reason: 'aborted_during_execution' }
            : { status: 'failed' }
        );
      } finally {
        signal?.removeEventListener('abort', onAbort);
        if (onInternalAbort) controller.signal.removeEventListener('abort', onInternalAbort);
        if (inFlight.get(key)?.controller === controller) inFlight.delete(key);
      }
    })();

    return promise;
  };

  return { prefetch, onInterimTranscript, cancelSession, getInFlightCount };
}
