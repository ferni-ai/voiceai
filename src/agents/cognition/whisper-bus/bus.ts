/**
 * Silent W1-W5 Specialist Whisper Bus (Loop 3).
 *
 * Silently consults Maya (health), Peter (finance), Alex (work/dates),
 * Jordan (people/events), and Nayan (strategy/practice) under W1-W5 R/L/NONE
 * domain ACLs without forcing spoken handoffs. Runs the "Could You Be Wrong?"
 * critique pass on high-stakes advice and aborts immediately on Loop-1
 * crisis_gate_decision events. Off by default (SILENT_WHISPER_BUS).
 *
 * @module agents/cognition/whisper-bus/bus
 */
import { flagOn, type Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { LOOP1_SAFETY_ABORT_EVENT } from '../dual-process/deliberator-v2.js';
import {
  buildInsightEnvelope,
  type System2InsightEnvelope,
} from '../dual-process/insight-envelope.js';
import {
  runCouldYouBeWrongCritique,
  type AdversarialCritiqueFn,
  type CritiqueResult,
} from './critique-pass.js';
import {
  getDomainAccess,
  resolveDomainOwnerHint,
  runSpecialistKernel,
  WHISPER_SPECIALISTS,
  type SpecialistConsultFn,
  type SpecialistPersonaId,
  type SpecialistWhisper,
  type WhisperClaim,
  type WhisperDomain,
} from './specialist-kernel.js';

const log = createLogger({ module: 'SilentWhisperBus' });
const MAX_CONCURRENT_SPECIALISTS = 3;
const SAFETY_HOLD_TURNS = 3;

export function silentWhisperBusEnabled(env: Env = process.env): boolean {
  return flagOn('SILENT_WHISPER_BUS', env);
}

export interface ApprovedWhisper {
  readonly whisper: SpecialistWhisper;
  readonly critique: CritiqueResult;
  readonly formattedLine: string;
  readonly envelope: System2InsightEnvelope | null;
}
interface DeniedWhisperConsultation {
  readonly specialistId: SpecialistPersonaId;
  readonly deniedDomains: readonly WhisperDomain[];
  readonly blockedClaimCount: number;
  readonly ownerHints: Readonly<Record<string, SpecialistPersonaId>>;
}
export interface WhisperConsultInput {
  readonly turnNumber?: number;
  readonly callerUtterance: string;
  readonly requestedDomains: readonly WhisperDomain[];
  readonly claims: readonly WhisperClaim[];
  readonly specialists?: readonly SpecialistPersonaId[];
  readonly consult?: SpecialistConsultFn;
  readonly critiqueFn?: AdversarialCritiqueFn;
  readonly signal?: AbortSignal;
}
export interface WhisperConsultResult {
  readonly status: 'ok' | 'disabled' | 'held' | 'aborted';
  readonly whispers: readonly ApprovedWhisper[];
  readonly denied: readonly DeniedWhisperConsultation[];
  readonly vetoedCount: number;
  readonly forcedHandoff: false;
}

/** Formats one provenance-tagged 1-line whisper suitable for ContextPacket injection. */
function formatWhisperLine(whisper: SpecialistWhisper, line: string): string {
  const ref = whisper.provenance[0]
    ? `${whisper.provenance[0].source}:${whisper.provenance[0].refId}`
    : `whisper:${whisper.specialistId}`;
  return `[Whisper ${whisper.specialistName}|${whisper.primaryDomain} src=${ref} conf=${whisper.confidence.toFixed(2)}] ${line}`;
}

function selectSpecialists(
  domains: readonly WhisperDomain[],
  explicit?: readonly SpecialistPersonaId[]
): readonly SpecialistPersonaId[] {
  if (explicit?.length) return [...new Set(explicit)].slice(0, MAX_CONCURRENT_SPECIALISTS);
  const picked = [
    ...new Set(domains.map(resolveDomainOwnerHint).filter((x): x is SpecialistPersonaId => !!x)),
  ];
  return (picked.length ? picked : [WHISPER_SPECIALISTS[0]]).slice(0, MAX_CONCURRENT_SPECIALISTS);
}

const emptyResult = (
  status: WhisperConsultResult['status'],
  denied: readonly DeniedWhisperConsultation[] = [],
  vetoedCount = 0
): WhisperConsultResult => ({ status, whispers: [], denied, vetoedCount, forcedHandoff: false });

export class SilentWhisperBus {
  private readonly sessionId: string;
  private readonly enabled: boolean;
  private readonly activeControllers = new Set<AbortController>();
  private readonly buffer: ApprovedWhisper[] = [];
  private currentTurn = 1;
  private heldUntilTurn = -1;

  constructor(opts: { readonly sessionId: string; readonly env?: Env }) {
    this.sessionId = opts.sessionId;
    this.enabled = silentWhisperBusEnabled(opts.env);
  }

  /** Silently consults W1-W5 specialists in Loop 3 without forcing a spoken handoff. */
  async consult(input: WhisperConsultInput): Promise<WhisperConsultResult> {
    if (!this.enabled) return emptyResult('disabled');
    const turnNumber = input.turnNumber ?? this.currentTurn;
    this.currentTurn = Math.max(this.currentTurn, turnNumber);
    if (turnNumber <= this.heldUntilTurn) return emptyResult('held');

    const controller = new globalThis.AbortController();
    this.activeControllers.add(controller);
    const onAbort = (): void => controller.abort();
    if (input.signal?.aborted) controller.abort();
    else input.signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const targets = selectSpecialists(input.requestedDomains, input.specialists);
      const outcomes = await Promise.all(
        targets.map((specialistId) =>
          runSpecialistKernel({
            sessionId: this.sessionId,
            turnNumber,
            specialistId,
            callerUtterance: input.callerUtterance,
            requestedDomains: input.requestedDomains,
            claims: input.claims,
            signal: controller.signal,
            consult: input.consult,
          })
        )
      );
      if (controller.signal.aborted || turnNumber <= this.heldUntilTurn) {
        return emptyResult('aborted');
      }

      const approved: ApprovedWhisper[] = [];
      const denied: DeniedWhisperConsultation[] = [];
      let vetoedCount = 0;

      for (const outcome of outcomes) {
        if (outcome.status === 'denied') {
          const { specialistId, deniedDomains, blockedClaimCount, ownerHints } = outcome;
          denied.push({ specialistId, deniedDomains, blockedClaimCount, ownerHints });
          continue;
        }
        if (outcome.status !== 'whisper' || !outcome.whisper) continue;
        const critique = await runCouldYouBeWrongCritique({
          sessionId: this.sessionId,
          turnNumber,
          whisper: outcome.whisper,
          callerUtterance: input.callerUtterance,
          permittedClaimCount: outcome.whisper.claimIds.length,
          signal: controller.signal,
          critiqueFn: input.critiqueFn,
        });
        if (critique.aborted || controller.signal.aborted || turnNumber <= this.heldUntilTurn) {
          return emptyResult('aborted', denied, vetoedCount);
        }
        if (critique.verdict === 'veto' || !critique.finalLine) {
          vetoedCount++;
          continue;
        }
        const calibrated: SpecialistWhisper = {
          ...outcome.whisper,
          line: critique.finalLine,
          confidence: critique.confidence,
        };
        const item: ApprovedWhisper = {
          whisper: calibrated,
          critique,
          formattedLine: formatWhisperLine(calibrated, critique.finalLine),
          envelope: buildInsightEnvelope({
            id: calibrated.id,
            kind: 'insight',
            text: `${calibrated.specialistName}: ${critique.finalLine}`,
            confidence: calibrated.confidence,
            provenance: calibrated.provenance,
            createdAtTurn: turnNumber,
            expiresAfterTurns: 2,
            doNotUseIf: 'they switched topics',
          }),
        };
        approved.push(item);
        this.buffer.push(item);
      }

      while (this.buffer.length > 6) this.buffer.shift();
      log.info(
        {
          sessionId: this.sessionId,
          turnNumber,
          requestedCount: targets.length,
          approvedCount: approved.length,
          deniedCount: denied.length,
          vetoedCount,
          forcedHandoff: false,
        },
        'SILENT_WHISPER_BUS_COMPLETE'
      );
      return { status: 'ok', whispers: approved, denied, vetoedCount, forcedHandoff: false };
    } finally {
      input.signal?.removeEventListener('abort', onAbort);
      this.activeControllers.delete(controller);
    }
  }

  /** Aborts in-flight whispers and holds new ones on Loop-1 safety abort. */
  abortOnSafetySignal(action: string | undefined): boolean {
    if (!action || action === 'pass') return false;
    const abortedInFlight = this.activeControllers.size;
    for (const c of this.activeControllers) c.abort();
    this.activeControllers.clear();
    this.buffer.length = 0;
    this.heldUntilTurn = this.currentTurn + SAFETY_HOLD_TURNS;
    log.info(
      { sessionId: this.sessionId, turnNumber: this.currentTurn, action, abortedInFlight },
      'SILENT_WHISPER_BUS_ABORTED'
    );
    return true;
  }

  peekWhispersForPacket(maxCount = 2): readonly string[] {
    if (!this.enabled || this.currentTurn <= this.heldUntilTurn) return [];
    return this.buffer.slice(-maxCount).map((item) => item.formattedLine);
  }

  /** Returns ACL-verified whispers safe for `targetPersonaId` during handoff pre-briefing. */
  peekWhispersForHandoff(targetPersonaId: string, maxCount = 3): readonly string[] {
    if (!this.enabled || this.currentTurn <= this.heldUntilTurn) return [];
    return this.buffer
      .filter((item) => getDomainAccess(targetPersonaId, item.whisper.primaryDomain) === 'R')
      .slice(-maxCount)
      .map((item) => item.formattedLine);
  }

  peekEnvelope(): System2InsightEnvelope | null {
    if (!this.enabled || this.currentTurn <= this.heldUntilTurn) return null;
    for (let i = this.buffer.length - 1; i >= 0; i--) {
      if (this.buffer[i]!.envelope) return this.buffer[i]!.envelope;
    }
    return null;
  }

  dispose(): void {
    for (const c of this.activeControllers) c.abort();
    this.activeControllers.clear();
    this.buffer.length = 0;
  }
}

