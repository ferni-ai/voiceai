/**
 * The one errand-effect executor (`ERRANDS`). A tick wakes each due errand
 * through the durable runner (`executeErrandThroughDurableRunner`): the plan
 * step runs `step()`, and the dispatch step saves the planned state, events and
 * effects in one write, which puts the effects in the errand's outbox. Then
 * the tick drains the outbox. Only the drain sends anything.
 *
 * An outward effect (call, text, cancel_call, release_hold, calendar,
 * reminder) is refused and marked never sent unless all of these hold:
 * - the errand has the matching approval, and that approval carries a spoken
 *   yes from a verified speaker (`confirmedBy.method === 'spoken_yes'`);
 * - a safety resolver was given and read the owner's state without error;
 * - the action gate is on (`UNIFIED_ACTION_GATE`) and allows the action.
 * A `needs_provider_check` claim fails without a re-send.
 *
 * @module execution/errand-effects
 */

import type { Env } from '../config/env-flag.js';
import {
  bridgeConfirmedOutboundExecution,
  type ActionSafetyState,
  type UnifiedActionGate,
} from '../services/actions/index.js';
import {
  DEFAULT_POLICY,
  OUTWARD_KINDS,
  isClosed,
  sameApproval,
  type Approval,
  type Effect,
  type EffectLease,
  type EffectOutbox,
  type Errand,
  type ErrandPolicy,
  type ErrandPrefs,
  type ErrandStore,
  type OutboxEffect,
  type OutwardKind,
} from '../services/errands/index.js';
import { createLogger } from '../utils/safe-logger.js';
import type { DurableWorkflowRunner } from './durable-runner.js';
import { executeErrandThroughDurableRunner } from './index.js';

const log = createLogger({ module: 'errand-effects' });
const OUTWARD_SET: ReadonlySet<string> = new Set<string>(OUTWARD_KINDS);
const DEFAULT_LEASE_MS = 60_000;
const DEFAULT_MAX_EFFECTS = 10;
const DEFAULT_MAX_DUE = 25;

interface EffectDispatchResult {
  readonly providerRef?: string | null;
}

type OutwardEffect = Extract<Effect, { readonly kind: OutwardKind; readonly approval: Approval }>;

interface DurableErrandTickDeps {
  readonly store: ErrandStore;
  readonly outbox: EffectOutbox;
  readonly dispatch: (errand: Errand, effect: Effect) => Promise<EffectDispatchResult | void>;
  /**
   * Reads the owner's live safety state (crisis, minor hold, erasing) just
   * before a send. Required: `null` refuses every outward effect. There is no
   * default, and the owner is never assumed.
   */
  readonly resolveSafety: ((userId: string) => Promise<ActionSafetyState>) | null;
  readonly runner?: DurableWorkflowRunner;
  readonly gate?: UnifiedActionGate;
  readonly prefsForUser?: (userId: string) => ErrandPrefs;
  readonly policy?: ErrandPolicy;
  readonly now?: () => Date;
  readonly leaseMs?: number;
  readonly maxEffects?: number;
  readonly maxDue?: number;
  readonly env?: Env;
}

interface DurableErrandTickSummary {
  readonly woken: {
    readonly inspected: number;
    readonly advanced: number;
    readonly conflicts: number;
  };
  readonly effects: {
    readonly claimed: number;
    readonly completed: number;
    readonly blocked: number;
    readonly failed: number;
    readonly providerChecks: number;
  };
}

const isOutward = (effect: Effect): effect is OutwardEffect => OUTWARD_SET.has(effect.kind);

function isNeverSentError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'neverSent' in error &&
    (error as { neverSent?: unknown }).neverSent === true
  );
}

/** Wakes due errands through the durable runner; each planned step is saved with its effects. */
async function wakeDue(
  deps: DurableErrandTickDeps,
  now: Date
): Promise<DurableErrandTickSummary['woken']> {
  const due = await deps.store.due(now, deps.maxDue ?? DEFAULT_MAX_DUE);
  let advanced = 0;
  let conflicts = 0;
  for (const errand of due) {
    if (isClosed(errand)) continue;
    const write = { saved: false };
    await executeErrandThroughDurableRunner({
      runner: deps.runner,
      errand,
      signal: { type: 'wake' },
      stepContext: {
        now,
        policy: deps.policy ?? DEFAULT_POLICY,
        prefs: deps.prefsForUser ? deps.prefsForUser(errand.userId) : {},
      },
      dispatchEffect: async (planned) => {
        write.saved = await deps.store.save(
          planned.next,
          errand.revision,
          planned.events,
          planned.effects
        );
        return { ok: true, data: { saved: write.saved, effectCount: planned.effects.length } };
      },
    });
    if (write.saved) advanced += 1;
    else conflicts += 1;
  }
  return { inspected: due.length, advanced, conflicts };
}

