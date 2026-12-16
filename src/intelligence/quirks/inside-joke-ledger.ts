/**
 * Instance-scoped Ontology-backed ledger for inside-joke callbacks and
 * Petty-Detail Winks (`preference_quirk`). Zero module-level mutable state,
 * zero PII logged, and strictly fail-closed on audience and suppression guards.
 *
 * @module intelligence/quirks/inside-joke-ledger
 */

import { createLogger } from '../../utils/safe-logger.js';

import {
  COOL_OFF_MS,
  formatHintNote,
  isGateOpen,
  isValidCallIndex,
  matchTagsForTurn,
  MAX_CALLBACKS,
  MAX_MISSES,
  MIN_CALL_GAP,
  normalizeEntry,
  normalizeTags,
  sanitizeCue,
  type InsideJokeEntry,
  type InsideJokeHint,
  type InsideJokeKind,
  type InsideJokeOntologyPort,
  type InsideJokeOutcome,
  type InsideJokeStatus,
  type QuirkGateSnapshot,
} from './inside-joke-rules.js';

export type { InsideJokeEntry, InsideJokeHint, InsideJokeOntologyPort, QuirkGateSnapshot };

const log = createLogger({ module: 'InsideJokeLedger' });

interface CaptureInput {
  readonly id: string;
  readonly cue: string;
  readonly topicTags?: readonly string[];
  readonly originAtMs: number;
  readonly gate: QuirkGateSnapshot | null | undefined;
  readonly minorHeld?: boolean;
}

interface SelectHintInput {
  readonly gate: QuirkGateSnapshot | null | undefined;
  readonly minorHeld?: boolean;
  readonly nowMs: number;
  readonly callIndex: number;
  readonly lastCallbackCallIndex?: number | null;
  readonly topicTags?: readonly string[];
  readonly utterance?: string;
}

interface LedgerOptions {
  readonly entries?: readonly InsideJokeEntry[];
  readonly lastCallbackCallIndex?: number | null;
  readonly port?: InsideJokeOntologyPort;
  readonly ownerKey?: string;
  readonly gatePredicate?: (snapshot: QuirkGateSnapshot) => boolean;
}

/** Instance-scoped inside-joke and Petty-Detail Wink ledger. */
export class InsideJokeLedger {
  static readonly COOL_OFF_MS = COOL_OFF_MS;
  static readonly MIN_CALL_GAP = MIN_CALL_GAP;
  static readonly MAX_CALLBACKS = MAX_CALLBACKS;
  static readonly MAX_MISSES = MAX_MISSES;

  private readonly entries = new Map<string, InsideJokeEntry>();
  private lastCallbackCallIndex: number | null = null;
  private readonly port?: InsideJokeOntologyPort;
  private readonly ownerKey?: string;
  private readonly gatePredicate?: (snapshot: QuirkGateSnapshot) => boolean;

  constructor(options: LedgerOptions = {}) {
    this.port = options.port;
    this.ownerKey = options.ownerKey;
    this.gatePredicate = options.gatePredicate;
    if (isValidCallIndex(options.lastCallbackCallIndex)) {
      this.lastCallbackCallIndex = options.lastCallbackCallIndex;
    }
    for (const raw of options.entries ?? []) this.ingestEntry(raw);
  }

  private ingestEntry(raw: InsideJokeEntry): void {
    const entry = normalizeEntry(raw);
    this.entries.set(entry.id, entry);
    if (isValidCallIndex(entry.lastCalledBackCallIndex)) {
      this.bumpLastCallIndex(entry.lastCalledBackCallIndex);
    }
  }

  private bumpLastCallIndex(callIndex: number): void {
    if (this.lastCallbackCallIndex === null || callIndex > this.lastCallbackCallIndex) {
      this.lastCallbackCallIndex = callIndex;
    }
  }

  private persist(label: string, entryId: string, task: () => void | Promise<void>): void {
    void Promise.resolve()
      .then(task)
      .catch((error: unknown) => {
        log.error(
          { entryId, error: error instanceof Error ? error.message : String(error) },
          label
        );
      });
  }

  async hydrate(): Promise<void> {
    if (!this.port || !this.ownerKey) return;
    const [nodes, storedIndex] = await Promise.all([
      this.port.listNodes(this.ownerKey),
      this.port.getLastCallbackCallIndex ? this.port.getLastCallbackCallIndex(this.ownerKey) : null,
    ]);
    for (const node of nodes) this.ingestEntry(node);
    if (isValidCallIndex(storedIndex)) this.bumpLastCallIndex(storedIndex);
  }

  getEntry = (id: string): InsideJokeEntry | undefined => this.entries.get(id);
  listEntries = (): readonly InsideJokeEntry[] => [...this.entries.values()];
  getLastCallbackCallIndex = (): number | null => this.lastCallbackCallIndex;

  captureInsideJoke(
    input: CaptureInput & { readonly laughVerified: boolean }
  ): InsideJokeEntry | null {
    if (input.laughVerified !== true) {
      log.debug({ reason: 'unverified_laugh' }, 'INSIDE_JOKE_CAPTURE_REJECTED');
      return null;
    }
    return this.storeCapture('inside_joke', input, true);
  }

  capturePreferenceQuirk(
    input: CaptureInput & { readonly topicTags: readonly string[] }
  ): InsideJokeEntry | null {
    return this.storeCapture('preference_quirk', input, false);
  }

