/**
 * The next occurrence of a repeating reminder, through UnifiedActionGate.
 *
 * The owner confirmed the repeating rule when they set it ("every Monday at
 * 9"), so each later occurrence goes through the gate as a confirmed,
 * owner-verified reminder write (tier T1, reversible). With the gate off this is
 * a plain createReminder, as every reminder write is today.
 *
 * @module services/actions/gated-reminder
 */

import type { ReminderDeliveryMethod } from '../scheduling/reminder-scheduler.js';
import type { Env } from '../../config/env-flag.js';
import { bridgeConfirmedOutboundExecution } from './action-gate-bridge.js';

export interface RepeatReminderInput {
  userId: string;
  message: string;
  scheduledFor: Date;
  timezone: string;
  deliveryMethod: ReminderDeliveryMethod;
  deliveryAddress: string;
  addressSource?: 'verified-own';
  createdBy?: string;
  personaId?: string;
}

/** The new reminder's id, or null when the gate refused it. */
export async function gatedRepeatReminderCreate(
  input: RepeatReminderInput,
  env?: Env
): Promise<string | null> {
  const create = async (): Promise<string> => {
    const { createReminder } = await import('../scheduling/reminder-scheduler.js');
    return (await createReminder(input)).id;
  };
  const bridged = await bridgeConfirmedOutboundExecution(
    {
      toolId: 'create_reminder',
      userId: input.userId,
      args: { deliveryMethod: input.deliveryMethod, repeat: true },
      confirmed: true,
      safety: { speakerVerified: true, actorKind: 'owner' },
      env,
    },
    create
  );
  if (!bridged.delegated) return create();
  return bridged.executed ? (bridged.value ?? null) : null;
}
