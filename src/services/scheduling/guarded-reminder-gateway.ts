/**
 * Guarded Reminder Write Gateway (`L3:agency`).
 *
 * Single policy-enforced entry point for reminder scheduling and cancellation
 * (`createReminder`, `cancelReminder`). Routes writes through `UnifiedActionGate`
 * when `UNIFIED_ACTION_GATE=on` (failing closed on unverified/crisis/erasing/
 * minorHeld/rate-limit calls) while preserving legacy behavior byte-identically
 * when the flag is off.
 *
 * @module services/scheduling/guarded-reminder-gateway
 */

import type { Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { bridgeConfirmedOutboundExecution } from '../actions/action-gate-bridge.js';
import type { UnifiedActionGate } from '../actions/action-gate.js';
import type { ConfirmationMethod } from '../actions/action-hash.js';
import type { ActionSafetyState } from '../actions/action-policy.js';
import type { createReminder, ScheduledReminder } from './reminder-scheduler.js';

const log = createLogger({ module: 'guarded-reminder-gateway' });

export type CreateReminderParams = Parameters<typeof createReminder>[0];

export interface GuardedReminderOptions {
  readonly userId?: string;
  readonly toolId?: string;
  readonly confirmed?: boolean;
  readonly confirmMethod?: ConfirmationMethod;
  readonly safety?: ActionSafetyState;
  readonly gate?: UnifiedActionGate;
  readonly env?: Env;
}

async function loadReminderScheduler(): Promise<typeof import('./reminder-scheduler.js')> {
  return import('./reminder-scheduler.js');
}

function defaultOwnerSafety(): ActionSafetyState {
  return { speakerVerified: true, actorKind: 'owner' };
}

/**
 * Schedule a reminder through `UnifiedActionGate` (when `UNIFIED_ACTION_GATE=on`).
 * Throws a refusal error when blocked by policy.
 */
export async function dispatchGuardedReminder(
  params: CreateReminderParams,
  options: GuardedReminderOptions = {}
): Promise<ScheduledReminder> {
  const bridged = await bridgeConfirmedOutboundExecution(
    {
      toolId: options.toolId ?? 'scheduleReminder',
      userId: params.userId,
      args: {
        deliveryMethod: params.deliveryMethod,
        scheduledFor: params.scheduledFor.toISOString(),
        isDirectToContact: Boolean(params.isDirectToContact),
      },
      confirmed: options.confirmed ?? true,
      confirmMethod: options.confirmMethod,
      safety: options.safety ?? defaultOwnerSafety(),
      gate: options.gate,
      env: options.env,
    },
    async () => (await loadReminderScheduler()).createReminder(params)
  );

  if (bridged.delegated) {
    if (!bridged.executed || !bridged.value) {
      log.warn(
        { userId: params.userId.slice(0, 8), reasonCode: bridged.reasonCode, tier: bridged.tier },
        'Reminder creation blocked by UnifiedActionGate'
      );
      throw new Error(bridged.refusal ?? 'Nothing was sent: reminder blocked by ActionGate.');
    }
    return bridged.value;
  }

  return (await loadReminderScheduler()).createReminder(params);
}

/**
 * Cancel a reminder through `UnifiedActionGate` (when `UNIFIED_ACTION_GATE=on`).
 * Returns `false` when blocked by policy.
 */
export async function cancelGuardedReminder(
  reminderId: string,
  options: GuardedReminderOptions = {}
): Promise<boolean> {
  const bridged = await bridgeConfirmedOutboundExecution(
    {
      toolId: options.toolId ?? 'cancelReminder',
      userId: options.userId ?? 'system',
      args: { reminderId },
      confirmed: options.confirmed ?? true,
      confirmMethod: options.confirmMethod,
      safety: options.safety ?? defaultOwnerSafety(),
      gate: options.gate,
      env: options.env,
    },
    async () => (await loadReminderScheduler()).cancelReminder(reminderId)
  );

  if (bridged.delegated) {
    if (!bridged.executed) {
      log.warn(
        { reminderId, reasonCode: bridged.reasonCode, tier: bridged.tier },
        'Reminder cancellation blocked by UnifiedActionGate'
      );
      return false;
    }
    return bridged.value ?? false;
  }

  return (await loadReminderScheduler()).cancelReminder(reminderId);
}
