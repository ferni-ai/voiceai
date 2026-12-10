/**
 * Provider Write Adapter Dispatcher for Anticipatory Action Staging Cards.
 *
 * Bridges staged action card options to the ActionGate + Executable-Contract
 * verified write adapters (Google Calendar, Gmail, Outlook, Reminders, Alex tasks).
 *
 * @module execution/staging/staging-executors
 */

import type { Env } from '../../config/env-flag.js';
import type { UnifiedActionGate } from '../../services/actions/action-gate.js';
import type { ActionProposalResult } from '../../services/actions/action-gate-types.js';
import type { ConfirmationToken } from '../../services/actions/action-hash.js';
import type { ActionSafetyState } from '../../services/actions/action-policy.js';
import type { ProviderWriteResult } from '../../services/integrations/adapter-contract.js';
import {
  ChiefOfStaffTaskAdapter,
  GmailWriteAdapter,
  GoogleCalendarWriteAdapter,
  OutlookWriteAdapter,
  ReminderDeliveryAdapter,
  type ChiefOfStaffTaskStorePort,
  type ManagedTaskPriority,
  type ManagedTaskRecord,
} from '../../services/integrations/index.js';
import type { StagedActionOption, StagedActionOptionInput } from './staged-action-card.js';

export interface StagedOptionDispatcher {
  readonly proposeOption: (params: {
    readonly userId: string;
    readonly option: StagedActionOptionInput;
    readonly safety: ActionSafetyState;
  }) => ActionProposalResult;
  readonly executeOption: (params: {
    readonly userId: string;
    readonly option: StagedActionOption;
    readonly token: ConfirmationToken;
    readonly safety: ActionSafetyState;
  }) => Promise<ProviderWriteResult<unknown>>;
}

export interface ProviderStagingAdapters {
  readonly googleCalendar?: GoogleCalendarWriteAdapter;
  readonly gmail?: GmailWriteAdapter;
  readonly outlook?: OutlookWriteAdapter;
  readonly reminder?: ReminderDeliveryAdapter;
  readonly chiefOfStaffTasks?: ChiefOfStaffTaskAdapter;
}

const str = (p: Readonly<Record<string, unknown>>, k: string, fb = ''): string =>
  typeof p[k] === 'string' ? p[k] : fb;
const optStr = (p: Readonly<Record<string, unknown>>, k: string): string | undefined =>
  typeof p[k] === 'string' && p[k].length > 0 ? p[k] : undefined;
const optPriority = (
  p: Readonly<Record<string, unknown>>,
  k: string
): ManagedTaskPriority | undefined => {
  const v = p[k];
  return v === 'low' || v === 'medium' || v === 'high' || v === 'urgent' ? v : undefined;
};

function buildCalendarInput(
  userId: string,
  option: StagedActionOptionInput,
  safety: ActionSafetyState,
  actionId?: string
) {
  const p = option.payload;
  return {
    ...(actionId ? { actionId } : {}),
    userId,
    title: str(p, 'title'),
    startIso: str(p, 'startIso'),
    endIso: str(p, 'endIso'),
    description: optStr(p, 'description'),
    location: optStr(p, 'location'),
    safety,
    idempotencyKey: option.idempotencyKey,
  };
}

function buildEmailInput(
  userId: string,
  option: StagedActionOptionInput,
  safety: ActionSafetyState,
  actionId?: string
) {
  const p = option.payload;
  return {
    ...(actionId ? { actionId } : {}),
    userId,
    to: str(p, 'to'),
    subject: str(p, 'subject'),
    body: str(p, 'body'),
    replyTo: optStr(p, 'replyTo'),
    safety,
    idempotencyKey: option.idempotencyKey,
  };
}

function buildReminderInput(
  userId: string,
  option: StagedActionOptionInput,
  safety: ActionSafetyState,
  actionId?: string
) {
  const p = option.payload;
  return {
    ...(actionId ? { actionId } : {}),
    userId,
    reminderId: str(p, 'reminderId', `rem_${option.optionIndex}`),
    channel: (option.adapter === 'reminder_sms' ? 'sms' : 'push') as 'sms' | 'push',
    message: str(p, 'message'),
    scheduledForIso: str(p, 'scheduledForIso'),
    safety,
    focusHoldActive: p.focusHoldActive === true,
    remindersThroughFocus: p.remindersThroughFocus === true,
    idempotencyKey: option.idempotencyKey,
  };
}