/** Sends an outward effect through the action gate, or says why it was refused (nothing sent). */
async function sendOutward(
  deps: DurableErrandTickDeps,
  errand: Errand,
  effect: OutwardEffect,
  send: () => Promise<EffectDispatchResult>
): Promise<{ readonly refused: string } | { readonly result: EffectDispatchResult }> {
  const approval = errand.approvals.find((a) => sameApproval(a, effect.approval));
  if (!approval) return { refused: 'missing_owner_approval' };
  const yes = approval.confirmedBy;
  const spokenYes = yes?.method === 'spoken_yes';
  if (!yes || !spokenYes) return { refused: 'no_bound_spoken_yes' };
  if (!deps.resolveSafety) return { refused: 'safety_unresolved' };
  let owner: ActionSafetyState;
  try {
    owner = await deps.resolveSafety(errand.userId);
  } catch {
    return { refused: 'safety_unreadable' };
  }
  const bridged = await bridgeConfirmedOutboundExecution(
    {
      toolId: `errand_${effect.kind}`,
      userId: errand.userId,
      args: {
        errandId: errand.id,
        placeId: effect.placeId,
        idemKey: effect.idemKey,
        verb: effect.approval.verb,
        questionId: yes.questionId,
        confirmedAt: yes.at,
      },
      confirmed: spokenYes,
      confirmMethod: yes.method,
      // The verified speaker is the one who gave the recorded yes; the worker acts as the system.
      safety: { ...owner, speakerVerified: spokenYes, actorKind: 'system' },
      gate: deps.gate,
      env: deps.env,
    },
    send
  );
  if (!bridged.delegated) return { refused: 'action_gate_disabled' };
  if (!bridged.executed) return { refused: bridged.reasonCode ?? 'blocked_by_action_gate' };
  return { result: bridged.value ?? {} };
}

async function sendClaimed(
  deps: DurableErrandTickDeps,
  claimed: OutboxEffect,
  lease: EffectLease,
  now: Date,
  leaseMs: number
): Promise<'completed' | 'blocked' | 'failed'> {
  const errand = await deps.store.get(claimed.userId, claimed.errandId);
  if (!errand || isClosed(errand)) {
    await deps.outbox.completeEffect(lease, null, now);
    return 'completed';
  }
  const { effect } = claimed;
  const send = async (): Promise<EffectDispatchResult> =>
    (await deps.dispatch(errand, effect)) ?? {};

  let result: EffectDispatchResult;
  try {
    if (isOutward(effect)) {
      const outward = await sendOutward(deps, errand, effect, send);
      if ('refused' in outward) {
        log.warn(
          { errandId: errand.id, kind: effect.kind, reason: outward.refused },
          'ERRAND_EFFECT_REFUSED'
        );
        await deps.outbox.failEffect(lease, outward.refused, now, { neverSent: true });
        return 'blocked';
      }
      ({ result } = outward);
    } else {
      result = await send();
    }
  } catch (error) {
    await deps.outbox.failEffect(lease, String(error), now, {
      neverSent: isNeverSentError(error),
    });
    return 'failed';
  }

  const providerRef = result.providerRef ?? null;
  if (providerRef !== null) {
    const kept = await deps.outbox.recordProviderRef(lease, providerRef, now, leaseMs);
    if (!kept) {
      log.warn({ errandId: errand.id, idemKey: effect.idemKey }, 'ERRAND_EFFECT_LEASE_LOST');
      return 'failed';
    }
  }
  await deps.outbox.completeEffect(lease, providerRef, now);
  return 'completed';
}

async function drainOutbox(
  deps: DurableErrandTickDeps
): Promise<DurableErrandTickSummary['effects']> {
  const nowFn = deps.now ?? (() => new Date());
  const leaseMs = deps.leaseMs ?? DEFAULT_LEASE_MS;
  const counts = { claimed: 0, completed: 0, blocked: 0, failed: 0, providerChecks: 0 };
  for (let i = 0; i < (deps.maxEffects ?? DEFAULT_MAX_EFFECTS); i++) {
    const now = nowFn();
    const claim = await deps.outbox.claimEffect(now, leaseMs);
    if (claim.type === 'none') break;
    counts.claimed += 1;
    if (claim.type === 'needs_provider_check') {
      counts.providerChecks += 1;
      await deps.outbox.failEffect(claim.lease, 'provider_check_required', now, {
        neverSent: false,
      });
      continue;
    }
    counts[await sendClaimed(deps, claim.effect, claim.lease, now, leaseMs)] += 1;
  }
  return counts;
}

/** One worker tick: wake due errands through the durable runner, then drain their outbox. */
export async function runDurableErrandTick(
  deps: DurableErrandTickDeps
): Promise<DurableErrandTickSummary> {
  const woken = await wakeDue(deps, (deps.now ?? (() => new Date()))());
  const effects = await drainOutbox(deps);
  return { woken, effects };
}
