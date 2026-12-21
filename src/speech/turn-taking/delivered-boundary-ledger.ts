/**
 * TASTE2 Exact Delivered-Boundary Ledger (TASTE2_BOUNDARY_TRUNCATION, off by default).
 * Maps audio playback timestamps to text word/syllable offsets for canonical history
 * and ProvenanceSpan truncation. Logs structured counts and ms offsets only — no PII.
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'DeliveredBoundaryLedger' });

export const PROVENANCE_SPAN_EXTRA = 'provenanceSpan';

export interface ProvenanceSpan {
  readonly replyId: string;
  readonly sessionId?: string;
  readonly charStart: number;
  readonly charEnd: number;
  readonly wordStart: number;
  readonly wordEnd: number;
  readonly lastWordSyllablesHeard: number;
  readonly lastWordSyllablesTotal: number;
  readonly playbackEndMs: number;
  readonly truncated: boolean;
}

export interface WordTimingEntry {
  readonly word: string;
  readonly startMs: number;
  readonly endMs: number;
}

export interface DeliveredTruncationResult {
  readonly replyId: string;
  readonly deliveredText: string;
  readonly unspokenTail: string;
  readonly provenanceSpan: ProvenanceSpan;
  readonly deliveredWordCount: number;
  readonly totalWordCount: number;
  readonly playbackMs: number;
  readonly truncatedMidWord: boolean;
}

interface AlignedWordToken {
  readonly word: string;
  readonly wordIndex: number;
  readonly charStart: number;
  readonly charEnd: number;
  readonly startMs: number;
  readonly endMs: number;
  readonly syllables: readonly string[];
}

interface ReplyLedgerEntry {
  readonly replyId: string;
  readonly sessionId?: string;
  fullText: string;
  wordRanges: Array<{ word: string; charStart: number; charEnd: number }>;
  tokens: AlignedWordToken[];
  cursor: number;
  playbackMs: number;
  pinnedBoundaryMs?: number;
}

export interface DeliveredBoundaryLedger {
  beginReply(replyId: string, fullText: string, sessionId?: string): void;
  appendText(replyId: string, chunk: string, sessionId?: string): void;
  recordWordTimings(replyId: string, timings: readonly WordTimingEntry[]): void;
  advancePlayback(replyId: string, emittedMs: number): void;
  emittedPlaybackMs: (replyId: string) => number | undefined;
  pinnedBoundaryMs: (replyId: string) => number | undefined;
  recordInterruptBoundary(
    replyId: string,
    playbackMs?: number
  ): DeliveredTruncationResult | undefined;
  truncateAtPlayback(replyId: string, playbackMs?: number): DeliveredTruncationResult | undefined;
  latestReplyId(): string | undefined;
}

const MAX_REPLIES_PER_SESSION = 32;
const VOWEL_GROUP = /[aeiouy]+/gi;

/** Deterministic syllable splitter preserving `splitWordSyllables(w).join('') === w`. */
function splitWordSyllables(word: string): string[] {
  if (word.length <= 3) return [word];
  const matches = [...word.matchAll(VOWEL_GROUP)];
  if (matches.length <= 1) return [word];
  const nuclei = matches.filter(
    (m, i) =>
      i !== matches.length - 1 ||
      !(m[0].toLowerCase() === 'e' && m.index + m[0].length === word.length)
  );
  if (nuclei.length <= 1) return [word];
  const cuts: number[] = [0];
  for (let i = 0; i < nuclei.length - 1; i++) {
    const curEnd = nuclei[i]!.index + nuclei[i]![0].length;
    const gap = nuclei[i + 1]!.index - curEnd;
    const splitAt = gap <= 1 ? curEnd : curEnd + Math.floor(gap / 2);
    if (splitAt > cuts[cuts.length - 1]! && splitAt < word.length) cuts.push(splitAt);
  }
  cuts.push(word.length);
  return cuts.slice(0, -1).map((start, i) => word.slice(start, cuts[i + 1]));
}

const scanWordRanges = (text: string) =>
  [...text.matchAll(/\S+/g)].map((m) => ({
    word: m[0],
    charStart: m.index,
    charEnd: m.index + m[0].length,
  }));

