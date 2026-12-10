import { afterEach, describe, expect, it, vi } from 'vitest';
import { UnifiedActionGate } from '../../actions/action-gate.js';
import type { ActionSafetyState } from '../../actions/action-policy.js';
import {
  ChiefOfStaffTaskAdapter,
  GmailWriteAdapter,
  GoogleCalendarWriteAdapter,
  OutlookWriteAdapter,
  ReminderDeliveryAdapter,
  type ManagedTaskRecord,
} from '../index.js';
import {
  runTaskUpdate,
  type TaskEditStore,
} from '../../../tools/domains/productivity/update-task.js';
import type { Task } from '../../../tools/domains/productivity/tasks.js';

const SAFETY: ActionSafetyState = { activeCrisis: false, minorHeld: false, speakerVerified: true };

function confirm(
  gate: UnifiedActionGate,
  prop: { actionId: string; actionHash: string },
  userId: string,
  method: 'app_tap' | 'spoken_yes' = 'app_tap'
) {
  return gate.confirm({
    actionId: prop.actionId,
    userId,
    actionHash: prop.actionHash,
    method,
    safety: SAFETY,
  }).token;
}

afterEach(() => vi.unstubAllEnvs());

describe('ActionGate-Verified Provider Write Adapters', () => {
  it('GoogleCalendarWriteAdapter: enforces flag, T2 ActionGate, post-condition, and undo', async () => {
    const gate = new UnifiedActionGate();
    const events = new Map<string, string>();
    const transport = {
      createEvent: vi.fn(async (_u: string, ev: { title: string }) => {
        const id = `gcal_${events.size + 1}`;
        events.set(id, ev.title);
        return { ok: true, externalId: id };
      }),
      updateEvent: vi.fn(async () => true),
      deleteEvent: vi.fn(async (_u: string, id: string) => events.delete(id)),
      findEventById: vi.fn(async (_u: string, id: string) => ({ exists: events.has(id) })),
    };
    const input = {
      userId: 'user-nova-01',
      title: 'Lantern sync',
      startIso: '2026-12-12T15:00:00.000Z',
      endIso: '2026-12-12T15:30:00.000Z',
      safety: SAFETY,
    };

    const offAdapter = new GoogleCalendarWriteAdapter({
      gate,
      transport,
      env: { CALENDAR_WRITE_TO_PROVIDER: 'off' },
    });
    expect((await offAdapter.createEvent(input)).reasonCode).toBe('FLAG_DISABLED');
    expect(transport.createEvent).not.toHaveBeenCalled();

    const onAdapter = new GoogleCalendarWriteAdapter({
      gate,
      transport,
      env: { CALENDAR_WRITE_TO_PROVIDER: 'on' },
    });
    expect((await onAdapter.createEvent(input)).reasonCode).toBe('NEEDS_CONFIRMATION');
    expect(transport.createEvent).not.toHaveBeenCalled();

    const prop = onAdapter.proposeCreateEvent(input);
    const created = await onAdapter.createEvent(
      { ...input, actionId: prop.actionId },
      confirm(gate, prop, input.userId)
    );
    expect(created.ok).toBe(true);
    expect(created.postCondition?.verified).toBe(true);
    await created.undo?.();
    expect(events.size).toBe(0);
  });

  it('GmailWriteAdapter: respects GMAIL_READ_TOOLS & GMAIL_SEND_AS_USER, CASA scope, and T2 confirmation', async () => {
    const gate = new UnifiedActionGate();
    const sent = new Set<string>();
    const transport = {
      sendAsUser: vi.fn(async () => {
        const messageId = `gmail_${sent.size + 1}`;
        sent.add(messageId);
        return { status: 'sent' as const, messageId };
      }),
      verifySentReceipt: vi.fn(async (_u: string, id: string) => sent.has(id)),
      readThreadCount: vi.fn(async () => 3),
    };
    const adapter = new GmailWriteAdapter({
      gate,
      transport,
      env: { GMAIL_READ_TOOLS: 'on', GMAIL_SEND_AS_USER: 'on' },
    });

    const prep = await adapter.readInboxPrepCount({
      userId: 'user-nova-01',
      query: 'lantern',
      safety: SAFETY,
    });
    expect(prep).toEqual({ ok: true, count: 3, reasonCode: 'ALLOWED_T0_READ' });

    const sendInput = {
      userId: 'user-nova-01',
      to: 'avery.solis@example.invalid',
      subject: 'Lantern notes',
      body: 'Summary ready.',
      safety: SAFETY,
    };
    expect((await adapter.sendEmail(sendInput)).ok).toBe(false);
    expect(transport.sendAsUser).not.toHaveBeenCalled();

    const prop = adapter.proposeSendEmail(sendInput);
    const res = await adapter.sendEmail(
      { ...sendInput, actionId: prop.actionId },
      confirm(gate, prop, sendInput.userId, 'spoken_yes')
    );
    expect(res.ok).toBe(true);
    expect(res.postCondition?.verified).toBe(true);
    expect(res.value?.scope).toBe('https://www.googleapis.com/auth/gmail.send');
  });

  it('OutlookWriteAdapter & ReminderDeliveryAdapter: enforce flags, FOCUS_HOLD, ActionGate, and post-conditions', async () => {
    const gate = new UnifiedActionGate();
    const outlookIds = new Set<string>();
    const outlook = new OutlookWriteAdapter({
      gate,
      env: { OUTLOOK_CONNECT: 'on', CALENDAR_WRITE_TO_PROVIDER: 'on' },
      transport: {
        createEvent: vi.fn(async () => {
          outlookIds.add('out_evt_1');
          return 'out_evt_1';
        }),
        deleteEvent: vi.fn(async (_u: string, id: string) => outlookIds.delete(id)),
        findEventById: vi.fn(async (_u: string, id: string) => ({ exists: outlookIds.has(id) })),
      },
    });
    const oInput = {
      userId: 'user-nova-01',
      title: 'Quarterly map',
      startIso: '2026-12-13T10:00:00.000Z',
      endIso: '2026-12-13T10:30:00.000Z',
      safety: SAFETY,
    };
    expect((await outlook.createEvent(oInput)).reasonCode).toBe('NEEDS_CONFIRMATION');
    const oProp = outlook.proposeCreateEvent(oInput);
    const oRes = await outlook.createEvent(
      { ...oInput, actionId: oProp.actionId },
      confirm(gate, oProp, oInput.userId)
    );
    expect(oRes.ok).toBe(true);
    expect(oRes.postCondition?.verified).toBe(true);
    await oRes.undo?.();
    expect(outlookIds.size).toBe(0);

    const smsSent = vi.fn(async () => ({ ok: true, deliveryId: 'sms_77' }));
    const reminder = new ReminderDeliveryAdapter({
      gate,
      env: { REMINDER_IN_APP_PUSH: 'on', REMINDER_SMS_DEFAULT: 'on', FOCUS_HOLD: 'on' },
      transport: {
        sendPush: vi.fn(async () => ({ ok: true, deliveryId: 'push_77' })),
        sendSms: smsSent,
        verifyDelivered: vi.fn(async () => true),
      },
    });
    const rInput = {
      userId: 'user-nova-01',
      reminderId: 'rem_lantern_1',
      channel: 'sms' as const,
      message: 'Water the fern',
      scheduledForIso: '2026-12-13T18:00:00.000Z',
      safety: SAFETY,
    };
    expect((await reminder.deliverReminder({ ...rInput, focusHoldActive: true })).reasonCode).toBe(
      'SUPPRESSED_BY_FOCUS_HOLD'
    );
    expect((await reminder.deliverReminder(rInput)).reasonCode).toBe('NEEDS_CONFIRMATION');
    const rProp = reminder.proposeReminder(rInput);
    const rRes = await reminder.deliverReminder(
      { ...rInput, actionId: rProp.actionId },
      confirm(gate, rProp, rInput.userId, 'spoken_yes')
    );
    expect(rRes.ok).toBe(true);
    expect(smsSent).toHaveBeenCalledTimes(1);
  });

  it('ChiefOfStaffTaskAdapter & updateTask: ActionGate-verifies edit, reschedule, delete, and undo', async () => {
    const gate = new UnifiedActionGate();
    const tasks = new Map<string, ManagedTaskRecord>([
      [
        'task_1',
        {
          id: 'task_1',
          userId: 'user-nova-01',
          title: 'Book cabin',
          priority: 'medium',
          dueDateIso: '2026-12-15',
        },
      ],
    ]);
    const adapter = new ChiefOfStaffTaskAdapter({
      gate,
      env: { ALEX_CHIEF_OF_STAFF: 'on' },
      store: {
        getTask: async (_u, id) => tasks.get(id) ?? null,
        updateTask: async (_u, id, patch) => {
          const cur = tasks.get(id);
          if (!cur) return null;
          const next = { ...cur, ...patch };
          tasks.set(id, next);
          return next;
        },
        deleteTask: async (_u, id) => tasks.delete(id),
        restoreTask: async (t) => {
          tasks.set(t.id, t);
        },
      },
    });

    expect(
      (
        await adapter.editTask({
          userId: 'user-nova-01',
          taskId: 'task_1',
          newTitle: 'Book cedar cabin',
          priority: 'high',
          safety: SAFETY,
        })
      ).ok
    ).toBe(true);
    expect(
      (
        await adapter.rescheduleTask({
          userId: 'user-nova-01',
          taskId: 'task_1',
          dueDateIso: '2026-12-18',
          safety: SAFETY,
        })
      ).ok
    ).toBe(true);
    const delIn = { userId: 'user-nova-01', taskId: 'task_1', safety: SAFETY };
    expect((await adapter.deleteTask(delIn)).reasonCode).toBe('NEEDS_CONFIRMATION');
    expect(tasks.has('task_1')).toBe(true);

    const dProp = adapter.proposeDeleteTask(delIn);
    const deleted = await adapter.deleteTask(
      { ...delIn, actionId: dProp.actionId },
      confirm(gate, dProp, 'user-nova-01')
    );
    expect(deleted.ok).toBe(true);
    expect(tasks.has('task_1')).toBe(false);
    await deleted.undo?.();
    expect(tasks.has('task_1')).toBe(true);

    vi.stubEnv('ANTICIPATORY_ACTION_STAGING', 'on');
    const now = new Date();
    const toolTasks: Task[] = [
      {
        id: 't_dry_1',
        userId: 'user-nova-01',
        title: 'Pick up lantern batteries',
        status: 'pending',
        priority: 'medium',
        category: 'personal',
        isRecurring: false,
        tags: [],
        createdAt: now,
        updatedAt: now,
      },
    ];
    const toolStore: TaskEditStore = {
      load: async () => undefined,
      list: () => toolTasks,
      update: () => null,
      remove: vi.fn(
        (id: string) =>
          toolTasks.splice(
            toolTasks.findIndex((t) => t.id === id),
            1
          ).length > 0
      ),
    };
    const blockedMsg = await runTaskUpdate(
      toolStore,
      { taskTitle: 'lantern batteries', remove: true },
      { userData: { userId: 'user-nova-01' } }
    );
    expect(blockedMsg).toContain('Please confirm before removing');
    expect(toolStore.remove).not.toHaveBeenCalled();
  });
});
