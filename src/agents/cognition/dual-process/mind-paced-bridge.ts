/**
 * Mind-Paced Speaking / ConvFill Bridge.
 *
 * Decouples continuous background CoT/tool formulation from streaming speech
 * articulation (<400ms conversational turn latency), coordinating with
 * never-silent-tool-wait.ts and cartesia-cascade.ts.
 *
 * Off by default (MIND_PACED_SPEAKING_BRIDGE).
 *
 * @module agents/cognition/dual-process/mind-paced-bridge
 */
import { flagOn, type Env } from '../../../config/env-flag.js';
import { spontaneousLineOr } from '../../../speech/spontaneous/index.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { type AsyncToolDispatcher } from './async-tool-dispatcher.js';
import type { CallbackFusionResult } from './tool-partition.js';

const log = createLogger({ module: 'MindPacedBridge' });

const DEFAULT_TURN_LATENCY_BUDGET_MS = 400;

interface FormulationSegment {
  readonly turnNumber: number;
  readonly text: string;
  readonly source: 'cot' | 'tool_callback';
  readonly isFinal: boolean;
}

interface ArticulationStartResult {
  readonly turnNumber: number;
  readonly pacingMode: 'direct_formulated' | 'convfill_bridge' | 'aborted';
  readonly utterance: string;
  readonly firstArticulationMs: number;
  readonly withinTurnBudget: boolean;
}

interface MindPacedFrame {
  readonly turnNumber: number;
  readonly spokenSegments: readonly string[];
  readonly callbackFusion: CallbackFusionResult | null;
  readonly callerSpeaking: boolean;
  readonly remainingFormulated: number;
  readonly remainingCallbacks: number;
}

interface MindPacedStats {
  readonly turnsArticulated: number;
  readonly convFillBridgesEmitted: number;
  readonly formulatedSegmentsDelivered: number;
  readonly callbacksFused: number;
  readonly maxFirstArticulationMs: number;
  readonly maxDeadAirMs: number;
  readonly safetyAborts: number;
}

const CONVFILL_PHRASES = [
  'Got it — let me walk through that with you.',
  'Good question — give me just a beat as I pull the pieces together.',
  'On it — keep going if anything else comes to mind.',
] as const;

export class MindPacedBridge {
  private readonly sessionId: string;
  private readonly turnLatencyBudgetMs: number;
  private readonly now: () => number;
  private readonly dispatcher: AsyncToolDispatcher | null;
  private readonly personaId?: string | (() => string | undefined);
  private readonly grave?: () => boolean;
  private readonly env?: Env;

  private currentTurn = 0;
  private callerSpeaking = false;
  private activeConvFill = false;
  private safetyAborted = false;
  private convFillCursor = 0;
  private readonly formulationQueue: FormulationSegment[] = [];
  private counters = {
    turnsArticulated: 0,
    convFillBridgesEmitted: 0,
    formulatedSegmentsDelivered: 0,
    callbacksFused: 0,
    maxFirstArticulationMs: 0,
    maxDeadAirMs: 0,
    safetyAborts: 0,
  };

  constructor(opts: {
    readonly sessionId: string;
    readonly dispatcher?: AsyncToolDispatcher | null;
    readonly turnLatencyBudgetMs?: number;
    readonly now?: () => number;
    readonly personaId?: string | (() => string | undefined);
    /** Crisis risk or hard news on the call (sessionIsGrave): main's bridge line, not a persona filler. */
    readonly grave?: () => boolean;
    readonly env?: Env;
  }) {
    this.sessionId = opts.sessionId;
    this.dispatcher = opts.dispatcher ?? null;
    this.turnLatencyBudgetMs = opts.turnLatencyBudgetMs ?? DEFAULT_TURN_LATENCY_BUDGET_MS;
    this.now = opts.now ?? Date.now;
    this.personaId = opts.personaId;
    this.grave = opts.grave;
    this.env = opts.env;
  }

  /** The persona bridge under HUMAN_SPONTANEOUS_SPEECH; main's line when off or grave. */
  private resolveConvFillPhrase(): string {
    const mainLine = (): string =>
      CONVFILL_PHRASES[this.convFillCursor++ % CONVFILL_PHRASES.length]!;
    if (!flagOn('HUMAN_SPONTANEOUS_SPEECH', this.env ?? process.env)) return mainLine();
    const persona = this.personaId;
    return spontaneousLineOr(
      {
        kind: 'mind_paced_bridge',
        personaId: typeof persona === 'function' ? persona : () => persona,
        sessionKey: this.sessionId,
        grave: this.grave,
      },
      mainLine
    );
  }

  /** Receives continuous background CoT/tool formulation segments without stalling speech. */
  pushFormulationSegment(input: {
    readonly turnNumber: number;
    readonly text: string;
    readonly source?: 'cot' | 'tool_callback';
    readonly isFinal?: boolean;
  }): void {
    if (this.safetyAborted) return;
    const trimmed = input.text.trim();
    if (!trimmed) return;
    this.formulationQueue.push({
      turnNumber: input.turnNumber,
      text: trimmed,
      source: input.source ?? 'cot',
      isFinal: input.isFinal ?? false,
    });
  }

