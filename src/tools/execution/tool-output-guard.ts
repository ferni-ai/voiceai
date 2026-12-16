/**
 * Tool Output Guard & Presence Helpers
 * @module tools/execution/tool-output-guard
 */

import { createHash } from 'node:crypto';
import {
  generateToolTimingContext,
  selectPresenceFeedback,
  type EmotionalContext,
  type ToolExecutionContext as PresenceExecutionContext,
  type ToolTimingContext,
} from './semantic-tool-presence.js';
import { toolCache } from './tool-cache.js';

export interface PresenceCue {
  text: string;
  stage: 'initial' | 'still_here' | 'complete';
}
export interface VoiceToolRunRequest {
  sessionId: string;
  userId?: string;
  personaId?: string;
  toolName: string;
  args: Record<string, unknown>;
  domain?: string | null;
  signal?: AbortSignal;
  callerEmotion?: string;
  idempotencyKey?: string;
  onPresenceCue?: (cue: PresenceCue) => void;
  fallbackValue?: unknown;
  isExternalHealthy?: boolean;
  maxOutputChars?: number;
  hardTimeoutMs?: number;
  executor: () => Promise<unknown>;
}
export interface VoiceToolRunOutcome {
  success: boolean;
  result?: unknown;
  error?: string;
  durationMs: number;
  aborted?: boolean;
  deduplicated?: boolean;
  fromFallback?: boolean;
  circuitOpen?: boolean;
  timingContext?: ToolTimingContext;
}

const DEFAULT_MAX_OUTPUT_CHARS = 12_000;
const MAX_SANITIZE_DEPTH = 8;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;
const PREMATURE_OUTCOME_RE = /^(?:yes|done|got it|here|there|check this out)\b/i;
const VALID_EMOTIONS = new Set<EmotionalContext>([
  'calm',
  'anxious',
  'excited',
  'sad',
  'stressed',
  'curious',
  'tired',
  'neutral',
]);
const READ_ONLY_RE =
  /^(?:get|fetch|search|list|find|check|lookup|read|recall|query|describe|show|inspect|weather_|medicationschedule$|speak$|say$|dynamicresponse$|__conversation__$|conversation$|websearch$|deepsearch$)/;

export const isMutatingTool = (toolName: string): boolean =>
  !READ_ONLY_RE.test(toolName.trim().toLowerCase());
export const normalizeEmotion = (raw?: string): EmotionalContext => {
  const lower = (raw ?? 'neutral').trim().toLowerCase() as EmotionalContext;
  return VALID_EMOTIONS.has(lower) ? lower : 'neutral';
};
const cleanStr = (v: string, max: number): string => {
  const s = v.replace(CONTROL_CHARS_RE, '');
  return s.length > max ? `${s.slice(0, max)}... [truncated]` : s;
};

function sanitizeNode(value: unknown, seen: WeakSet<object>, depth: number, max: number): unknown {
  if (value == null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') return cleanStr(value, max);
  if (typeof value !== 'object') return cleanStr(String(value), max);
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '[invalid-date]' : value.toISOString();
  }
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    return `[binary:${value.byteLength}B]`;
  }
  if (depth >= MAX_SANITIZE_DEPTH) return '[max-depth]';
  if (seen.has(value)) return '[circular]';
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.slice(0, 100).map((i) => sanitizeNode(i, seen, depth + 1, max));
    }
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).slice(0, 100)) {
      try {
        out[k] = sanitizeNode((value as Record<string, unknown>)[k], seen, depth + 1, max);
      } catch {
        out[k] = '[unreadable]';
      }
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

/** Bound and sanitize raw tool output so oversized or malformed payloads never stall the LLM. */
export function sanitizeToolOutput(value: unknown, maxChars = DEFAULT_MAX_OUTPUT_CHARS): unknown {
  if (value == null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') return cleanStr(value, maxChars);
  const sanitized = sanitizeNode(value, new WeakSet<object>(), 0, Math.min(maxChars, 4000));
  if (
    sanitized !== null &&
    typeof sanitized === 'object' &&
    !Array.isArray(sanitized) &&
    (sanitized as Record<string, unknown>).__speakDirectly === true
  )
    return sanitized;
  try {
    const serialized = JSON.stringify(sanitized);
    return serialized.length <= maxChars
      ? sanitized
      : {
          _truncated: true,
          originalLength: serialized.length,
          preview: serialized.slice(0, maxChars),
        };
  } catch {
    return cleanStr(String(value), maxChars);
  }
}

export function safeArgsKey(args: Record<string, unknown>): string {
  try {
    const pairs = Object.keys(args)
      .sort()
      .map((k) => {
        try {
          return [k, args[k]];
        } catch {
          return [k, '__unreadable__'];
        }
      });
    return JSON.stringify(pairs);
  } catch {
    return '__unserializable__';
  }
}

export function scopedCacheKey(
  sessionId: string | undefined,
  args: Record<string, unknown>
): string | null {
  if (!sessionId || sessionId === 'unknown') return null;
  const hash = createHash('sha256').update(safeArgsKey(args)).digest('hex').slice(0, 16);
  return `${sessionId}:${hash}`;
}

export function selectProcessOnlyCue(
  phase: 'initial' | 'stillHere' | 'completion',
  ctx: PresenceExecutionContext,
  elapsedMs: number
): string {
  const fb = selectPresenceFeedback(phase, ctx, elapsedMs);
  const raw = fb.text.trim();
  if (phase === 'completion') return raw && raw !== '...' ? raw : 'Okay...';
  if (!raw || raw === '...' || !fb.shouldSpeak || PREMATURE_OUTCOME_RE.test(raw)) {
    return phase === 'initial' ? 'One sec...' : 'Still on it...';
  }
  return raw;
}

export function buildFallbackOutcome(
  req: VoiceToolRunRequest,
  cacheKey: string | null,
  durationMs: number,
  maxChars: number,
  error: string,
  circuitOpen?: boolean
): VoiceToolRunOutcome {
  const stale = cacheKey ? toolCache.getWithStaleness(req.toolName, cacheKey) : null;
  if (stale && stale.freshness !== 'expired') {
    const result = sanitizeToolOutput(stale.data, maxChars);
    return { success: true, result, durationMs, fromFallback: true, circuitOpen };
  }
  const hasFb = req.fallbackValue !== undefined;
  const result = hasFb ? sanitizeToolOutput(req.fallbackValue, maxChars) : undefined;
  return { success: false, result, error, durationMs, fromFallback: hasFb, circuitOpen };
}

export function finishSlowCompletion(
  toolName: string,
  durationMs: number,
  initialCueMs: number,
  emittedInitial: boolean,
  presenceCtx: PresenceExecutionContext,
  onPresenceCue?: (cue: PresenceCue) => void
): ToolTimingContext | undefined {
  if (onPresenceCue && emittedInitial) {
    try {
      const text = selectProcessOnlyCue('completion', presenceCtx, durationMs);
      onPresenceCue({ text, stage: 'complete' });
    } catch {
      // Presence cue callbacks are best-effort and must never fail tool completion
    }
  }
  return durationMs >= initialCueMs ? generateToolTimingContext(toolName, durationMs) : undefined;
}
