/**
 * ActionGate-Enforced Durable Errand Effect Runner (`ERRANDS`).
 *
 * Advances due errands through the deterministic `step()` state machine and
 * executes claimed outbox effects with strict fail-closed governance:
 * - `needs_provider_check` claims fail closed without re-sending.
 * - Outward effects (`call`, `text`, `cancel_call`, `release_hold`, `calendar`,
 *   `reminder`) MUST carry a matching owner `Approval` recorded on the errand
 *   AND pass through `bridgeConfirmedOutboundExecution` (`UnifiedActionGate`),
 *   blocking fail-closed on active crisis, unverified speaker, or rate limits.
 * - Provider references are persisted immediately via `recordProviderRef`; a
 *   lost lease aborts completion cleanly.
 *
 * @module services/errands/errand-runner
 */

import type { Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { UnifiedActionGate } from '../actions/action-gate.js';
import { bridgeConfirmedOutboundExecution, type ActionSafetyState } from '../actions/index.js';
import type { StepContext } from './draft.js';
import {
  OUTWARD_KINDS,
  isClosed,
  sameApproval,
  type Approval,
  type Effect,
  type Errand,
  type OutwardKind,
} from './errand.js';
import { DEFAULT_POLICY, type ErrandPolicy, type ErrandPrefs } from './policy.js';
import type { EffectOutbox, ErrandStore, OutboxEffect } from './ports.js';
import { step } from './step.js';

const log = createLogger({ module: 'errand-runner' });
const OUTWARD_SET: ReadonlySet<string> = new Set<string>(OUTWARD_KINDS);
const DEFAULT_LEASE_MS = 60_000;
const DEFAULT_MAX_EFFECTS = 10;
const DEFAULT_MAX_DUE = 25;

interface EffectDispatchResult {
  readonly providerRef?: string | null;
}

type EffectDispatcher = (errand: Errand, effect: Effect) => Promise<EffectDispatchResult | void>;

interface ErrandEffectRunnerDeps {
  readonly store: ErrandStore;
  readonly outbox: EffectOutbox;
  readonly dispatch: EffectDispatcher;
  readonly resolveSafety?: (userId: string) => ActionSafetyState;
  readonly gate?: UnifiedActionGate;
  readonly now?: () => Date;
  readonly leaseMs?: number;
  readonly maxEffects?: number;
  readonly env?: Env;
}

interface ErrandEffectCycleSummary {
  readonly claimed: number;
  readonly completed: number;
  readonly blocked: number;
  readonly failed: number;
  readonly providerChecks: number;
}

interface WakeDueErrandsDeps {
  readonly store: ErrandStore;
  readonly prefsForUser?: (userId: string) => ErrandPrefs;
  readonly policy?: ErrandPolicy;
  readonly now?: () => Date;
  readonly limit?: number;
}

interface WakeDueErrandsSummary {
  readonly inspected: number;
  readonly advanced: number;
  readonly conflicts: number;
}

function isOutwardEffect(
  effect: Effect
): effect is Extract<Effect, { readonly kind: OutwardKind; readonly approval: Approval }> {
  return OUTWARD_SET.has(effect.kind);
}

function hasRecordedApproval(errand: Errand, required: Approval): boolean {
  return errand.approvals.some((existing) => sameApproval(existing, required));
}

function isNeverSentError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'neverSent' in error &&
    (error as { neverSent?: unknown }).neverSent === true
  );
}

/**
 * Wake due errands whose `nextWakeAt <= now`, run deterministic `step()`, and
 * atomically persist state transitions + pending outbox effects.
 */
export async function wakeDueErrands(deps: WakeDueErrandsDeps): Promise<WakeDueErrandsSummary> {
  const now = (deps.now ?? (() => new Date()))();
  const due = await deps.store.due(now, deps.limit ?? DEFAULT_MAX_DUE);
  let advanced = 0;
  let conflicts = 0;

  for (const errand of due) {
    if (isClosed(errand)) continue;
    const ctx: StepContext = {
      now,
      policy: deps.policy ?? DEFAULT_POLICY,
      prefs: deps.prefsForUser ? deps.prefsForUser(errand.userId) : {},
    };
    const stepped = step(errand, { type: 'wake' }, ctx);
    const saved = await deps.store.save(
      stepped.next,
      errand.revision,
      stepped.events,
      stepped.effects
    );
    if (saved) advanced += 1;
    else conflicts += 1;
  }

  return { inspected: due.length, advanced, conflicts };
}