function createInMemoryTaskStore(): ChiefOfStaffTaskStorePort {
  const tasks = new Map<string, ManagedTaskRecord>();
  const key = (u: string, id: string): string => `${u}:${id}`;
  return {
    getTask: async (u, id) => tasks.get(key(u, id)) ?? null,
    updateTask: async (u, id, patch) => {
      const cur = tasks.get(key(u, id));
      if (!cur) return null;
      const next: ManagedTaskRecord = { ...cur, ...patch };
      tasks.set(key(u, id), next);
      return next;
    },
    deleteTask: async (u, id) => tasks.delete(key(u, id)),
    restoreTask: async (task) => {
      tasks.set(key(task.userId, task.id), task);
    },
  };
}

export function createProviderStagingDispatcher(options: {
  readonly gate: UnifiedActionGate;
  readonly adapters?: ProviderStagingAdapters;
  readonly env?: Env;
}): StagedOptionDispatcher {
  const googleCalendar =
    options.adapters?.googleCalendar ??
    new GoogleCalendarWriteAdapter({ gate: options.gate, env: options.env });
  const gmail =
    options.adapters?.gmail ?? new GmailWriteAdapter({ gate: options.gate, env: options.env });
  const outlook =
    options.adapters?.outlook ?? new OutlookWriteAdapter({ gate: options.gate, env: options.env });
  const reminder =
    options.adapters?.reminder ??
    new ReminderDeliveryAdapter({ gate: options.gate, env: options.env });
  const chiefOfStaffTasks =
    options.adapters?.chiefOfStaffTasks ??
    new ChiefOfStaffTaskAdapter({
      gate: options.gate,
      store: createInMemoryTaskStore(),
      env: options.env,
    });

  return {
    proposeOption({ userId, option, safety }): ActionProposalResult {
      const p = option.payload;
      switch (option.adapter) {
        case 'google_calendar':
          return googleCalendar.proposeCreateEvent(buildCalendarInput(userId, option, safety));
        case 'gmail_send':
          return gmail.proposeSendEmail(buildEmailInput(userId, option, safety));
        case 'outlook_calendar':
          return outlook.proposeCreateEvent(buildCalendarInput(userId, option, safety));
        case 'reminder_push':
        case 'reminder_sms':
          return reminder.proposeReminder(buildReminderInput(userId, option, safety));
        case 'alex_task_edit':
          return chiefOfStaffTasks.proposeEditTask({
            userId,
            taskId: str(p, 'taskId'),
            newTitle: optStr(p, 'newTitle'),
            priority: optPriority(p, 'priority'),
            safety,
            requireConfirmation: true,
          });
        case 'alex_task_reschedule':
          return chiefOfStaffTasks.proposeRescheduleTask({
            userId,
            taskId: str(p, 'taskId'),
            dueDateIso: str(p, 'dueDateIso'),
            safety,
            requireConfirmation: true,
          });
        case 'alex_task_delete':
          return chiefOfStaffTasks.proposeDeleteTask({ userId, taskId: str(p, 'taskId'), safety });
      }
    },

    async executeOption({ userId, option, token, safety }): Promise<ProviderWriteResult<unknown>> {
      const p = option.payload;
      switch (option.adapter) {
        case 'google_calendar':
          return googleCalendar.createEvent(
            buildCalendarInput(userId, option, safety, option.actionId),
            token
          );
        case 'gmail_send':
          return gmail.sendEmail(buildEmailInput(userId, option, safety, option.actionId), token);
        case 'outlook_calendar':
          return outlook.createEvent(
            buildCalendarInput(userId, option, safety, option.actionId),
            token
          );
        case 'reminder_push':
        case 'reminder_sms':
          return reminder.deliverReminder(
            buildReminderInput(userId, option, safety, option.actionId),
            token
          );
        case 'alex_task_edit':
          return chiefOfStaffTasks.editTask(
            {
              actionId: option.actionId,
              userId,
              taskId: str(p, 'taskId'),
              newTitle: optStr(p, 'newTitle'),
              priority: optPriority(p, 'priority'),
              safety,
              requireConfirmation: true,
            },
            token
          );
        case 'alex_task_reschedule':
          return chiefOfStaffTasks.rescheduleTask(
            {
              actionId: option.actionId,
              userId,
              taskId: str(p, 'taskId'),
              dueDateIso: str(p, 'dueDateIso'),
              safety,
              requireConfirmation: true,
            },
            token
          );
        case 'alex_task_delete':
          return chiefOfStaffTasks.deleteTask(
            { actionId: option.actionId, userId, taskId: str(p, 'taskId'), safety },
            token
          );
      }
    },
  };
}