const buses = new WeakMap<object, SilentWhisperBus>();
interface EventSubscribable {
  on?: (event: string, fn: (ev: unknown) => void) => unknown;
  off?: (event: string, fn: (ev: unknown) => void) => unknown;
}
export interface InstallSilentWhisperBusInput {
  readonly session: object;
  readonly sessionId: string;
  readonly cleanupFunctions: Array<() => void>;
  readonly env?: Env;
}
/** Installs the Silent W1-W5 Whisper Bus on a live session; returns null when flag is off. */
export function installSilentWhisperBus(
  input: InstallSilentWhisperBusInput
): SilentWhisperBus | null {
  const env = input.env ?? process.env;
  if (!silentWhisperBusEnabled(env)) return null;
  const bus = new SilentWhisperBus({ sessionId: input.sessionId, env });
  buses.set(input.session, bus);
  const emitter = input.session as EventSubscribable;
  const onSafetyEvent = (ev: unknown): void => {
    bus.abortOnSafetySignal((ev as { action?: string } | undefined)?.action);
  };
  emitter.on?.(LOOP1_SAFETY_ABORT_EVENT, onSafetyEvent);
  input.cleanupFunctions.push(() => {
    emitter.off?.(LOOP1_SAFETY_ABORT_EVENT, onSafetyEvent);
    bus.dispose();
    buses.delete(input.session);
  });
  return bus;
}
export function getSilentWhisperBus(session: object | undefined): SilentWhisperBus | undefined {
  return session ? buses.get(session) : undefined;
}
