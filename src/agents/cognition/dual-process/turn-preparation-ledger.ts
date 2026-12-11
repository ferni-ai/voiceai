/**
 * Shared TurnPreparationLedger for Heartbeat Speculative Thinkers.
 *
 * Tracks concurrent mid-utterance speculative jobs (K <= 3), validates ready
 * results against the final EOT transcript so diverged/stale context is never
 * spoken, and supports immediate abort on Loop-1 safety signals.
 *
 * @module agents/cognition/dual-process/turn-preparation-ledger
 */
import { createLogger } from '../../../utils/safe-logger.js';

const log = createLogger({ module: 'TurnPreparationLedger' });

type SpeculativeJobStatus = 'pending' | 'ready' | 'validated' | 'discarded' | 'aborted';

interface SpeculativeEntry {
  readonly id: string;
  readonly turnNumber: number;
  readonly toolName: string;
  readonly domain: string;
  readonly partialTranscript: string;
  readonly anchorTokens: readonly string[];
  status: SpeculativeJobStatus;
  summary?: string;
  confidence?: number;
  provenanceRef?: string;
  readonly startedAtMs: number;
  completedAtMs?: number;
  readonly controller: AbortController;
}

export interface ValidatedSpeculativeHit {
  readonly id: string;
  readonly toolName: string;
  readonly domain: string;
  readonly summary: string;
  readonly confidence: number;
  readonly provenanceRef: string;
  readonly overlapRatio: number;
}

export interface EotValidationResult {
  readonly turnNumber: number;
  readonly validated: readonly ValidatedSpeculativeHit[];
  readonly discardedIds: readonly string[];
  readonly abortedInFlightIds: readonly string[];
}

export interface LedgerStats {
  readonly registered: number;
  readonly completed: number;
  readonly validated: number;
  readonly discarded: number;
  readonly aborted: number;
  readonly activeSlots: number;
}

interface RegisterJobInput {
  readonly turnNumber: number;
  readonly toolName: string;
  readonly domain: string;
  readonly partialTranscript: string;
}

interface CompletedJobOutput {
  readonly summary: string;
  readonly confidence: number;
  readonly provenanceRef: string;
}

const STOPWORDS = new Set(
  'the,and,for,that,this,with,have,from,about,what,can,you,just,hey,ferni,please,could,would,are,was'.split(
    ','
  )
);

const PIVOT_PATTERN =
  /\b(actually\s+never\s*mind|never\s*mind|wait\s+no|forget\s+(?:that|it)|scratch\s+that|changed\s+my\s+mind|no\s+wait|instead\s+of\s+that)\b/i;