const normalizeWord = (w: string): string =>
  w.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');

/** Whether TASTE2_BOUNDARY_TRUNCATION is active (off by default). */
export function taste2BoundaryTruncationOn(env: Env = process.env): boolean {
  return flagOn('TASTE2_BOUNDARY_TRUNCATION', env);
}

function computeTruncation(entry: ReplyLedgerEntry, cutMs: number): DeliveredTruncationResult {
  let [charEnd, wordEnd, lastSylHeard, lastSylTotal] = [0, 0, 0, 0];
  let truncatedMidWord = false;
  for (const token of entry.tokens) {
    if (token.endMs <= cutMs) {
      [charEnd, wordEnd, lastSylHeard, lastSylTotal] = [
        token.charEnd,
        token.wordIndex + 1,
        token.syllables.length,
        token.syllables.length,
      ];
      truncatedMidWord = false;
      continue;
    }
    if (token.startMs < cutMs && cutMs < token.endMs) {
      const ratio = (cutMs - token.startMs) / Math.max(1, token.endMs - token.startMs);
      const totalSyl = token.syllables.length;
      const heardSyl = totalSyl > 1 ? Math.floor(ratio * totalSyl) : ratio >= 0.5 ? 1 : 0;
      if (heardSyl > 0) {
        charEnd = token.charStart + token.syllables.slice(0, heardSyl).join('').length;
        [wordEnd, lastSylHeard, lastSylTotal] = [token.wordIndex + 1, heardSyl, totalSyl];
        truncatedMidWord = heardSyl < totalSyl;
      }
    }
    break;
  }
  const deliveredText = entry.fullText.slice(0, charEnd);
  const totalWords = entry.wordRanges.length;
  const provenanceSpan: ProvenanceSpan = {
    replyId: entry.replyId,
    ...(entry.sessionId !== undefined && { sessionId: entry.sessionId }),
    charStart: 0,
    charEnd,
    wordStart: 0,
    wordEnd,
    lastWordSyllablesHeard: lastSylHeard,
    lastWordSyllablesTotal: lastSylTotal,
    playbackEndMs: cutMs,
    truncated: charEnd < entry.fullText.length,
  };
  log.info(
    {
      sessionId: entry.sessionId,
      replyId: entry.replyId,
      playbackMs: cutMs,
      deliveredWords: wordEnd,
      totalWords,
      deliveredChars: charEnd,
      totalChars: entry.fullText.length,
      truncatedMidWord,
      unspokenWords: Math.max(0, totalWords - wordEnd),
    },
    'TASTE2_BOUNDARY_TRUNCATED'
  );
  return {
    replyId: entry.replyId,
    deliveredText,
    unspokenTail: entry.fullText.slice(charEnd).trimStart(),
    provenanceSpan,
    deliveredWordCount: wordEnd,
    totalWordCount: totalWords,
    playbackMs: cutMs,
    truncatedMidWord,
  };
}

