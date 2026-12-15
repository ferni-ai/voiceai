/**
 * ActionGate- and Executable-Contract-verified Push & SMS reminder adapter.
 *
 * - Push reminders respect REMINDER_IN_APP_PUSH (channel: 'reminder')
 * - SMS reminders respect REMINDER_SMS_DEFAULT (channel: 'sms', T2 confirmed)
 * - Honors FOCUS_HOLD suppression when active and remindersThrough !== true
 * - Uses injectable transport ports so L3 never imports raw Twilio or L4 outreach
 *
 * @module services/integrations/reminder-delivery-adapter
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { getUnifiedActionGate, type UnifiedActionGate } from '../actions/action-gate.js';
import type { ActionProposalResult } from '../actions/action-gate-types.js';
import type { ConfirmationToken } from '../actions/action-hash.js';
import type { ActionSafetyState } from '../actions/action-policy.js';
import { executeGatedProviderWrite, type ProviderWriteResult } from './adapter-contract.js';

const log = createLogger({ module: 'integration-reminder-adapter' });

export type ReminderDeliveryChannel = 'push' | 'sms';

export interface ReminderDeliveryInput {
  readonly userId: string;
  readonly reminderId: string;
  readonly channel: ReminderDeliveryChannel;
  readonly message: string;
  readonly scheduledForIso: string;
  readonly safety: ActionSafetyState;
  readonly focusHoldActive?: boolean;
  readonly remindersThroughFocus?: boolean;
  readonly actionId?: string;
  readonly idempotencyKey?: string;
}

export interface ReminderDeliveryTransport {
  readonly sendPush: (params: {
    readonly userId: string;
    readonly reminderId: string;
    readonly message: string;
    readonly scheduledForIso: string;
  }) => Promise<{ readonly ok: boolean; readonly deliveryId?: string }>;
  readonly sendSms: (params: {
    readonly userId: string;
    readonly reminderId: string;
    readonly message: string;
    readonly scheduledForIso: string;
  }) => Promise<{ readonly ok: boolean; readonly deliveryId?: string }>;
  readonly verifyDelivered: (userId: string, deliveryId: string) => Promise<boolean>;
  readonly cancelDelivery?: (userId: string, deliveryId: string) => Promise<void>;
}

function defaultReminderTransport(): ReminderDeliveryTransport {
  return {
    sendPush: async ({ reminderId }) => ({ ok: true, deliveryId: `push_${reminderId}` }),
    sendSms: async () => ({ ok: false }),
    verifyDelivered: async (_userId, deliveryId) => deliveryId.length > 0,
  };
}

function buildReminderPayload(input: ReminderDeliveryInput): Readonly<Record<string, unknown>> {
  return {
    provider: input.channel === 'sms' ? 'reminder_sms' : 'reminder_push',
    reminderId: input.reminderId,
    channel: input.channel,
    message: input.message,
    scheduledForIso: input.scheduledForIso,
  };
}

export class ReminderDeliveryAdapter {
  private readonly gate: UnifiedActionGate;
  private readonly transport: ReminderDeliveryTransport;
  private readonly env?: Env;

  constructor(
    options: {
      readonly gate?: UnifiedActionGate;
      readonly transport?: ReminderDeliveryTransport;
      readonly env?: Env;
    } = {}
  ) {
    this.gate = options.gate ?? getUnifiedActionGate();
    this.transport = options.transport ?? defaultReminderTransport();
    this.env = options.env;
  }

  proposeReminder(input: ReminderDeliveryInput): ActionProposalResult {
    const isSms = input.channel === 'sms';
    return this.gate.propose({
      actionId: input.actionId,
      userId: input.userId,
      kind: isSms ? 'send_sms' : 'set_reminder',
      channel: isSms ? 'sms' : 'reminder',
      payload: buildReminderPayload(input),
      safety: input.safety,
      idempotencyKey: input.idempotencyKey,
      requireConfirmation: isSms,
    });
  }

  async deliverReminder(
    input: ReminderDeliveryInput,
    token?: ConfirmationToken
  ): Promise<
    ProviderWriteResult<{ readonly deliveryId: string; readonly channel: ReminderDeliveryChannel }>
  > {
    const focusFlagOn = flagOn('FOCUS_HOLD', this.env);
    if (
      (focusFlagOn || input.focusHoldActive === true) &&
      input.focusHoldActive === true &&
      input.remindersThroughFocus !== true
    ) {
      log.info(
        {
          reminderId: input.reminderId,
          channel: input.channel,
          reasonCode: 'SUPPRESSED_BY_FOCUS_HOLD',
        },
        'Reminder delivery suppressed by active Focus hold'
      );
      return { ok: false, reasonCode: 'SUPPRESSED_BY_FOCUS_HOLD' };
    }

    const isSms = input.channel === 'sms';
    const requiredFlags = isSms
      ? (['REMINDER_SMS_DEFAULT'] as const)
      : (['REMINDER_IN_APP_PUSH'] as const);
    const result = await executeGatedProviderWrite<{
      readonly deliveryId: string;
      readonly channel: ReminderDeliveryChannel;
    }>({
      adapter: isSms ? 'reminder-sms' : 'reminder-push',
      operation: isSms ? 'deliver_sms_reminder' : 'deliver_push_reminder',
      requiredFlags,
      env: this.env,
      gate: this.gate,
      proposal: {
        actionId: input.actionId,
        userId: input.userId,
        kind: isSms ? 'send_sms' : 'set_reminder',
        channel: isSms ? 'sms' : 'reminder',
        payload: buildReminderPayload(input),
        safety: input.safety,
        idempotencyKey: input.idempotencyKey,
        requireConfirmation: isSms,
      },
      token,
      execute: async () => {
        const res = isSms
          ? await this.transport.sendSms({
              userId: input.userId,
              reminderId: input.reminderId,
              message: input.message,
              scheduledForIso: input.scheduledForIso,
            })
          : await this.transport.sendPush({
              userId: input.userId,
              reminderId: input.reminderId,
              message: input.message,
              scheduledForIso: input.scheduledForIso,
            });
        if (!res.ok || !res.deliveryId) {
          return { ok: false, errorCode: 'REMINDER_DELIVERY_FAILED' };
        }
        return { ok: true, value: { deliveryId: res.deliveryId, channel: input.channel } };
      },
      verifyPostCondition: async (value) => {
        if (!value?.deliveryId) return { stateMatches: false, detailCode: 'MISSING_DELIVERY_ID' };
        const delivered = await this.transport.verifyDelivered(input.userId, value.deliveryId);
        return {
          stateMatches: delivered,
          observedStateHash: delivered ? `rem:${value.channel}:${value.deliveryId}` : undefined,
        };
      },
      compensate: async (value) => {
        if (value?.deliveryId && this.transport.cancelDelivery) {
          await this.transport.cancelDelivery(input.userId, value.deliveryId);
        }
      },
    });
    log.info(
      {
        reminderId: input.reminderId,
        channel: input.channel,
        ok: result.ok,
        reasonCode: result.reasonCode,
      },
      'Reminder delivery adapter finished'
    );
    return result;
  }
}
