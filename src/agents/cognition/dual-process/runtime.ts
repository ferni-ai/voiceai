/**
 * 3-Loop Dual-Process Voice Cognition Runtime.
 *
 * Coordinates:
 * - Loop 1: <150ms single-pass Turn N classifier + <15ms knowledge-boundary router
 * - Loop 2: Heartbeat Speculative Thinker (Delta=600ms, K<=3 read-only slots)
 * - Loop 3: Async System-2 Deliberator v2 clause-boundary insight envelopes
 * - Read-only subscription to Loop-1 safety abort events for immediate cancellation
 *
 * Off by default (DUAL_PROCESS_COGNITION & HEARTBEAT_SPECULATIVE_THINKER).
 *
 * @module agents/cognition/dual-process/runtime
 */
import { flagOn, type Env } from '../../../config/env-flag.js';
import {
  classifyTurnSinglePass,
  type SinglePassClassifierOptions,
  type SinglePassTurnClassification,
} from '../../../understanding/index.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { TURN_CONTEXT_HEADER } from '../../multi-agent/turn-context-header.js';
import { getDeliberator } from '../../personas/deliberation.js';
import { LOOP1_SAFETY_ABORT_EVENT } from './deliberator-v2.js';
import {
  DEFAULT_HEARTBEAT_INTERVAL_MS,
  HeartbeatThinker,
  MAX_CONCURRENT_THINKER_SLOTS,
  type SpeculativePlanner,
  type SpeculativeToolExecutor,
} from './heartbeat-thinker.js';
import {
  injectAtClauseBoundary,
  type ClauseBoundaryInjection,
  type System2InsightEnvelope,
} from './insight-envelope.js';
import {
  routeKnowledgeBoundary,
  type KnowledgeBoundaryDecision,
} from './knowledge-boundary-router.js';
import {
  TurnPreparationLedger,
  type EotValidationResult,
  type LedgerStats,
} from './turn-preparation-ledger.js';

const log = createLogger({ module: 'DualProcessRuntime' });

function dualProcessEnabled(env: Env = process.env): boolean {
  return flagOn('DUAL_PROCESS_COGNITION', env);
}

function heartbeatThinkerEnabled(env: Env = process.env): boolean {
  return flagOn('HEARTBEAT_SPECULATIVE_THINKER', env);
}

interface DualProcessTurnSnapshot {
  readonly turnNumber: number;
  readonly classification: SinglePassTurnClassification;
  readonly decision: KnowledgeBoundaryDecision;
  readonly validation: EotValidationResult;
  readonly clauseInjection: ClauseBoundaryInjection | null;
}

interface DualProcessRuntimeOptions {
  readonly sessionId: string;
  readonly enableHeartbeat?: boolean;
  readonly heartbeatIntervalMs?: number;
  readonly maxConcurrentSlots?: number;
  readonly executor?: SpeculativeToolExecutor;
  readonly planner?: SpeculativePlanner;
  readonly classifierOptions?: SinglePassClassifierOptions;
  readonly peekSystem2Envelope?: () => System2InsightEnvelope | null;
  readonly onSafetyAbort?: () => void;
}

const noopExecutor: SpeculativeToolExecutor = async () => null;

class DualProcessRuntime {
  private readonly sessionId: string;
  private readonly ledger: TurnPreparationLedger;
  private readonly heartbeat: HeartbeatThinker | null;
  private readonly classifierOptions: SinglePassClassifierOptions | undefined;
  private readonly peekSystem2Envelope: (() => System2InsightEnvelope | null) | undefined;
  private readonly onSafetyAbort: (() => void) | undefined;

  private currentTurn = 1;
  private latestSnapshot: DualProcessTurnSnapshot | null = null;
  private abortedTurn = -1;

