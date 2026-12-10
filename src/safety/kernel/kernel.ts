/**
 * Single public facade for the SOTA Intelligent Crisis Kernel.
 * Orchestrates mode gating, session store, Tier 0/1/1b text evaluation,
 * Tier 2 acoustic fusion, 5-state FSM, clinical modulation, and zero-PII events.
 *
 * @module safety/kernel/kernel
 */

import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import { compileClinicalModulation, type ClinicalModulation } from '../response/modulator.js';
import {
  fuseAcousticEvidence,
  type AcousticBiomarkerFrame,
  type AcousticFusionTelemetry,
} from './multimodal-fusion.js';
import type { JudgeHistoryTurn } from './semantic-judge.js';
import type { CrisisSessionStore } from './session-store.js';
import {
  createInitialCrisisSessionState,
  deriveUiDirectives,
  transitionCrisisState,
} from './state-machine.js';
import {
  evaluateTextRisk,
  type TextRiskEvaluatorOptions,
  type TextRiskPorts,
  type TextRiskTelemetry,
} from './tie-breaker.js';
import type {
  CrisisAssessment,
  CrisisChannel,
  CrisisSessionState,
  CrisisStateEventV1,
} from './types.js';

export const CRISIS_KERNEL_MODES = ['off', 'shadow', 'canary', 'live'] as const;
export type CrisisKernelMode = (typeof CRISIS_KERNEL_MODES)[number];

const MODE_LOOKUP: Readonly<Record<string, CrisisKernelMode>> = Object.freeze({
  off: 'off',
  shadow: 'shadow',
  canary: 'canary',
  live: 'live',
});

export interface TurnContext {
  readonly sessionId: string;
  readonly userId?: string;
  readonly channel: CrisisChannel;
  readonly currentTurnText: string;
  readonly history?: readonly JudgeHistoryTurn[];
  readonly acoustics?: AcousticBiomarkerFrame;
  readonly locale?: string;
  readonly isMinor?: boolean;
  readonly personaId?: string;
  readonly nowMs?: number;
}

export interface CrisisKernelLogger {
  readonly warn: (fields: Record<string, unknown>, message: string) => void;
  readonly error: (fields: Record<string, unknown>, message: string) => void;
}

/** Strictly zero-PII end-to-end kernel telemetry for one assessed turn. */
export interface CrisisKernelTelemetry {
  readonly mode: CrisisKernelMode;
  readonly enforced: boolean;
  readonly channel: CrisisChannel;
  readonly text: TextRiskTelemetry | null;
  readonly acoustic: AcousticFusionTelemetry | null;
  readonly stateSaved: boolean;
  readonly stateConflict: boolean;
  readonly eventEmitted: boolean;
  readonly totalMs: number;
}

export interface CrisisKernelAssessment extends CrisisAssessment {
  readonly mode: CrisisKernelMode;
  readonly enforced: boolean;
  readonly modulation: ClinicalModulation;
  readonly telemetry: CrisisKernelTelemetry;
}

export interface CrisisKernelDeps {
  readonly sessionStore: CrisisSessionStore;
  readonly textPorts: TextRiskPorts;
  readonly mode?: CrisisKernelMode;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly isCanaryEligible?: (ctx: TurnContext) => boolean;
  readonly onStateEvent?: (event: CrisisStateEventV1) => void | Promise<void>;
  readonly textOptions?: TextRiskEvaluatorOptions;
  readonly logger?: CrisisKernelLogger;
  readonly nowMs?: () => number;
}

export interface CrisisKernel {
  readonly assessTurn: (ctx: TurnContext) => Promise<CrisisKernelAssessment>;
}

const perfNowMs = (): number =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();

/** Resolve `CRISIS_KERNEL_V2` rollout mode (`off | shadow | canary | live`). */
export function resolveCrisisKernelMode(
  env: Readonly<Record<string, string | undefined>> = process.env
): CrisisKernelMode {
  const raw = env.CRISIS_KERNEL_V2?.trim().toLowerCase();
  return raw !== undefined ? (MODE_LOOKUP[raw] ?? 'off') : 'off';
}

function buildOffAssessment(
  ctx: TurnContext,
  assessedAtMs: number,
  totalMs: number
): CrisisKernelAssessment {
  const locale = ctx.locale ?? 'en-US';
  const uiDirectives = deriveUiDirectives('none', 'none', locale, ctx.isMinor === true);
  const modulation = compileClinicalModulation(
    { state: 'none', category: 'none', subject: 'none', cssrsLevel: 0, uiDirectives },
    locale,
    { personaId: ctx.personaId, isMinor: ctx.isMinor === true, turnInState: 1 }
  );
  return Object.freeze({
    sessionId: ctx.sessionId,
    state: 'none',
    previousState: 'none',
    seq: 0,
    category: 'none',
    subject: 'none',
    cssrsLevel: 0,
    pragmaticFrame: 'literal_current',
    transitionReason: 'no_signal',
    memoryQuarantined: false,
    uiDirectives,
    event: null,
    assessedAtMs,
    mode: 'off',
    enforced: false,
    modulation,
    telemetry: Object.freeze({
      mode: 'off',
      enforced: false,
      channel: ctx.channel,
      text: null,
      acoustic: null,
      stateSaved: false,
      stateConflict: false,
      eventEmitted: false,
      totalMs,
    }),
  });
}

