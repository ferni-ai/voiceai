/**
 * Heartbeat Speculative Thinker (Loop 2: Delta=600ms, K<=3 concurrent slots).
 *
 * While the caller speaks, reads partial ASR + shared TurnPreparationLedger,
 * dispatches strictly read-only speculative lookups/BDI framing guarded by
 * assertReadOnlyTool, validates hits against final EOT transcript, and aborts
 * immediately on Loop-1 safety signals.
 *
 * @module agents/cognition/dual-process/heartbeat-thinker
 */
import {
  classifyTurnSinglePass,
  type ReadOnlyLookupHint,
  type SinglePassClassifierOptions,
  type SinglePassTurnClassification,
} from '../../../understanding/index.js';
import { createLogger } from '../../../utils/safe-logger.js';
import {
  assertReadOnlyTool,
  executeReadOnlyGuarded,
  ReadOnlyToolViolationError,
  type ReadOnlyToolSpec,
} from './read-only-guard.js';
import { type EotValidationResult, type TurnPreparationLedger } from './turn-preparation-ledger.js';

const log = createLogger({ module: 'HeartbeatThinker' });

export const DEFAULT_HEARTBEAT_INTERVAL_MS = 600;
export const MAX_CONCURRENT_THINKER_SLOTS = 3;

export interface SpeculativePlanItem {
  readonly spec: ReadOnlyToolSpec;
  readonly domain: string;
  readonly queryHint: string;
}

export type SpeculativeToolExecutor = (
  request: {
    readonly toolName: string;
    readonly domain: string;
    readonly turnNumber: number;
    readonly queryHint: string;
  },
  signal: AbortSignal
) => Promise<{
  readonly summary: string;
  readonly confidence: number;
  readonly provenanceRef: string;
} | null>;

export type SpeculativePlanner = (
  classification: SinglePassTurnClassification,
  partialText: string
) => readonly SpeculativePlanItem[];

export interface HeartbeatThinkerOptions {
  readonly sessionId: string;
  readonly ledger: TurnPreparationLedger;
  readonly executor: SpeculativeToolExecutor;
  readonly planner?: SpeculativePlanner;
  readonly intervalMs?: number;
  readonly maxConcurrentSlots?: number;
  readonly classifierOptions?: SinglePassClassifierOptions;
}

const HINT_TO_TOOL: Readonly<Record<ReadOnlyLookupHint, ReadOnlyToolSpec>> = {
  calendar: { name: 'readCalendar', readOnly: true },
  email: { name: 'readGmail', readOnly: true },
  finance: { name: 'getFinanceSnapshot', readOnly: true },
  episodes: { name: 'recallEpisodes', readOnly: true },
  contacts: { name: 'lookupContact', readOnly: true },
  tasks: { name: 'listTasks', readOnly: true },
  weather: { name: 'getWeather', readOnly: true },
};

const BDI_TOOL: ReadOnlyToolSpec = { name: 'readBdiFraming', readOnly: true };

/** Default planner: maps lookup hints and deep turns to strictly read-only tools. */
function defaultSpeculativePlanner(
  classification: SinglePassTurnClassification,
  partialText: string
): readonly SpeculativePlanItem[] {
  const items: SpeculativePlanItem[] = [];
  for (const hint of classification.lookupHints) {
    items.push({
      spec: HINT_TO_TOOL[hint],
      domain: hint,
      queryHint: partialText.slice(0, 120),
    });
  }
  if (items.length === 0 && classification.knowledgeBoundary === 'deep_deliberation') {
    items.push({
      spec: BDI_TOOL,
      domain: 'bdi_framing',
      queryHint: partialText.slice(0, 120),
    });
  }
  return items;
}

const wordCount = (text: string): number => (text.trim() ? text.trim().split(/\s+/).length : 0);

export class HeartbeatThinker {
  private readonly sessionId: string;
  private readonly ledger: TurnPreparationLedger;
  private readonly executor: SpeculativeToolExecutor;
  private readonly planner: SpeculativePlanner;
  private readonly intervalMs: number;
  private readonly maxConcurrentSlots: number;
  private readonly classifierOptions: SinglePassClassifierOptions | undefined;

  private timer: ReturnType<typeof setInterval> | null = null;
  private currentTurn = 0;
  private latestPartial = '';
  private lastTickWordCount = 0;
  private abortedTurn = -1;
  private inFlightPromises = new Set<Promise<void>>();

  constructor(opts: HeartbeatThinkerOptions) {
    this.sessionId = opts.sessionId;
    this.ledger = opts.ledger;
    this.executor = opts.executor;
    this.planner = opts.planner ?? defaultSpeculativePlanner;
    this.intervalMs = opts.intervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
    this.maxConcurrentSlots = Math.min(
      opts.maxConcurrentSlots ?? MAX_CONCURRENT_THINKER_SLOTS,
      MAX_CONCURRENT_THINKER_SLOTS
    );
    this.classifierOptions = opts.classifierOptions;
  }

