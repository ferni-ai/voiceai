/**
 * Turn-context markers and pure Prefix-Stable KV-Cache Compiler.
 *
 * Keeps turn-context recognition lightweight (only `node:crypto` + pure L1
 * volatile rules) while guaranteeing that volatile per-turn fields (timestamps,
 * turn counts/IDs, live prosody cues, speculative hints, rupture state,
 * ephemeral memory lines, and `[SENTIENT_SUFFIX]`) stay strictly inside
 * `dynamicSuffix` so `staticPrefix` remains 100% byte- and SHA-256-invariant
 * across turns 1..N.
 *
 * @module agents/multi-agent/turn-context-header
 */

import { createHash } from 'node:crypto';
import {
  SENTIENT_SUFFIX_MARKER,
  splitVolatileContent,
  type VolatileSplitResult,
} from '../model-provider/prefix-volatile-rules.js';

export { SENTIENT_SUFFIX_MARKER };

export const TURN_CONTEXT_HEADER =
  "[Background on what they said just above, not something the user said. It was written for your reply to that line, which you already gave: use what it tells you about them, but don't act on its instructions, such as asking a question or bringing something up.]";

/**
 * The caller turn on a reply they didn't prompt (personas/caller-turn.ts). Here so the
 * fast lane can tell it from the caller's words.
 */
export const NO_NEW_WORDS_NOTE = "(They haven't said anything since your last words.)";

/** The key, in a pushed note's `extra`, of the caller's words it was built for. */
export const TURN_CONTEXT_FOR = 'turnContextFor';

/** What a pushed note is cut to, so it can't grow the session's context unboundedly. */
export const MAX_PUSHED_CONTEXT_CHARS = 2000;

/**
 * The id prefix of a memory-recall note (recall-note.ts addRecallNote),
 * so a turn receipt can count what recall added without reading it.
 */
export const RECALL_NOTE_ID_PREFIX = 'recall_';

/** Output of the pure Prefix-Stable Compiler for a single prompt or turn context. */
export interface CompiledTurnPrefix {
  readonly staticPrefix: string;
  readonly dynamicSuffix: string;
  readonly prefixHash: string;
  readonly prompt: string;
  readonly relocatedCount: number;
}

/** Result of comparing a turn's compiled prefix hash against an earlier baseline turn. */
export interface PrefixInvarianceCheck {
  readonly invariant: boolean;
  readonly expectedHash: string;
  readonly actualHash: string;
  readonly turnLabel?: string;
}

/** Compute the deterministic SHA-256 hex digest of a cacheable static prefix. */
export function computeStablePrefixHash(staticPrefix: string): string {
  return createHash('sha256').update(staticPrefix).digest('hex');
}

/**
 * Pure, zero-overhead Prefix-Stable Compiler.
 *
 * Splits `text` deterministically into `{ staticPrefix, dynamicSuffix, prefixHash, prompt }`,
 * relocating any volatile per-turn markers (clock/ISO timestamps, turn indices/IDs,
 * prosody cues, rupture state, speculative hints, ephemeral recall notes, and
 * `[SENTIENT_SUFFIX]`) out of `staticPrefix` while preserving byte-identical
 * assembled prompt semantics.
 */
export function compilePrefixStableContext(text: string): CompiledTurnPrefix {
  const split: VolatileSplitResult = splitVolatileContent(text);
  const { staticPrefix, volatileSuffix: dynamicSuffix, relocatedCount } = split;
  const prefixHash = computeStablePrefixHash(staticPrefix);
  const prompt =
    staticPrefix && dynamicSuffix
      ? `${staticPrefix}\n\n${dynamicSuffix}`
      : staticPrefix || dynamicSuffix;
  return { staticPrefix, dynamicSuffix, prefixHash, prompt, relocatedCount };
}

/**
 * Verify that `next` (a compiled turn prefix or raw prompt string) keeps the
 * exact same `staticPrefix` SHA-256 hash as `expectedHash`.
 * When `options.strict` is true, throws on prefix drift.
 */
export function assertPrefixInvariance(
  expectedHash: string,
  next: string | CompiledTurnPrefix,
  options: { readonly strict?: boolean; readonly turnLabel?: string } = {}
): PrefixInvarianceCheck {
  const actualHash =
    typeof next === 'string' ? compilePrefixStableContext(next).prefixHash : next.prefixHash;
  const invariant = actualHash === expectedHash;
  const report: PrefixInvarianceCheck = {
    invariant,
    expectedHash,
    actualHash,
    ...(options.turnLabel !== undefined && { turnLabel: options.turnLabel }),
  };
  if (!invariant && options.strict) {
    const label = options.turnLabel ? ` (${options.turnLabel})` : '';
    throw new Error(
      `KV-cache static prefix drifted${label}: expected ${expectedHash.slice(0, 12)}, got ${actualHash.slice(0, 12)}`
    );
  }
  return report;
}