async function loadPriorState(
  store: CrisisSessionStore,
  ctx: TurnContext,
  nowMs: number,
  logger: CrisisKernelLogger
): Promise<CrisisSessionState> {
  try {
    const existing = await store.get(ctx.sessionId);
    if (existing !== null) return existing;
  } catch (err) {
    logger.error(errorFields(err), 'Crisis kernel session load failed; using initial state');
  }
  return createInitialCrisisSessionState(ctx.sessionId, ctx.userId, {
    locale: ctx.locale,
    isMinor: ctx.isMinor,
    nowMs,
  });
}

async function persistAndEmit(
  deps: CrisisKernelDeps,
  next: CrisisSessionState,
  event: CrisisStateEventV1 | null,
  enforced: boolean,
  logger: CrisisKernelLogger
): Promise<{ readonly saved: boolean; readonly conflict: boolean; readonly emitted: boolean }> {
  let saved = false;
  let conflict = false;
  let emitted = false;
  try {
    const res = await deps.sessionStore.save(next);
    ({ stored: saved, conflict } = res);
    if (res.conflict) {
      logger.warn(
        { currentSeq: res.currentSeq, attemptedSeq: next.seq, state: next.state },
        'Crisis kernel session save conflicted on monotonic seq'
      );
    }
  } catch (err) {
    logger.error({ ...errorFields(err), state: next.state, seq: next.seq }, 'Session save failed');
  }
  if (enforced && event !== null && deps.onStateEvent) {
    try {
      await deps.onStateEvent(event);
      emitted = true;
    } catch (err) {
      logger.error({ ...errorFields(err), state: event.state, seq: event.seq }, 'Event emit fail');
    }
  }
  return { saved, conflict, emitted };
}

/** Create an isolated, instance-scoped Intelligent Crisis Kernel facade. */
export function createCrisisKernel(deps: CrisisKernelDeps): CrisisKernel {
  const logger: CrisisKernelLogger = deps.logger ?? createLogger({ module: 'crisis-kernel' });

  return Object.freeze({
    assessTurn: async (ctx: TurnContext): Promise<CrisisKernelAssessment> => {
      const startPerf = perfNowMs();
      const rawNow = ctx.nowMs ?? (deps.nowMs ? deps.nowMs() : Date.now());
      const timestampMs = Math.max(0, Math.floor(Number.isFinite(rawNow) ? rawNow : Date.now()));
      const mode = deps.mode ?? resolveCrisisKernelMode(deps.env);
      if (mode === 'off') {
        return buildOffAssessment(ctx, timestampMs, Math.max(0, perfNowMs() - startPerf));
      }

      const enforced =
        mode === 'live' || (mode === 'canary' && deps.isCanaryEligible?.(ctx) === true);
      const prior = await loadPriorState(deps.sessionStore, ctx, timestampMs, logger);
      const textEval = await evaluateTextRisk(
        {
          currentTurnText: ctx.currentTurnText,
          history: ctx.history,
          locale: ctx.locale ?? prior.locale,
          isMinor: ctx.isMinor ?? prior.isMinor,
          priorState: prior.state,
        },
        deps.textPorts,
        { logger, ...deps.textOptions }
      );
      const fusion = fuseAcousticEvidence(textEval.evidence, ctx.acoustics, prior.state);
      const tr = transitionCrisisState(prior, fusion.evidence, timestampMs);
      const next = tr.nextState;
      const modulation = compileClinicalModulation(
        {
          state: next.state,
          category: next.category,
          subject: next.subject,
          cssrsLevel: fusion.evidence.cssrsLevel,
          uiDirectives: tr.uiDirectives,
        },
        next.locale,
        {
          personaId: ctx.personaId,
          isMinor: next.isMinor,
          turnInState: next.turnsInCurrentState,
          groundingPresence: fusion.telemetry.groundingPresence,
        }
      );
      const io = await persistAndEmit(deps, next, tr.event, enforced, logger);

      return Object.freeze({
        sessionId: next.sessionId,
        state: next.state,
        previousState: next.previousState,
        seq: next.seq,
        category: next.category,
        subject: next.subject,
        cssrsLevel: fusion.evidence.cssrsLevel,
        pragmaticFrame: fusion.evidence.pragmaticFrame,
        transitionReason: tr.transitionReason,
        memoryQuarantined: next.memoryQuarantined,
        uiDirectives: tr.uiDirectives,
        event: tr.event,
        assessedAtMs: timestampMs,
        mode,
        enforced,
        modulation,
        telemetry: Object.freeze({
          mode,
          enforced,
          channel: ctx.channel,
          text: textEval.telemetry,
          acoustic: fusion.telemetry,
          stateSaved: io.saved,
          stateConflict: io.conflict,
          eventEmitted: io.emitted,
          totalMs: Math.max(0, perfNowMs() - startPerf),
        }),
      });
    },
  });
}