/** Create a session-scoped TASTE2 delivered-boundary ledger. */
export function createDeliveredBoundaryLedger(): DeliveredBoundaryLedger {
  const replies = new Map<string, ReplyLedgerEntry>();
  let lastReplyId: string | undefined;

  const ensureEntry = (replyId: string, sessionId?: string): ReplyLedgerEntry => {
    const existing = replies.get(replyId);
    if (existing) return existing;
    if (replies.size >= MAX_REPLIES_PER_SESSION) {
      const oldest = replies.keys().next().value;
      if (oldest !== undefined) replies.delete(oldest);
    }
    const created: ReplyLedgerEntry = {
      replyId,
      sessionId,
      fullText: '',
      wordRanges: [],
      tokens: [],
      cursor: 0,
      playbackMs: 0,
    };
    replies.set(replyId, created);
    lastReplyId = replyId;
    return created;
  };

  return {
    beginReply(replyId, fullText, sessionId) {
      const entry = ensureEntry(replyId, sessionId);
      entry.fullText = fullText;
      entry.wordRanges = scanWordRanges(fullText);
      entry.tokens = [];
      entry.cursor = 0;
      entry.playbackMs = 0;
      entry.pinnedBoundaryMs = undefined;
      lastReplyId = replyId;
    },

    appendText(replyId, chunk, sessionId) {
      const trimmed = chunk.trim();
      if (!trimmed) return;
      const entry = ensureEntry(replyId, sessionId);
      entry.fullText = entry.fullText ? `${entry.fullText} ${trimmed}` : trimmed;
      entry.wordRanges = scanWordRanges(entry.fullText);
      lastReplyId = replyId;
    },

    recordWordTimings(replyId, timings) {
      const entry = replies.get(replyId);
      if (!entry || timings.length === 0) return;
      for (const timing of timings) {
        const needle = normalizeWord(timing.word);
        if (!needle) continue;
        const limit = Math.min(entry.wordRanges.length, entry.cursor + 4);
        let idx = -1;
        for (let i = entry.cursor; i < limit; i++) {
          if (normalizeWord(entry.wordRanges[i]!.word) === needle) {
            idx = i;
            break;
          }
        }
        if (idx === -1 && entry.cursor < entry.wordRanges.length) idx = entry.cursor;
        if (idx === -1) continue;
        const range = entry.wordRanges[idx]!;
        entry.cursor = idx + 1;
        const startMs = Math.max(0, Math.round(timing.startMs));
        entry.tokens.push({
          word: range.word,
          wordIndex: idx,
          charStart: range.charStart,
          charEnd: range.charEnd,
          startMs,
          endMs: Math.max(startMs, Math.round(timing.endMs)),
          syllables: splitWordSyllables(range.word),
        });
      }
    },

    advancePlayback(replyId, emittedMs) {
      const entry = replies.get(replyId);
      if (entry && Number.isFinite(emittedMs) && emittedMs > entry.playbackMs) {
        entry.playbackMs = Math.round(emittedMs);
      }
    },

    emittedPlaybackMs: (replyId) => replies.get(replyId)?.playbackMs,

    pinnedBoundaryMs: (replyId) => replies.get(replyId)?.pinnedBoundaryMs,

    recordInterruptBoundary(replyId, playbackMs) {
      const entry = replies.get(replyId);
      if (!entry) return undefined;
      if (entry.pinnedBoundaryMs !== undefined) {
        return computeTruncation(entry, entry.pinnedBoundaryMs);
      }
      const cutMs = Math.max(
        0,
        Math.round(
          playbackMs !== undefined && Number.isFinite(playbackMs) ? playbackMs : entry.playbackMs
        )
      );
      entry.pinnedBoundaryMs = cutMs;
      return computeTruncation(entry, cutMs);
    },

    truncateAtPlayback(replyId, playbackMs) {
      const entry = replies.get(replyId);
      if (!entry) return undefined;
      const targetMs = playbackMs ?? entry.pinnedBoundaryMs ?? entry.playbackMs;
      return computeTruncation(entry, Math.max(0, Math.round(targetMs)));
    },

    latestReplyId: () => lastReplyId,
  };
}

const sessionLedgers = new WeakMap<object, DeliveredBoundaryLedger>();
const sessionIdLedgers = new Map<string, DeliveredBoundaryLedger>();

export function attachDeliveredBoundaryLedger(
  session: object,
  sessionId: string,
  ledger: DeliveredBoundaryLedger = createDeliveredBoundaryLedger(),
  env: Env = process.env
): () => void {
  if (!taste2BoundaryTruncationOn(env)) return () => {};
  sessionLedgers.set(session, ledger);
  sessionIdLedgers.set(sessionId, ledger);
  return () => {
    if (sessionLedgers.get(session) === ledger) sessionLedgers.delete(session);
    if (sessionIdLedgers.get(sessionId) === ledger) sessionIdLedgers.delete(sessionId);
  };
}
export const getDeliveredBoundaryLedger = (s: object | undefined) =>
  s ? sessionLedgers.get(s) : undefined;
export const getSessionBoundaryLedger = (id: string | undefined) =>
  id ? sessionIdLedgers.get(id) : undefined;
