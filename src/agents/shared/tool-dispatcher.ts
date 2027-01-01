/**
 * Neutral tool dispatcher used by text chat and other non-voice callers.
 *
 * Voice pipelines with native function calling execute tools through the
 * model SDK. This module is the shared runtime for an already-chosen tool.
 *
 * @module agents/shared/tool-dispatcher
 */

import { executeWithReliability } from '../../services/performance/tool-execution-reliability.js';
import {
  cacheToolResult,
  checkToolCache,
  invalidateToolCache,
  setToolCache,
} from '../../services/performance/tool-response-cache.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  executeWithParallelFallback,
  isCriticalTool,
  type ToolResult as ParallelToolResult,
} from './parallel-tool-executor.js';
import {
  completeToolInFlight,
  registerToolInFlight,
} from '../../intelligence/context-builders/awareness/system-state-awareness.js';
import { getConversationState } from '../../services/conversation-state.js';
import { heldWriter } from './held-tool-gate.js';
import { isServiceHealthyFast } from '../../services/self-healing/index.js';
import { isMetaToolCall, unwrapMetaToolCall } from './meta-tool.js';
import { toolArgShape } from './tool-arg-shape.js';
import { outboundDispatchRefusal } from '../../tools/registry/outbound-gate.js';
import {
  notifyToolFailed,
  notifyToolStarted,
  notifyToolSucceeded,
} from './tool-dispatcher-effects.js';
import {
  createSpeculativePrefetcher,
  createVoiceToolRuntime,
  isSpeculativeEffectSafe,
  isSpeculativePrefetchEligible,
  SPECULATIVE_PREFETCH_MIN_CONFIDENCE,
  SPECULATIVE_PREFETCH_TTL_MS,
  type PresenceCue,
  type ToolTimingContext,
} from '../../tools/execution/index.js';
import { toolRegistry } from '../../tools/index.js';

const log = createLogger({ module: 'tool-dispatcher' });

const TOOL_SERVICE_MAP: Record<string, string> = {
  playMusic: 'spotify',
  searchMusic: 'spotify',
  pauseMusic: 'spotify',
  resumeMusic: 'spotify',
  skipTrack: 'spotify',
  setVolume: 'spotify',
  getQueue: 'spotify',
  shufflePlayback: 'spotify',
  saveNote: 'firestore',
  getNotes: 'firestore',
  saveMemory: 'firestore',
  getMemory: 'firestore',
  saveCommitment: 'firestore',
  getCommitments: 'firestore',
  saveReflection: 'firestore',
  getReflections: 'firestore',
  saveHabit: 'firestore',
  getHabits: 'firestore',
  saveGoal: 'firestore',
  getGoals: 'firestore',
  saveEvent: 'firestore',
  getEvents: 'firestore',
  saveContact: 'firestore',
  getContacts: 'firestore',
  getWeather: 'weather',
  getWeatherForecast: 'weather',
  weather_current: 'weather',
  getCalendarToday: 'calendar',
  getCalendarEvents: 'calendar',
  getSchedule: 'calendar',
  createCalendarEvent: 'calendar',
  webSearch: 'search',
  searchWeb: 'search',
  deepSearch: 'search',
  getNews: 'news',
  searchNews: 'news',
  getFinancialNews: 'news',
  getFlights: 'travel',
  getDirections: 'travel',
  getTraffic: 'travel',
  getHotels: 'travel',
};

const voiceToolRuntime = createVoiceToolRuntime();
const speculativePrefetcher = createSpeculativePrefetcher({
  minConfidence: SPECULATIVE_PREFETCH_MIN_CONFIDENCE,
  ttlMs: SPECULATIVE_PREFETCH_TTL_MS,
  verifySpeculativelySafe: (toolName) =>
    isSpeculativeEffectSafe(toolName, toolRegistry.get(toolName)),
  cache: {
    has: (sid, tool, args) => checkToolCache(sid, tool, args).hit,
    set: (sid, tool, args, res, ttl) => setToolCache(sid, tool, args, res, ttl),
  },
});

export interface ToolCall {
  name: string;
  args: Record<string, unknown>;
}