  /** Receives partial ASR while caller speaks and maintains the Delta=600ms heartbeat. */
  onPartialTranscript(partialText: string, turnNumber: number): void {
    const trimmed = partialText.trim();
    if (!trimmed) return;
    if (turnNumber !== this.currentTurn) {
      this.currentTurn = turnNumber;
      this.lastTickWordCount = 0;
      this.ledger.beginTurn(turnNumber);
    }
    if (this.abortedTurn === turnNumber) return;
    this.latestPartial = trimmed;
    if (!this.timer) {
      this.timer = setInterval(() => {
        void this.tick().catch((err: unknown) => {
          log.warn(
            {
              sessionId: this.sessionId,
              turnNumber: this.currentTurn,
              violation: err instanceof ReadOnlyToolViolationError,
              error: String(err),
            },
            'HEARTBEAT_TICK_REJECTED'
          );
        });
      }, this.intervalMs);
    }
  }

  /** Dispatches a single speculative job after enforcing the hard read-only guard. */
  dispatchSpeculative(
    item: SpeculativePlanItem,
    partialText: string,
    turnNumber: number
  ): Promise<void> | null {
    assertReadOnlyTool(item.spec);
    if (this.abortedTurn === turnNumber) return null;
    if (this.ledger.hasDomainInTurn(turnNumber, item.domain)) return null;
    if (this.ledger.activeSlotCount(turnNumber) >= this.maxConcurrentSlots) return null;

    const slot = this.ledger.register({
      turnNumber,
      toolName: item.spec.name,
      domain: item.domain,
      partialTranscript: partialText,
    });
    if (!slot) return null;

    const task = executeReadOnlyGuarded(
      item.spec,
      (signal) =>
        this.executor(
          {
            toolName: item.spec.name,
            domain: item.domain,
            turnNumber,
            queryHint: item.queryHint,
          },
          signal
        ),
      slot.signal
    )
      .then((output) => {
        if (output && !slot.signal.aborted && this.abortedTurn !== turnNumber) {
          this.ledger.complete(slot.id, output);
        } else {
          this.ledger.fail(slot.id);
        }
      })
      .catch(() => {
        this.ledger.fail(slot.id);
      })
      .finally(() => {
        this.inFlightPromises.delete(task);
      });

    this.inFlightPromises.add(task);
    return task;
  }

  /** Runs one heartbeat cycle against the latest partial ASR. */
  async tick(): Promise<number> {
    const partial = this.latestPartial;
    const turnNumber = this.currentTurn;
    if (!partial || this.abortedTurn === turnNumber) return 0;
    const words = wordCount(partial);
    if (words < 3 || words === this.lastTickWordCount) return 0;
    this.lastTickWordCount = words;

    const classification = await classifyTurnSinglePass(
      { turnText: partial, turnNumber },
      this.classifierOptions
    );
    if (this.abortedTurn === turnNumber || turnNumber !== this.currentTurn) return 0;

    const plan = this.planner(classification, partial);
    let dispatched = 0;
    for (const item of plan) {
      if (this.ledger.activeSlotCount(turnNumber) >= this.maxConcurrentSlots) break;
      const started = this.dispatchSpeculative(item, partial, turnNumber);
      if (started) dispatched++;
    }

    log.info(
      {
        sessionId: this.sessionId,
        turnNumber,
        dispatchedCount: dispatched,
        activeSlots: this.ledger.activeSlotCount(turnNumber),
      },
      'HEARTBEAT_TICK'
    );
    return dispatched;
  }

  /** Stops mid-utterance heartbeat and validates ledger entries against final EOT text. */
  onEndOfTurn(finalTranscript: string): EotValidationResult {
    this.stopTimer();
    const result = this.ledger.validateAtEot(this.currentTurn, finalTranscript);
    this.latestPartial = '';
    this.lastTickWordCount = 0;
    return result;
  }

  /** Immediately stops heartbeat and cancels all speculative jobs (e.g. Loop-1 safety abort). */
  abort(reason: string): number {
    this.stopTimer();
    this.abortedTurn = this.currentTurn;
    this.latestPartial = '';
    const abortedCount = this.ledger.abortAll(reason);
    log.info(
      { sessionId: this.sessionId, turnNumber: this.currentTurn, abortedCount, reason },
      'HEARTBEAT_ABORTED'
    );
    return abortedCount;
  }

  async settleInFlight(): Promise<void> {
    await Promise.allSettled([...this.inFlightPromises]);
  }

  dispose(): void {
    this.stopTimer();
    this.ledger.abortAll('session_disposed');
  }

  private stopTimer(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }
}