  constructor(opts: DualProcessRuntimeOptions) {
    this.sessionId = opts.sessionId;
    this.classifierOptions = opts.classifierOptions;
    this.peekSystem2Envelope = opts.peekSystem2Envelope;
    this.onSafetyAbort = opts.onSafetyAbort;
    this.ledger = new TurnPreparationLedger({
      sessionId: opts.sessionId,
      maxConcurrentSlots: opts.maxConcurrentSlots ?? MAX_CONCURRENT_THINKER_SLOTS,
    });
    this.heartbeat = opts.enableHeartbeat
      ? new HeartbeatThinker({
          sessionId: opts.sessionId,
          ledger: this.ledger,
          executor: opts.executor ?? noopExecutor,
          planner: opts.planner,
          intervalMs: opts.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS,
          maxConcurrentSlots: opts.maxConcurrentSlots ?? MAX_CONCURRENT_THINKER_SLOTS,
          classifierOptions: opts.classifierOptions,
        })
      : null;
  }

  /** Feeds mid-utterance partial ASR to Loop 2 Heartbeat Thinker. */
  onPartialTranscript(partialText: string): void {
    if (!partialText.trim() || this.abortedTurn === this.currentTurn) return;
    this.heartbeat?.onPartialTranscript(partialText, this.currentTurn);
  }

  /**
   * Runs single-pass Turn N classification (<150ms), validates speculative
   * ledger hits against final EOT text, and routes Loop-1 delegation synchronously.
   */
  async onFinalTranscript(
    finalText: string,
    spokenBuffer = ''
  ): Promise<DualProcessTurnSnapshot | null> {
    const trimmed = finalText.trim();
    if (!trimmed) return null;
    const turnNumber = this.currentTurn;
    const classification = await classifyTurnSinglePass(
      { turnText: trimmed, turnNumber },
      this.classifierOptions
    );
    const validation = this.heartbeat
      ? this.heartbeat.onEndOfTurn(trimmed)
      : this.ledger.validateAtEot(turnNumber, trimmed);
    const decision = routeKnowledgeBoundary(classification, validation.validated);
    const envelope =
      this.abortedTurn === turnNumber ? null : (this.peekSystem2Envelope?.() ?? null);
    const clauseInjection = envelope ? injectAtClauseBoundary(spokenBuffer, envelope) : null;

    const snapshot: DualProcessTurnSnapshot = {
      turnNumber,
      classification,
      decision,
      validation,
      clauseInjection,
    };
    this.latestSnapshot = snapshot;
    this.currentTurn++;
    log.info(
      {
        sessionId: this.sessionId,
        turnNumber,
        intent: classification.intent,
        route: decision.route,
        validatedHits: validation.validated.length,
        hasEnvelope: Boolean(clauseInjection),
      },
      'DUAL_PROCESS_TURN_READY'
    );
    return snapshot;
  }

  /** Immediately aborts all speculative & System-2 work on a Loop-1 safety decision. */
  abortOnSafetySignal(action: string | undefined): boolean {
    if (!action || action === 'pass') return false;
    this.abortedTurn = this.currentTurn;
    const abortedCount = this.heartbeat
      ? this.heartbeat.abort('loop1_safety_abort')
      : this.ledger.abortAll('loop1_safety_abort');
    this.onSafetyAbort?.();
    log.info(
      { sessionId: this.sessionId, turnNumber: this.currentTurn, action, abortedCount },
      'DUAL_PROCESS_SAFETY_ABORT'
    );
    return true;
  }

  /** Returns current-turn N intelligence synchronously (0-turn lag). */
  getCurrentTurnIntelligence(): DualProcessTurnSnapshot | null {
    return this.latestSnapshot;
  }

  getHeartbeat(): HeartbeatThinker | null {
    return this.heartbeat;
  }

  getLedgerStats(): LedgerStats {
    return this.ledger.stats();
  }

  dispose(): void {
    this.heartbeat?.dispose();
    if (!this.heartbeat) this.ledger.abortAll('session_disposed');
  }
}