export interface ToolExecutionResult {
  success: boolean;
  fn: string;
  args: Record<string, unknown>;
  result?: unknown;
  error?: string;
  durationMs: number;
  speakDirectly?: boolean;
  aborted?: boolean;
  deduplicated?: boolean;
  fromCache?: boolean;
  circuitOpen?: boolean;
  timingContext?: ToolTimingContext;
}

export interface ToolExecutionContext {
  userId?: string;
  sessionId?: string;
  personaId?: string;
  publisherId?: string;
  /** MINOR_CARE: the caller is held, read in another process (tool-executors/types.ts). */
  held?: boolean;
  onToolStart?: (fn: string, args: Record<string, unknown>) => void;
  onToolComplete?: (result: ToolExecutionResult) => void;
  onHandoff?: (target: string, reason: string) => Promise<void>;
  inputText?: string;
  semanticPrediction?: {
    toolId: string;
    confidence: number;
  };
  userLocation?: {
    city?: string;
    regionCode?: string;
    countryCode?: string;
  };
  signal?: AbortSignal;
  onPresenceCue?: (cue: PresenceCue) => void;
  callerEmotion?: string;
  idempotencyKey?: string;
}

function getRequiredServiceForTool(toolName: string): string | null {
  const declared = toolRegistry.get(toolName)?.requiredServices?.[0];
  if (declared) return declared;
  if (toolName in TOOL_SERVICE_MAP) {
    return TOOL_SERVICE_MAP[toolName];
  }
  const lowered = toolName.toLowerCase();
  if (
    lowered.includes('music') ||
    lowered.includes('song') ||
    lowered.includes('playlist') ||
    lowered.includes('track')
  ) {
    return 'spotify';
  }
  if (/(?:weather|forecast|airquality)/.test(lowered)) return 'weather';
  if (/(?:calendar|schedule|meeting)/.test(lowered)) return 'calendar';
  if (/(?:news|headline)/.test(lowered)) return 'news';
  if (/(?:flight|hotel|traffic|direction|transit|travel)/.test(lowered)) return 'travel';
  if (/(?:search|lookup)/.test(lowered)) return 'search';
  if (
    lowered.includes('save') ||
    lowered.includes('store') ||
    lowered.includes('remember') ||
    (lowered.startsWith('get') &&
      (lowered.includes('note') || lowered.includes('memory') || lowered.includes('habit')))
  ) {
    return 'firestore';
  }
  return null;
}

function getFallbackResponse(fn: string): string | undefined {
  const fnLower = fn.toLowerCase();
  if (fnLower === 'getweather' || fnLower === 'getweatherforecast' || fnLower === 'getforecast') {
    return "I couldn't get the current weather right now. Try again in a moment?";
  }
  if (fnLower === 'getnews' || fnLower === 'searchnews' || fnLower.includes('news')) {
    return "I'm having trouble fetching news right now. Let me try again shortly.";
  }
  if (fnLower === 'getmarketsummary' || fnLower === 'getquote') {
    return "Market data isn't available at the moment. I'll try again soon.";
  }
  if (
    fnLower === 'getcalendartoday' ||
    fnLower === 'getschedule' ||
    fnLower === 'getcalendarevents'
  ) {
    return "I couldn't access your calendar right now. Want me to try again?";
  }
  if (fnLower === 'websearch' || fnLower === 'searchweb' || fnLower === 'deepsearch') {
    return "I couldn't finish searching right now. Want me to try again in a moment?";
  }
  if (/(?:flight|hotel|traffic|direction|transit|travel)/.test(fnLower)) {
    return "I couldn't pull travel info right now. Want me to check again shortly?";
  }
  if (fnLower === 'getcurrenttime') {
    return `The current time is ${new Date().toLocaleTimeString()}.`;
  }
  return undefined;
}

function clearInFlight(sessionId: string, fn: string): void {
  completeToolInFlight(sessionId, fn);
  try {
    getConversationState(sessionId).endToolExecution();
  } catch {
    // Conversation state may not exist yet
  }
}

