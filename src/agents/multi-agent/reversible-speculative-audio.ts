/**
 * Private Reversible Interim Speculative Coordinator (Frontier v13).
 *
 * Bridges the ~600-1100 ms Ink-2 finalization gap without risking false starts:
 * - Observes non-final streaming transcripts; once a non-setup utterance (`>= 4` words,
 *   not a story opener or trailing comedic setup clause) stabilizes for `>= 180 ms`, arms
 *   `armSpeculativeSonicTurn()` privately (zero audio published, zero caption emitted).
 * - If the caller continues talking and diverges, silently aborts (`0` audible false starts).
 * - When `isFinal` confirms, resolves speculative lead time and enables 8 ms de-click onset.
 *
 * @module agents/multi-agent/reversible-speculative-audio
 */

import type { Env } from '../../config/env-flag.js';
import { isTrailingTagSetupClause } from './human-micro-speech.js';
import {
  armSpeculativeSonicTurn,
  resetSpeculativeSonicTurn,
  resolveSpeculativeSonicCommit,
} from './speculative-sonic-pregen.js';

const INTERIM_STABLE_MS = 180;
const MIN_INTERIM_WORDS = 4;

export interface ReversibleInterimTracker {
  readonly observeInterim: (transcript: string, nowMs?: number) => boolean;
  readonly onFinalTranscript: (
    transcript: string,
    nowMs?: number
  ) => { readonly outcome: 'hit' | 'miss' | 'idle'; readonly leadMs: number };
  readonly abort: (removeSession?: boolean) => void;
}

/** Create a per-session reversible interim speculation tracker for Sonic-3.6 pre-gen. */
export function createReversibleInterimTracker(
  sessionId: string | undefined,
  env: Env = process.env
): ReversibleInterimTracker {
  let lastText = '';
  let firstSeenAtMs = 0;
  let armed = false;

  return {
    observeInterim(transcript: string, nowMs = Date.now()): boolean {
      if (!sessionId) return false;
      const clean = transcript.trim();
      if (!clean || isTrailingTagSetupClause(clean)) {
        if (armed) {
          resetSpeculativeSonicTurn(sessionId);
          armed = false;
        }
        lastText = clean;
        firstSeenAtMs = nowMs;
        return false;
      }
      if (clean !== lastText) {
        lastText = clean;
        firstSeenAtMs = nowMs;
        return false;
      }
      if (armed) return false;
      const words = clean.split(/\s+/).filter(Boolean).length;
      if (words < MIN_INTERIM_WORDS || nowMs - firstSeenAtMs < INTERIM_STABLE_MS) {
        return false;
      }
      armed = armSpeculativeSonicTurn(sessionId, clean, nowMs, env);
      return armed;
    },

    onFinalTranscript(
      transcript: string,
      nowMs = Date.now()
    ): { readonly outcome: 'hit' | 'miss' | 'idle'; readonly leadMs: number } {
      lastText = '';
      firstSeenAtMs = 0;
      if (!sessionId || !armed) {
        armed = false;
        return { outcome: 'idle', leadMs: 0 };
      }
      armed = false;
      return resolveSpeculativeSonicCommit(sessionId, transcript, nowMs);
    },

    abort(removeSession = false): void {
      lastText = '';
      firstSeenAtMs = 0;
      armed = false;
      resetSpeculativeSonicTurn(sessionId, removeSession);
    },
  };
}