async function dispatchSingleClaimedEffect(
  deps: ErrandEffectRunnerDeps,
  claimed: OutboxEffect,
  lease: { userId: string; errandId: string; idemKey: string; leaseId: string },
  now: Date,
  leaseMs: number
): Promise<'completed' | 'blocked' | 'failed'> {
  const errand = await deps.store.get(claimed.userId, claimed.errandId);
  if (!errand || isClosed(errand)) {
    await deps.outbox.completeEffect(lease, null, now);
    return 'completed';
  }

  const effect = claimed.effect;
  const runDispatch = async (): Promise<EffectDispatchResult> => {
    const res = await deps.dispatch(errand, effect);
    return res ?? {};
  };

  let dispatchResult: EffectDispatchResult;
  if (isOutwardEffect(effect)) {
    if (!hasRecordedApproval(errand, effect.approval)) {
      log.warn(
        { errandId: errand.id, kind: effect.kind, idemKey: effect.idemKey },
        'ERRAND_EFFECT_MISSING_APPROVAL'
      );
      await deps.outbox.failEffect(lease, 'missing_owner_approval', now, { neverSent: true });
      return 'blocked';
    }
    const safety: ActionSafetyState = deps.resolveSafety
      ? deps.resolveSafety(errand.userId)
      : { speakerVerified: true, actorKind: 'owner' };
    try {
      const bridged = await bridgeConfirmedOutboundExecution(
        {
          toolId: `errand_${effect.kind}`,
          userId: errand.userId,
          args: {
            errandId: errand.id,
            placeId: effect.placeId,
            idemKey: effect.idemKey,
            verb: effect.approval.verb,
          },
          confirmed: true,
          safety,
          gate: deps.gate,
          env: deps.env,
        },
        runDispatch
      );
      if (bridged.delegated && !bridged.executed) {
        const reason = bridged.reasonCode ?? 'blocked_by_action_gate';
        log.warn(
          { errandId: errand.id, kind: effect.kind, reason },
          'ERRAND_EFFECT_BLOCKED_BY_ACTION_GATE'
        );
        await deps.outbox.failEffect(lease, reason, now, { neverSent: true });
        return 'blocked';
      }
      dispatchResult = bridged.delegated ? (bridged.value ?? {}) : await runDispatch();
    } catch (error) {
      await deps.outbox.failEffect(lease, String(error), now, {
        neverSent: isNeverSentError(error),
      });
      return 'failed';
    }
  } else {
    try {
      dispatchResult = await runDispatch();
    } catch (error) {
      await deps.outbox.failEffect(lease, String(error), now, {
        neverSent: isNeverSentError(error),
      });
      return 'failed';
    }
  }

  const providerRef = dispatchResult.providerRef ?? null;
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

/**
 * Claim and execute up to `maxEffects` pending errand outbox effects with
 * owner-approval verification and `UnifiedActionGate` enforcement.
 */
export async function runErrandEffectCycle(
  deps: ErrandEffectRunnerDeps
): Promise<ErrandEffectCycleSummary> {
  const nowFn = deps.now ?? (() => new Date());
  const leaseMs = deps.leaseMs ?? DEFAULT_LEASE_MS;
  const maxEffects = deps.maxEffects ?? DEFAULT_MAX_EFFECTS;

  let claimed = 0;
  let completed = 0;
  let blocked = 0;
  let failed = 0;
  let providerChecks = 0;

  for (let i = 0; i < maxEffects; i++) {
    const now = nowFn();
    const claim = await deps.outbox.claimEffect(now, leaseMs);
    if (claim.type === 'none') break;
    claimed += 1;

    if (claim.type === 'needs_provider_check') {
      providerChecks += 1;
      await deps.outbox.failEffect(claim.lease, 'provider_check_required', now, {
        neverSent: false,
      });
      continue;
    }

    const outcome = await dispatchSingleClaimedEffect(
      deps,
      claim.effect,
      claim.lease,
      now,
      leaseMs
    );
    if (outcome === 'completed') completed += 1;
    else if (outcome === 'blocked') blocked += 1;
    else failed += 1;
  }

  return { claimed, completed, blocked, failed, providerChecks };
}