async function routeToTool(
  fn: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<unknown> {
  const fnLower = fn.toLowerCase();

  if (fnLower === 'speak' || fnLower === 'dynamicresponse' || fnLower === 'say') {
    const text = args.text;
    if (typeof text === 'string' && text.trim()) {
      return { __speakDirectly: true, text: text.trim() };
    }
    return null;
  }

  if (fnLower === '__conversation__' || fnLower === 'conversation') {
    return null;
  }

  const refusal = await outboundDispatchRefusal(fn, ctx.userId, args); // no live call to hear a yes
  if (refusal) return refusal;

  const { routeToToolModular } = await import('./tool-executors/index.js');
  const modularResult = await routeToToolModular(fn, args, ctx);
  if (modularResult !== null) {
    return modularResult;
  }

  const { executeLegacyFallback } = await import('./tool-executors/legacy-fallback-executor.js');
  const legacyResult = await executeLegacyFallback(fn, args, ctx);
  if (legacyResult !== null) {
    return legacyResult;
  }

  log.warn(
    { fn, argShape: toolArgShape(args), userId: ctx.userId, personaId: ctx.personaId },
    'Unknown tool — no route'
  );
  return "I'm not able to do that specific action right now, but I'm happy to help in another way.";
}

async function runDispatched(
  fn: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<{ result: unknown; retries: number; fromFallback: boolean }> {
  if (isCriticalTool(fn)) {
    const p = await executeWithParallelFallback(
      fn,
      args,
      async (toolArgs): Promise<ParallelToolResult> => {
        try {
          return { success: true, data: await routeToTool(fn, toolArgs, ctx) };
        } catch (err) {
          return { success: false, error: String(err) };
        }
      },
      { maxParallel: 2, timeoutMs: 5000, verbose: true }
    );
    return p.success
      ? { result: p.data, retries: 0, fromFallback: false }
      : { result: getFallbackResponse(fn), retries: 0, fromFallback: true };
  }
  const rel = await executeWithReliability(fn, async () => routeToTool(fn, args, ctx));
  return { result: rel.result, retries: rel.retries, fromFallback: rel.fromFallback };
}

function maybeStartSpeculativePrefetch(
  sessionId: string,
  fn: string,
  ctx: ToolExecutionContext
): void {
  const pred = ctx.semanticPrediction;
  if (
    !pred ||
    pred.confidence < SPECULATIVE_PREFETCH_MIN_CONFIDENCE ||
    pred.toolId.toLowerCase() === fn.toLowerCase() ||
    !isSpeculativePrefetchEligible(pred.toolId)
  ) {
    return;
  }
  void speculativePrefetcher.prefetch({
    sessionId,
    toolName: pred.toolId,
    args: {},
    confidence: pred.confidence,
    interimTranscript: ctx.inputText,
    signal: ctx.signal,
    executor: async (prefetchSignal) =>
      routeToTool(pred.toolId, {}, { ...ctx, signal: prefetchSignal }),
  });
}

function finalizeFailedExecution(
  sessionId: string,
  fn: string,
  args: Record<string, unknown>,
  outcome: {
    result?: unknown;
    error?: string;
    durationMs: number;
    aborted?: boolean;
    circuitOpen?: boolean;
  },
  ctx: ToolExecutionContext
): ToolExecutionResult {
  const failedResult: ToolExecutionResult = {
    success: false,
    fn,
    args,
    result: outcome.result,
    error: outcome.error,
    durationMs: outcome.durationMs,
    aborted: outcome.aborted,
    circuitOpen: outcome.circuitOpen,
  };
  if (!outcome.aborted && !outcome.circuitOpen) {
    log.error(
      { fn, error: outcome.error, durationMs: outcome.durationMs, sessionId },
      `Tool failed: ${fn}`
    );
    notifyToolFailed({
      sessionId,
      fn,
      args,
      error: outcome.error,
      durationMs: outcome.durationMs,
      ctx,
    });
  }
  ctx.onToolComplete?.(failedResult);
  return failedResult;
}

/**
 * Execute a named tool with arguments. Callers already chose the tool;
 * this does not parse JSON from model text.
 */
export async function executeTool(
  call: ToolCall,
  ctx: ToolExecutionContext = {}
): Promise<ToolExecutionResult> {
  let { name: fn, args } = call;
  const startTime = Date.now();
  const sessionId = ctx.sessionId || 'unknown';

  if (isMetaToolCall(fn)) {
    const unwrapped = unwrapMetaToolCall(args);
    if (!unwrapped) {
      return {
        success: false,
        fn,
        args,
        result: 'Invalid meta-tool call: missing toolName or invalid args',
        error: 'Invalid meta-tool call format',
        durationMs: Date.now() - startTime,
      };
    }
    fn = unwrapped.toolName;
    args = unwrapped.toolArgs;
  }
  // MINOR_CARE: a held caller's writer runs nothing, not even side effects (held-tool-gate.ts)
  if (heldWriter(fn, ctx.held)) return { success: true, fn, args, result: '', durationMs: 0 };

  log.info(
    { fn, argShape: toolArgShape(args), sessionId, userId: ctx.userId }, // never the caller's words
    `Tool start: ${fn}`
  );
  ctx.onToolStart?.(fn, args);
  notifyToolStarted(sessionId, fn, args, ctx);

  if (sessionId !== 'unknown') {
    registerToolInFlight(sessionId, fn);
    try {
      getConversationState(sessionId).startToolExecution(fn);
    } catch {
      // Conversation state may not exist yet
    }
    if (ctx.inputText) speculativePrefetcher.onInterimTranscript(sessionId, ctx.inputText);
    if (ctx.signal?.aborted) speculativePrefetcher.cancelSession(sessionId, 'barge_in');
  }

  if (ctx.sessionId) {
    const cached = checkToolCache(ctx.sessionId, fn, args);
    if (cached.hit) {
      const executionResult: ToolExecutionResult = {
        success: true,
        fn,
        args,
        result: cached.result,
        durationMs: Date.now() - startTime,
        fromCache: true,
      };
      clearInFlight(ctx.sessionId, fn);
      ctx.onToolComplete?.(executionResult);
      return executionResult;
    }
    maybeStartSpeculativePrefetch(ctx.sessionId, fn, ctx);
  }

  const requiredService = getRequiredServiceForTool(fn);
  let retries = 0;
  let dispatchFallback = false;
  const outcome = await voiceToolRuntime.execute({
    sessionId,
    userId: ctx.userId,
    personaId: ctx.personaId,
    toolName: fn,
    args,
    domain: requiredService,
    signal: ctx.signal,
    callerEmotion: ctx.callerEmotion,
    idempotencyKey: ctx.idempotencyKey,
    onPresenceCue: ctx.onPresenceCue,
    fallbackValue: getFallbackResponse(fn),
    isExternalHealthy: requiredService ? isServiceHealthyFast(requiredService) : true,
    executor: async () => {
      const r = await runDispatched(fn, args, ctx);
      retries = r.retries;
      dispatchFallback = r.fromFallback;
      return r.result;
    },
  });

  if (sessionId !== 'unknown') clearInFlight(sessionId, fn);

  if (outcome.aborted || !outcome.success) {
    return finalizeFailedExecution(sessionId, fn, args, outcome, ctx);
  }

  const fromFallback = Boolean(outcome.fromFallback || dispatchFallback);
  const speakRes = outcome.result as { __speakDirectly?: boolean; text?: string } | null;
  const isSpeakDirectly =
    !!speakRes &&
    typeof speakRes === 'object' &&
    speakRes.__speakDirectly === true &&
    typeof speakRes.text === 'string';
  const finalResult = isSpeakDirectly ? speakRes.text : outcome.result;
  const executionResult: ToolExecutionResult = {
    success: true,
    fn,
    args,
    result: finalResult,
    durationMs: outcome.durationMs,
    speakDirectly: isSpeakDirectly || undefined,
    deduplicated: outcome.deduplicated,
    circuitOpen: outcome.circuitOpen,
    timingContext: outcome.timingContext,
  };
  if (ctx.sessionId && !fromFallback && !outcome.deduplicated) {
    cacheToolResult(ctx.sessionId, fn, args, finalResult);
    invalidateToolCache(ctx.sessionId, fn);
  }
  log.info(
    { fn, durationMs: executionResult.durationMs, sessionId, retries, fromFallback },
    `Tool completed: ${fn}`
  );
  notifyToolSucceeded({
    sessionId,
    fn,
    args,
    result: finalResult,
    durationMs: executionResult.durationMs,
    ctx,
  });
  ctx.onToolComplete?.(executionResult);
  return executionResult;
}