function contentTokens(text: string): string[] {
  const raw = text.toLowerCase().match(/[a-z0-9']{3,}/g) ?? [];
  return [...new Set(raw.filter((w) => !STOPWORDS.has(w)))];
}

function hasPostPartialPivot(partial: string, finalText: string): boolean {
  const normFinal = finalText.toLowerCase().replace(/\s+/g, ' ').trim();
  const normPartial = partial.toLowerCase().replace(/\s+/g, ' ').trim();
  const suffix = normFinal.startsWith(normPartial)
    ? normFinal.slice(normPartial.length)
    : normFinal;
  return PIVOT_PATTERN.test(suffix);
}

function overlapRatio(anchorTokens: readonly string[], finalTokens: ReadonlySet<string>): number {
  if (anchorTokens.length === 0) return 0;
  let shared = 0;
  for (const token of anchorTokens) if (finalTokens.has(token)) shared++;
  return shared / anchorTokens.length;
}

export class TurnPreparationLedger {
  private readonly sessionId: string;
  private readonly maxConcurrentSlots: number;
  private readonly minOverlapRatio: number;
  private readonly now: () => number;
  private currentTurn = 0;
  private seq = 0;
  private readonly entries = new Map<string, SpeculativeEntry>();
  private counters = { registered: 0, completed: 0, validated: 0, discarded: 0, aborted: 0 };

  constructor(opts: {
    sessionId: string;
    maxConcurrentSlots?: number;
    minOverlapRatio?: number;
    now?: () => number;
  }) {
    this.sessionId = opts.sessionId;
    this.maxConcurrentSlots = opts.maxConcurrentSlots ?? 3;
    this.minOverlapRatio = opts.minOverlapRatio ?? 0.5;
    this.now = opts.now ?? Date.now;
  }

  /** Advances to a new turn, aborting any lingering in-flight jobs from older turns. */
  beginTurn(turnNumber: number): void {
    if (turnNumber === this.currentTurn) return;
    for (const entry of this.entries.values()) {
      if (entry.turnNumber < turnNumber && entry.status === 'pending') {
        entry.controller.abort();
        entry.status = 'aborted';
        this.counters.aborted++;
      }
    }
    this.currentTurn = turnNumber;
  }

  hasDomainInTurn(turnNumber: number, domain: string): boolean {
    for (const entry of this.entries.values()) {
      if (
        entry.turnNumber === turnNumber &&
        entry.domain === domain &&
        entry.status !== 'aborted'
      ) {
        return true;
      }
    }
    return false;
  }

  activeSlotCount(turnNumber: number = this.currentTurn): number {
    let active = 0;
    for (const entry of this.entries.values()) {
      if (entry.turnNumber === turnNumber && entry.status === 'pending') active++;
    }
    return active;
  }

  /** Registers a speculative job if under K <= maxConcurrentSlots; returns null at cap. */
  register(input: RegisterJobInput): { id: string; signal: AbortSignal } | null {
    this.beginTurn(input.turnNumber);
    if (this.activeSlotCount(input.turnNumber) >= this.maxConcurrentSlots) return null;
    const id = `spec_${input.turnNumber}_${++this.seq}`;
    const controller = new AbortController();
    this.entries.set(id, {
      id,
      turnNumber: input.turnNumber,
      toolName: input.toolName,
      domain: input.domain,
      partialTranscript: input.partialTranscript,
      anchorTokens: contentTokens(input.partialTranscript),
      status: 'pending',
      startedAtMs: this.now(),
      controller,
    });
    this.counters.registered++;
    return { id, signal: controller.signal };
  }

  complete(id: string, output: CompletedJobOutput): boolean {
    const entry = this.entries.get(id);
    if (!entry || entry.status !== 'pending' || entry.controller.signal.aborted) return false;
    entry.status = 'ready';
    entry.summary = output.summary.trim().slice(0, 320);
    entry.confidence = Math.max(0, Math.min(1, output.confidence));
    entry.provenanceRef = output.provenanceRef;
    entry.completedAtMs = this.now();
    this.counters.completed++;
    return true;
  }

  fail(id: string): void {
    const entry = this.entries.get(id);
    if (!entry || entry.status !== 'pending') return;
    entry.status = 'discarded';
    this.counters.discarded++;
  }

  /** Validates speculative hits against final EOT transcript; discards stale/diverged jobs. */
  validateAtEot(turnNumber: number, finalTranscript: string): EotValidationResult {
    const finalTokens = new Set(contentTokens(finalTranscript));
    const validated: ValidatedSpeculativeHit[] = [];
    const discardedIds: string[] = [];
    const abortedInFlightIds: string[] = [];

    for (const entry of this.entries.values()) {
      if (entry.turnNumber !== turnNumber) continue;
      if (entry.status === 'aborted' || entry.status === 'discarded') continue;
      const ratio = overlapRatio(entry.anchorTokens, finalTokens);
      const aligned =
        !hasPostPartialPivot(entry.partialTranscript, finalTranscript) &&
        ratio >= this.minOverlapRatio;

      if (entry.status === 'pending') {
        entry.controller.abort();
        entry.status = 'discarded';
        this.counters.discarded++;
        abortedInFlightIds.push(entry.id);
        discardedIds.push(entry.id);
        continue;
      }

      if (entry.status === 'ready' && aligned && entry.summary && entry.provenanceRef) {
        entry.status = 'validated';
        this.counters.validated++;
        validated.push({
          id: entry.id,
          toolName: entry.toolName,
          domain: entry.domain,
          summary: entry.summary,
          confidence: entry.confidence ?? 0.7,
          provenanceRef: entry.provenanceRef,
          overlapRatio: Math.round(ratio * 100) / 100,
        });
      } else {
        entry.status = 'discarded';
        this.counters.discarded++;
        discardedIds.push(entry.id);
      }
    }

    log.info(
      {
        sessionId: this.sessionId,
        turnNumber,
        validatedCount: validated.length,
        discardedCount: discardedIds.length,
        abortedInFlightCount: abortedInFlightIds.length,
      },
      'LEDGER_EOT_VALIDATED'
    );
    return { turnNumber, validated, discardedIds, abortedInFlightIds };
  }

  /** Returns only EOT-validated hits for `turnNumber` (never unvalidated/discarded entries). */
  getValidatedHits(turnNumber: number = this.currentTurn): readonly ValidatedSpeculativeHit[] {
    const hits: ValidatedSpeculativeHit[] = [];
    for (const e of this.entries.values()) {
      if (e.turnNumber === turnNumber && e.status === 'validated' && e.summary && e.provenanceRef) {
        hits.push({
          id: e.id,
          toolName: e.toolName,
          domain: e.domain,
          summary: e.summary,
          confidence: e.confidence ?? 0.7,
          provenanceRef: e.provenanceRef,
          overlapRatio: 1,
        });
      }
    }
    return hits;
  }

  /** Aborts all active and ready entries immediately (e.g. Loop-1 safety abort). */
  abortAll(reason: string): number {
    let abortedCount = 0;
    for (const entry of this.entries.values()) {
      if (entry.status === 'pending' || entry.status === 'ready' || entry.status === 'validated') {
        entry.controller.abort();
        entry.status = 'aborted';
        this.counters.aborted++;
        abortedCount++;
      }
    }
    log.info(
      { sessionId: this.sessionId, turnNumber: this.currentTurn, abortedCount, reason },
      'LEDGER_ABORTED'
    );
    return abortedCount;
  }

  stats(): LedgerStats {
    return { ...this.counters, activeSlots: this.activeSlotCount() };
  }
}
