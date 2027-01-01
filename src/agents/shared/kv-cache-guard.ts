/**
 * Live KV-Cache Prefix Stability & Hit-Rate Guard (`KV_CACHE_PREFIX_GUARD`).
 *
 * Observes completed `TURN_RECEIPT` metrics on live calls (zero PII: hashes, counts, ratios,
 * and persona ids only) to catch two silent cost/latency regressions in real time:
 * 1. Same-persona mid-call `prefixHashPrefix` mutation (`KV_CACHE_PREFIX_BREAK`), ignoring
 *    expected hash changes across persona handoffs.
 * 2. Sustained warmed cache-hit ratio below the 0.85 frontier target (`KV_CACHE_HIT_RATE_LOW`)
 *    across `>= 2` non-cancelled turns after Turn 1.
 *
 * @module agents/shared/kv-cache-guard
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { TurnReceipt } from './turn-receipt.js';

const log = createLogger({ module: 'KvCacheGuard' });

const TARGET_HIT_RATIO = 0.85;
const MIN_WARMED_TURNS = 2;
const ALERT_COOLDOWN_TURNS = 3;
const MAX_TRACKED_SESSIONS = 256;

interface KvCacheSessionState {
  personaId: string | null;
  prefixHashPrefix: string | null;
  warmedTurns: number;
  totalPromptTokens: number;
  totalCachedTokens: number;
  prefixBreaks: number;
  lastLowAlertTurn: number;
}

interface KvCacheGuardSignal {
  readonly kind: 'prefix_break' | 'hit_rate_low';
  readonly sessionId: string;
  readonly turn: number;
  readonly personaId: string | null;
  readonly hitRatio: number | null;
  readonly prevHash?: string | null;
  readonly nextHash?: string | null;
  readonly prefixBreaks: number;
}

const sessionsById = new Map<string, KvCacheSessionState>();

function getOrCreateState(sessionId: string): KvCacheSessionState {
  let state = sessionsById.get(sessionId);
  if (state) return state;
  if (sessionsById.size >= MAX_TRACKED_SESSIONS) {
    const oldest = sessionsById.keys().next().value;
    if (oldest !== undefined) sessionsById.delete(oldest);
  }
  state = {
    personaId: null,
    prefixHashPrefix: null,
    warmedTurns: 0,
    totalPromptTokens: 0,
    totalCachedTokens: 0,
    prefixBreaks: 0,
    lastLowAlertTurn: -ALERT_COOLDOWN_TURNS,
  };
  sessionsById.set(sessionId, state);
  return state;
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function checkPrefixBreak(
  state: KvCacheSessionState,
  receipt: TurnReceipt,
  hitRatio: number | null,
  onSignal?: (signal: KvCacheGuardSignal) => void
): void {
  const nextHash = receipt.explicitCache?.prefixHashPrefix ?? null;
  if (!nextHash) return;
  if (
    state.prefixHashPrefix !== null &&
    state.personaId === receipt.personaId &&
    state.prefixHashPrefix !== nextHash
  ) {
    state.prefixBreaks += 1;
    const signal: KvCacheGuardSignal = {
      kind: 'prefix_break',
      sessionId: receipt.sessionId,
      turn: receipt.turn,
      personaId: receipt.personaId,
      hitRatio,
      prevHash: state.prefixHashPrefix,
      nextHash,
      prefixBreaks: state.prefixBreaks,
    };
    log.warn(signal, 'KV_CACHE_PREFIX_BREAK');
    onSignal?.(signal);
  }
  state.prefixHashPrefix = nextHash;
  state.personaId = receipt.personaId;
}

function checkHitRate(
  state: KvCacheSessionState,
  receipt: TurnReceipt,
  prompt: number,
  promptCached: number,
  onSignal?: (signal: KvCacheGuardSignal) => void
): void {
  if (receipt.turn < 2) return;
  state.warmedTurns += 1;
  state.totalPromptTokens += prompt;
  state.totalCachedTokens += Math.max(0, promptCached);
  const ratio =
    state.totalPromptTokens > 0
      ? round4(Math.min(1, state.totalCachedTokens / state.totalPromptTokens))
      : null;
  if (
    ratio === null ||
    state.warmedTurns < MIN_WARMED_TURNS ||
    ratio >= TARGET_HIT_RATIO ||
    receipt.turn - state.lastLowAlertTurn < ALERT_COOLDOWN_TURNS
  ) {
    return;
  }
  state.lastLowAlertTurn = receipt.turn;
  const signal: KvCacheGuardSignal = {
    kind: 'hit_rate_low',
    sessionId: receipt.sessionId,
    turn: receipt.turn,
    personaId: receipt.personaId,
    hitRatio: ratio,
    prefixBreaks: state.prefixBreaks,
  };
  log.warn(
    {
      ...signal,
      targetRatio: TARGET_HIT_RATIO,
      warmedTurns: state.warmedTurns,
      explicitOutcome: receipt.explicitCache?.outcome ?? null,
    },
    'KV_CACHE_HIT_RATE_LOW'
  );
  onSignal?.(signal);
}

function evaluateReceipt(
  receipt: TurnReceipt,
  onSignal?: (signal: KvCacheGuardSignal) => void
): void {
  const state = getOrCreateState(receipt.sessionId);
  const { tokens } = receipt;
  if (tokens && tokens.prompt > 0 && !tokens.cancelled) {
    checkPrefixBreak(state, receipt, tokens.cacheHitRatio, onSignal);
    checkHitRate(state, receipt, tokens.prompt, tokens.promptCached, onSignal);
  }
  if (receipt.endedBy === 'session_end') {
    sessionsById.delete(receipt.sessionId);
  }
}

/** Wrap a TURN_RECEIPT emitter with live KV-cache prefix & hit-rate monitoring (NOOP when off). */
export function withKvCacheGuard(
  emit: (receipt: TurnReceipt) => void,
  env: Env = process.env,
  onSignal?: (signal: KvCacheGuardSignal) => void
): (receipt: TurnReceipt) => void {
  if (!flagOn('KV_CACHE_PREFIX_GUARD', env)) return emit;
  return (receipt) => {
    emit(receipt);
    try {
      evaluateReceipt(receipt, onSignal);
    } catch {
      // Never affect live turn emission.
    }
  };
}