const runtimes = new WeakMap<object, DualProcessRuntime>();

interface EventSubscribable {
  on?: (event: string, fn: (ev: unknown) => void) => unknown;
  off?: (event: string, fn: (ev: unknown) => void) => unknown;
}

export interface InstallDualProcessInput {
  readonly session: object;
  readonly sessionId: string;
  readonly cleanupFunctions: Array<() => void>;
  readonly env?: Env;
  readonly executor?: SpeculativeToolExecutor;
  readonly planner?: SpeculativePlanner;
  readonly classifierOptions?: SinglePassClassifierOptions;
}

/**
 * Installs the 3-loop dual-process runtime on a live AgentSession.
 * Returns null when both DUAL_PROCESS_COGNITION and HEARTBEAT_SPECULATIVE_THINKER are off.
 */
export function installDualProcessCognition(input: InstallDualProcessInput): {
  onTranscript(transcript: string, isFinal: boolean): void;
  onFinalTranscript(
    finalText: string,
    spokenBuffer?: string
  ): Promise<DualProcessTurnSnapshot | null>;
  getCurrentTurnIntelligence(): DualProcessTurnSnapshot | null;
  getHeartbeat(): HeartbeatThinker | null;
  getLedgerStats(): LedgerStats;
} | null {
  const env = input.env ?? process.env;
  const dualOn = dualProcessEnabled(env);
  const heartbeatOn = heartbeatThinkerEnabled(env);
  if (!dualOn && !heartbeatOn) return null;

  const runtime = new DualProcessRuntime({
    sessionId: input.sessionId,
    enableHeartbeat: heartbeatOn,
    executor: input.executor,
    planner: input.planner,
    classifierOptions: input.classifierOptions,
    peekSystem2Envelope: () => getDeliberator(input.session)?.peekEnvelope() ?? null,
    onSafetyAbort: () => getDeliberator(input.session)?.hold(),
  });
  runtimes.set(input.session, runtime);

  const emitter = input.session as EventSubscribable;
  const onSafetyEvent = (ev: unknown): void => {
    const action = (ev as { action?: string } | undefined)?.action;
    runtime.abortOnSafetySignal(action);
  };
  emitter.on?.(LOOP1_SAFETY_ABORT_EVENT, onSafetyEvent);
  input.cleanupFunctions.push(() => {
    emitter.off?.(LOOP1_SAFETY_ABORT_EVENT, onSafetyEvent);
    runtime.dispose();
    runtimes.delete(input.session);
  });

  // The turn ends when the caller's words are committed to the chat, not at each STT final:
  // ink-2 sends several finals in one utterance, and closing on the first would validate and
  // stop the heartbeat mid-sentence.
  const finals: string[] = [];
  const onItem = (ev: unknown): void => {
    const item = (ev as { item?: { role?: string; textContent?: string } } | undefined)?.item;
    if (item?.role !== 'user' || item.textContent?.startsWith(TURN_CONTEXT_HEADER)) return;
    const words = (item.textContent ?? finals.join(' ')).trim();
    finals.length = 0;
    if (words) void runtime.onFinalTranscript(words);
  };
  emitter.on?.('conversation_item_added', onItem);
  input.cleanupFunctions.push(() => emitter.off?.('conversation_item_added', onItem));
  return {
    onTranscript(transcript: string, isFinal: boolean): void {
      const turnText = [...finals, transcript].join(' ').trim();
      if (!turnText) return;
      if (isFinal) finals.push(transcript);
      runtime.onPartialTranscript(turnText);
    },
    onFinalTranscript: (finalText, spokenBuffer) =>
      runtime.onFinalTranscript(finalText, spokenBuffer),
    getCurrentTurnIntelligence: () => runtime.getCurrentTurnIntelligence(),
    getHeartbeat: () => runtime.getHeartbeat(),
    getLedgerStats: () => runtime.getLedgerStats(),
  };
}