  private storeCapture(
    kind: InsideJokeKind,
    input: CaptureInput,
    laughVerified: boolean
  ): InsideJokeEntry | null {
    if (!isGateOpen(input.gate, input.minorHeld, this.gatePredicate)) {
      log.debug({ reason: 'gate_blocked' }, 'INSIDE_JOKE_CAPTURE_REJECTED');
      return null;
    }
    const id = input.id.trim();
    const cue = sanitizeCue(input.cue);
    const topicTags = normalizeTags(input.topicTags);
    if (!id || !cue || !Number.isFinite(input.originAtMs)) return null;
    if (kind === 'preference_quirk' && topicTags.length === 0) return null;
    const entry: InsideJokeEntry = {
      id,
      kind,
      cue,
      topicTags,
      originAtMs: input.originAtMs,
      laughVerified,
      timesCalledBack: 0,
      missCount: 0,
      lastCalledBackAtMs: null,
      lastCalledBackCallIndex: null,
      status: 'active',
    };
    this.entries.set(id, entry);
    if (this.port && this.ownerKey) {
      const { port, ownerKey } = this;
      this.persist('INSIDE_JOKE_PORT_UPSERT_FAILED', id, async () => {
        await port.upsertNode(ownerKey, entry);
      });
    }
    log.info({ entryId: id, kind, tagCount: topicTags.length }, 'INSIDE_JOKE_CAPTURED');
    return entry;
  }

  private resolveLatestCallIndex(externalIndex: number | null | undefined): number | null {
    if (
      isValidCallIndex(externalIndex) &&
      (this.lastCallbackCallIndex === null || externalIndex > this.lastCallbackCallIndex)
    ) {
      return externalIndex;
    }
    return this.lastCallbackCallIndex;
  }

  private eligibleCandidate(
    entry: InsideJokeEntry,
    input: SelectHintInput
  ): { entry: InsideJokeEntry; matchedTags: readonly string[] } | null {
    if (
      entry.status !== 'active' ||
      entry.timesCalledBack >= MAX_CALLBACKS ||
      entry.missCount >= MAX_MISSES
    ) {
      return null;
    }
    const matchedTags = matchTagsForTurn(entry.topicTags, input.topicTags, input.utterance);
    if (entry.kind === 'preference_quirk') {
      return matchedTags.length > 0 ? { entry, matchedTags } : null;
    }
    if (!entry.laughVerified || input.nowMs - entry.originAtMs < COOL_OFF_MS) return null;
    return { entry, matchedTags };
  }

  selectHint(input: SelectHintInput): InsideJokeHint | null {
    if (!isGateOpen(input.gate, input.minorHeld, this.gatePredicate)) return null;
    if (!Number.isFinite(input.nowMs) || !isValidCallIndex(input.callIndex)) return null;
    const latest = this.resolveLatestCallIndex(input.lastCallbackCallIndex);
    if (latest !== null && input.callIndex - latest < MIN_CALL_GAP) {
      log.debug({ reason: 'call_cap', callIndex: input.callIndex }, 'INSIDE_JOKE_SKIPPED');
      return null;
    }
    const eligible: Array<{ entry: InsideJokeEntry; matchedTags: readonly string[] }> = [];
    for (const entry of this.entries.values()) {
      const candidate = this.eligibleCandidate(entry, input);
      if (candidate) eligible.push(candidate);
    }
    eligible.sort(
      (a, b) =>
        b.matchedTags.length - a.matchedTags.length ||
        a.entry.timesCalledBack - b.entry.timesCalledBack ||
        a.entry.originAtMs - b.entry.originAtMs ||
        a.entry.id.localeCompare(b.entry.id)
    );
    const chosen = eligible.at(0);
    if (chosen === undefined) return null;
    const { entry, matchedTags } = chosen;
    log.info(
      { entryId: entry.id, kind: entry.kind, matchedTagCount: matchedTags.length },
      'INSIDE_JOKE_SELECTED'
    );
    return {
      entryId: entry.id,
      kind: entry.kind,
      cue: entry.cue,
      matchedTags,
      promptNote: formatHintNote(entry.kind, entry.cue),
    };
  }

  recordOutcome(
    entryId: string,
    outcome: InsideJokeOutcome,
    meta: { readonly callIndex: number; readonly nowMs: number }
  ): InsideJokeEntry | null {
    const prev = this.entries.get(entryId);
    if (!prev || !Number.isFinite(meta.nowMs) || !isValidCallIndex(meta.callIndex)) return null;
    const timesCalledBack = prev.timesCalledBack + 1;
    const missCount = outcome === 'missed' ? prev.missCount + 1 : prev.missCount;
    const status: InsideJokeStatus =
      timesCalledBack >= MAX_CALLBACKS || missCount >= MAX_MISSES ? 'retired' : prev.status;
    const updated: InsideJokeEntry = {
      ...prev,
      timesCalledBack,
      missCount,
      lastCalledBackAtMs: meta.nowMs,
      lastCalledBackCallIndex: meta.callIndex,
      status,
    };
    this.entries.set(entryId, updated);
    this.bumpLastCallIndex(meta.callIndex);
    if (this.port && this.ownerKey) {
      const { port, ownerKey } = this;
      const callIndex = this.lastCallbackCallIndex;
      this.persist('INSIDE_JOKE_PORT_UPSERT_FAILED', entryId, async () => {
        await port.upsertNode(ownerKey, updated);
      });
      if (port.setLastCallbackCallIndex && callIndex !== null) {
        const save = port.setLastCallbackCallIndex.bind(port);
        this.persist('INSIDE_JOKE_PORT_META_FAILED', entryId, async () => {
          await save(ownerKey, callIndex);
        });
      }
    }
    log.info(
      { entryId, kind: updated.kind, outcome, timesCalledBack, missCount, status },
      'INSIDE_JOKE_OUTCOME'
    );
    return updated;
  }
}
