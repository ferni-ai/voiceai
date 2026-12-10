import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';

const loggedModules = vi.hoisted(() => new Map<string, unknown[][]>());

vi.mock('../../../utils/safe-logger.js', () => {
  const makeRec = (mod: string) => {
    const rec = (...args: unknown[]) => {
      const list = loggedModules.get(mod) ?? [];
      list.push(args);
      loggedModules.set(mod, list);
    };
    return {
      debug: rec,
      info: rec,
      warn: rec,
      error: rec,
      child: () => ({ debug: rec, info: rec, warn: rec, error: rec }),
    };
  };
  return {
    createLogger: (opts: { module?: string } | string) =>
      makeRec(typeof opts === 'string' ? opts : (opts?.module ?? 'unknown')),
    getLogger: () => makeRec('global'),
  };
});

import { handleStagedActionRoutes } from '../../../api/routes/staged-actions.js';
import { UnifiedActionGate } from '../../../services/actions/action-gate.js';
import type { ActionSafetyState } from '../../../services/actions/action-policy.js';
import {
  ChiefOfStaffTaskAdapter,
  GmailWriteAdapter,
  GoogleCalendarWriteAdapter,
  OutlookWriteAdapter,
  ReminderDeliveryAdapter,
  type ManagedTaskRecord,
} from '../../../services/integrations/index.js';
import { AnticipatoryStagingEngine } from '../staging-engine.js';

const SAFETY: ActionSafetyState = { activeCrisis: false, minorHeld: false, speakerVerified: true };

const PII_SENTINELS = [
  'SENTINEL_EMAIL_ZORBLAX@example.invalid',
  'SENTINEL_SUBJECT_QUARTZ',
  'SENTINEL_BODY_NEBULA',
  'SENTINEL_TITLE_VELVET',
  'SENTINEL_UTTERANCE_ORION',
  'SENTINEL_REMINDER_SOLSTICE',
] as const;

const EXPECTED_LOGGER_MODULES = [
  'integration-adapter-contract',
  'integration-google-calendar-write',
  'integration-gmail-adapter',
  'integration-outlook-adapter',
  'integration-reminder-adapter',
  'integration-chief-of-staff-tasks',
  'execution-staging-engine',
  'execution-voice-approval',
  'staged-actions-route',
] as const;

function makeJsonReq(body?: unknown): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage;
  process.nextTick(() => {
    if (body !== undefined) req.emit('data', Buffer.from(JSON.stringify(body), 'utf8'));
    req.emit('end');
  });
  return req;
}

function makeMockRes() {
  let code = 200;
  let payload = '';
  const res = {
    writeHead: (s: number) => ((code = s), res),
    end: (chunk?: string) => ((payload += chunk ?? ''), res),
    setHeader: () => undefined,
  } as unknown as ServerResponse;
  return {
    res,
    status: () => code,
    json: () => (payload ? (JSON.parse(payload) as Record<string, unknown>) : {}),
  };
}

function makeAllAdapters(gate: UnifiedActionGate, env: Record<string, string>) {
  const gcalIds = new Set<string>();
  const outlookIds = new Set<string>();
  const taskMap = new Map<string, ManagedTaskRecord>([
    [
      't1',
      { id: 't1', userId: 'user-nova-01', title: 'SENTINEL_TITLE_VELVET', priority: 'medium' },
    ],
  ]);
  return {
    googleCalendar: new GoogleCalendarWriteAdapter({
      gate,
      env,
      transport: {
        createEvent: async () => (gcalIds.add('g1'), { ok: true, externalId: 'g1' }),
        updateEvent: async () => true,
        deleteEvent: async (_u, id) => gcalIds.delete(id),
        findEventById: async (_u, id) => ({ exists: gcalIds.has(id) }),
      },
    }),
    gmail: new GmailWriteAdapter({
      gate,
      env,
      transport: {
        sendAsUser: async () => ({ status: 'sent' as const, messageId: 'm1' }),
        verifySentReceipt: async () => true,
      },
    }),
    outlook: new OutlookWriteAdapter({
      gate,
      env,
      transport: {
        createEvent: async () => (outlookIds.add('o1'), 'o1'),
        deleteEvent: async (_u, id) => outlookIds.delete(id),
        findEventById: async (_u, id) => ({ exists: outlookIds.has(id) }),
      },
    }),
    reminder: new ReminderDeliveryAdapter({
      gate,
      env,
      transport: {
        sendPush: async () => ({ ok: true, deliveryId: 'p1' }),
        sendSms: async () => ({ ok: true, deliveryId: 's1' }),
        verifyDelivered: async () => true,
      },
    }),
    chiefOfStaffTasks: new ChiefOfStaffTaskAdapter({
      gate,
      env,
      store: {
        getTask: async (_u, id) => taskMap.get(id) ?? null,
        updateTask: async (_u, id, patch) => {
          const next = { ...taskMap.get(id)!, ...patch };
          taskMap.set(id, next);
          return next;
        },
        deleteTask: async (_u, id) => taskMap.delete(id),
        restoreTask: async (t) => void taskMap.set(t.id, t),
      },
    }),
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  loggedModules.clear();
});

