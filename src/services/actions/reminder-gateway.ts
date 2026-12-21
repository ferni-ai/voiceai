/**
 * ActionGate-wrapped gateways for reminder creation and cancellation (`L3:agency`).
 *
 * Off by default (`UNIFIED_ACTION_GATE=off`): delegates directly to `reminder-scheduler.ts`
 * with zero behavior change. When `UNIFIED_ACTION_GATE=on`, routes writes through
 * `bridgeConfirmedOutboundExecution` with zero-PII audit payloads.
 *
 * @module services/actions/reminder-gateway
 */

import type { Env } from '../../config/env-flag.js';
import type { ScheduledReminder } from '../scheduling/reminder-scheduler.js';
import { bridgeConfirmedOutboundExecution } from './action-gate-bridge.js';
import type { ActionSafetyState } from './action-policy.js';

type CreateReminderInput = Parameters<
  typeof import('../scheduling/reminder-scheduler.js').createReminder
>[0];

interface ReminderGateOptions {
  readonly confirmed?: boolean;
  readonly safety?: ActionSafetyState;
  readonly env?: Env;
}

const DEFAULT_REMINDER_SAFETY: ActionSafetyState = { speakerVerified: true, actorKind: 'owner' };

/** Routes reminder scheduling through UnifiedActionGate when UNIFIED_ACTION_GATE=on. */
export async function gatedCreateReminder(
  params: CreateReminderInput,
  gate?: ReminderGateOptions
): Promise<ScheduledReminder> {
  const execute = async (): Promise<ScheduledReminder> => {
    const svc = await import('../scheduling/reminder-scheduler.js');
    return svc.createReminder(params);
  };
  const bridged = await bridgeConfirmedOutboundExecution(
    {
      toolId: 'scheduleReminder',
      userId: params.userId || 'system',
      args: {
        deliveryMethod: params.deliveryMethod,
        isDirectToContact: Boolean(params.isDirectToContact),
        hasAddress: Boolean(params.deliveryAddress),
      },
      confirmed: gate?.confirmed ?? true,
      safety: gate?.safety ?? DEFAULT_REMINDER_SAFETY,
      env: gate?.env,
    },
    execute
  );
  if (!bridged.delegated) return execute();
  if (bridged.executed && bridged.value) return bridged.value;
  throw new Error(bridged.refusal ?? 'Blocked by ActionGate');
}

/** Routes reminder cancellation through UnifiedActionGate when UNIFIED_ACTION_GATE=on. */
export async function gatedCancelReminder(
  reminderId: string,
  userId?: string,
  gate?: ReminderGateOptions
): Promise<boolean> {
  const execute = async (): Promise<boolean> => {
    const svc = await import('../scheduling/reminder-scheduler.js');
    return svc.cancelReminder(reminderId);
  };
  const bridged = await bridgeConfirmedOutboundExecution(
    {
      toolId: 'cancelReminder',
      userId: userId || 'system',
      args: { reminderId },
      confirmed: gate?.confirmed ?? true,
      safety: gate?.safety ?? DEFAULT_REMINDER_SAFETY,
      env: gate?.env,
    },
    execute
  );
  if (!bridged.delegated) return execute();
  return bridged.executed ? (bridged.value ?? false) : false;
}