  setCallerSpeaking(speaking: boolean): void {
    this.callerSpeaking = speaking;
    this.dispatcher?.setCallerSpeaking(speaking);
  }

  /** Starts speech articulation within the <400ms conversational turn latency budget. */
  beginTurnArticulation(input: {
    readonly turnNumber: number;
    readonly turnEndedAtMs?: number;
    readonly initialLeadIn?: string;
  }): ArticulationStartResult {
    this.currentTurn = input.turnNumber;
    const started = input.turnEndedAtMs ?? this.now();
    if (this.safetyAborted) {
      return {
        turnNumber: input.turnNumber,
        pacingMode: 'aborted',
        utterance: '',
        firstArticulationMs: 0,
        withinTurnBudget: true,
      };
    }

    const readyIdx = this.formulationQueue.findIndex((s) => s.turnNumber === input.turnNumber);
    let pacingMode: 'direct_formulated' | 'convfill_bridge';
    let utterance: string;
    if (readyIdx >= 0) {
      const seg = this.formulationQueue.splice(readyIdx, 1)[0]!;
      pacingMode = 'direct_formulated';
      utterance = seg.text;
      this.activeConvFill = false;
      this.counters.formulatedSegmentsDelivered++;
    } else {
      pacingMode = 'convfill_bridge';
      utterance = input.initialLeadIn?.trim() || this.resolveConvFillPhrase();
      this.activeConvFill = true;
      this.counters.convFillBridgesEmitted++;
    }

    const firstArticulationMs = Math.max(0, this.now() - started);
    const withinTurnBudget = firstArticulationMs < this.turnLatencyBudgetMs;
    this.counters.turnsArticulated++;
    this.counters.maxFirstArticulationMs = Math.max(
      this.counters.maxFirstArticulationMs,
      firstArticulationMs
    );
    this.counters.maxDeadAirMs = Math.max(this.counters.maxDeadAirMs, firstArticulationMs);

    log.info(
      {
        sessionId: this.sessionId,
        turnNumber: input.turnNumber,
        pacingMode,
        firstArticulationMs,
        withinTurnBudget,
      },
      'MIND_PACED_ARTICULATION_STARTED'
    );
    return {
      turnNumber: input.turnNumber,
      pacingMode,
      utterance,
      firstArticulationMs,
      withinTurnBudget,
    };
  }

  /** Advances streaming articulation, fusing ready async callbacks at the next clause boundary. */
  advanceArticulation(spokenBuffer: string): MindPacedFrame {
    if (this.callerSpeaking || this.safetyAborted) {
      return {
        turnNumber: this.currentTurn,
        spokenSegments: [],
        callbackFusion: null,
        callerSpeaking: this.callerSpeaking,
        remainingFormulated: this.formulationQueue.length,
        remainingCallbacks: this.dispatcher?.pendingCallbackCount() ?? 0,
      };
    }

    const spokenSegments: string[] = [];
    while (this.formulationQueue.length > 0) {
      const seg = this.formulationQueue.shift()!;
      spokenSegments.push(seg.text);
      this.counters.formulatedSegmentsDelivered++;
    }

    const callbackFusion = this.dispatcher?.drainCallbacksAtClauseBoundary(spokenBuffer) ?? null;
    if (callbackFusion) this.counters.callbacksFused += callbackFusion.fusedHandleIds.length;
    if (spokenSegments.length > 0 || callbackFusion) this.activeConvFill = false;

    log.info(
      {
        sessionId: this.sessionId,
        turnNumber: this.currentTurn,
        segmentsDelivered: spokenSegments.length,
        fusedCallbacks: callbackFusion?.fusedHandleIds.length ?? 0,
      },
      'MIND_PACED_FRAME_EMITTED'
    );
    return {
      turnNumber: this.currentTurn,
      spokenSegments,
      callbackFusion,
      callerSpeaking: false,
      remainingFormulated: this.formulationQueue.length,
      remainingCallbacks: this.dispatcher?.pendingCallbackCount() ?? 0,
    };
  }

  /** True when never-silent-tool-wait should yield to an active async handle or bridge. */
  isCoordinatingToolWait(): boolean {
    if (this.safetyAborted) return false;
    return this.activeConvFill || Boolean(this.dispatcher?.hasInFlightTools());
  }

  abortOnSafetySignal(action: string | undefined): boolean {
    if (!action || action === 'pass') return false;
    this.safetyAborted = true;
    this.activeConvFill = false;
    this.formulationQueue.length = 0;
    this.dispatcher?.abortOnSafetySignal(action);
    this.counters.safetyAborts++;
    log.info({ sessionId: this.sessionId, action }, 'MIND_PACED_SAFETY_ABORT');
    return true;
  }

  dispose(): void {
    this.activeConvFill = false;
    this.formulationQueue.length = 0;
    this.dispatcher?.abortAll('session_disposed');
  }

  stats(): MindPacedStats {
    return { ...this.counters };
  }
}