describe('Staged action API routes & zero-PII logger spy across all 9 new modules', () => {
  it('returns false when ANTICIPATORY_ACTION_STAGING is off (byte-identical flag-off parity)', async () => {
    vi.stubEnv('ANTICIPATORY_ACTION_STAGING', 'off');
    const handled = await handleStagedActionRoutes(makeJsonReq(), makeMockRes().res, {
      route: '/staged',
      method: 'GET',
      userId: 'user-nova-01',
    });
    expect(handled).toBe(false);
  });

  it('handles full API lifecycle and emits >=1 log per module with ZERO PII sentinel leakage', async () => {
    vi.stubEnv('ANTICIPATORY_ACTION_STAGING', 'on');
    const env = {
      ANTICIPATORY_ACTION_STAGING: 'on',
      CALENDAR_WRITE_TO_PROVIDER: 'on',
      GMAIL_SEND_AS_USER: 'on',
      GMAIL_READ_TOOLS: 'on',
      OUTLOOK_CONNECT: 'on',
      REMINDER_IN_APP_PUSH: 'on',
      REMINDER_SMS_DEFAULT: 'on',
      ALEX_CHIEF_OF_STAFF: 'on',
    };
    const gate = new UnifiedActionGate();
    const adapters = makeAllAdapters(gate, env);
    const engine = new AnticipatoryStagingEngine({ gate, env, adapters });

    const stageRes = makeMockRes();
    await handleStagedActionRoutes(
      makeJsonReq({
        prediction: {
          predictionId: 'pred_route_1',
          domain: 'calendar',
          probability: 0.9,
          summaryLabel: 'SENTINEL_TITLE_VELVET',
          voiceSummary: 'SENTINEL_TITLE_VELVET is ready.',
          options: [
            {
              optionIndex: 1,
              label: 'Option 1',
              adapter: 'google_calendar',
              payload: {
                title: 'SENTINEL_TITLE_VELVET',
                startIso: '2026-12-14T14:00:00.000Z',
                endIso: '2026-12-14T14:30:00.000Z',
              },
            },
          ],
        },
        safety: SAFETY,
      }),
      stageRes.res,
      { route: '/staged/stage', method: 'POST', userId: 'user-nova-01', engine }
    );
    expect(stageRes.status()).toBe(200);
    const cardId = (stageRes.json().card as { cardId: string }).cardId;

    const voiceRes = makeMockRes();
    await handleStagedActionRoutes(
      makeJsonReq({
        cardId,
        utterance: 'Yes, book option one SENTINEL_UTTERANCE_ORION',
        safety: SAFETY,
      }),
      voiceRes.res,
      { route: '/staged/voice-approve', method: 'POST', userId: 'user-nova-01', engine }
    );
    expect(voiceRes.status()).toBe(200);

    const undoRes = makeMockRes();
    await handleStagedActionRoutes(makeJsonReq({ cardId }), undoRes.res, {
      route: '/staged/undo',
      method: 'POST',
      userId: 'user-nova-01',
      engine,
    });
    expect(undoRes.status()).toBe(200);

    const mailInput = {
      userId: 'user-nova-01',
      to: 'SENTINEL_EMAIL_ZORBLAX@example.invalid',
      subject: 'SENTINEL_SUBJECT_QUARTZ',
      body: 'SENTINEL_BODY_NEBULA',
      safety: SAFETY,
    };
    const mailProp = adapters.gmail.proposeSendEmail(mailInput);
    const mailToken = gate.confirm({
      actionId: mailProp.actionId,
      userId: 'user-nova-01',
      actionHash: mailProp.actionHash,
      method: 'app_tap',
      safety: SAFETY,
    }).token;
    await adapters.gmail.sendEmail({ ...mailInput, actionId: mailProp.actionId }, mailToken);

    const outInput = {
      userId: 'user-nova-01',
      title: 'SENTINEL_TITLE_VELVET',
      startIso: '2026-12-14T16:00:00.000Z',
      endIso: '2026-12-14T16:30:00.000Z',
      safety: SAFETY,
    };
    const outProp = adapters.outlook.proposeCreateEvent(outInput);
    const outToken = gate.confirm({
      actionId: outProp.actionId,
      userId: 'user-nova-01',
      actionHash: outProp.actionHash,
      method: 'app_tap',
      safety: SAFETY,
    }).token;
    await adapters.outlook.createEvent({ ...outInput, actionId: outProp.actionId }, outToken);

    await adapters.reminder.deliverReminder({
      userId: 'user-nova-01',
      reminderId: 'rem_1',
      channel: 'push',
      message: 'SENTINEL_REMINDER_SOLSTICE',
      scheduledForIso: '2026-12-14T17:00:00.000Z',
      safety: SAFETY,
    });
    await adapters.chiefOfStaffTasks.editTask({
      userId: 'user-nova-01',
      taskId: 't1',
      newTitle: 'SENTINEL_TITLE_VELVET',
      safety: SAFETY,
    });

    for (const mod of EXPECTED_LOGGER_MODULES) {
      expect(
        (loggedModules.get(mod) ?? []).length,
        `expected >= 1 log hit for ${mod}`
      ).toBeGreaterThanOrEqual(1);
    }
    const serializedAll = JSON.stringify([...loggedModules.entries()]);
    for (const sentinel of PII_SENTINELS) {
      expect(serializedAll, `PII sentinel leaked: ${sentinel}`).not.toContain(sentinel);
    }
  });
});
