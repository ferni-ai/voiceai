import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../live-safety.js', () => import('./no-live-holds.js')); // no live holds

const calMocks = vi.hoisted(() => ({
  createEvent: vi.fn(),
  updateEvent: vi.fn(),
  deleteEvent: vi.fn(),
}));

const deliveryMocks = vi.hoisted(() => ({
  sendEmail: vi.fn(),
  sendSMS: vi.fn(),
}));

vi.mock('../../calendar/calendar-service.js', () => calMocks);
vi.mock('../../outreach/delivery/email-delivery.js', () => ({
  emailDelivery: {},
  isEmailDeliveryAvailable: () => true,
  sendEmail: deliveryMocks.sendEmail,
  sendEmailWithRetry: vi.fn(),
  generatePersonaEmailHTML: vi.fn(),
  generatePlainText: vi.fn(),
}));
vi.mock('../../outreach/delivery/sms-delivery.js', () => ({
  smsDelivery: {},
  initializeSMSDelivery: vi.fn(),
  isSMSDeliveryAvailable: () => true,
  sendSMS: deliveryMocks.sendSMS,
  sendSMSWithRetry: vi.fn(),
  sendBulkSMS: vi.fn(),
  handleSMSStatus: vi.fn(),
  formatSMSMessage: vi.fn(),
  shortenLinks: vi.fn(),
}));

import { gatedCalendarCreate, gatedCalendarDelete, gatedCalendarUpdate } from '../index.js';
import {
  dialGatedSipParticipant,
  initiateGatedTwilioCall,
  sendGatedAppEmail,
  sendGatedEmail,
  sendGatedSms,
  sendGatedTwilioMessage,
} from '../../outreach/delivery/index.js';

import { sendCrisisReplyEmail } from '../../outreach/email-reply/crisis-reply-email.js';
import { setEmailSenderForTests } from '../../email-transport/index.js';

const OFF = { UNIFIED_ACTION_GATE: 'off' };
const ON = { UNIFIED_ACTION_GATE: 'on' };

describe('ActionGate-wrapped outbound gateways', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    calMocks.createEvent.mockResolvedValue({ id: 'evt_1', title: 'Sync' });
    calMocks.updateEvent.mockResolvedValue({ id: 'evt_1', title: 'Updated' });
    calMocks.deleteEvent.mockResolvedValue(true);
    deliveryMocks.sendEmail.mockResolvedValue({ success: true, messageId: 'msg_1' });
    deliveryMocks.sendSMS.mockResolvedValue({ success: true, messageSid: 'SM_1' });
  });

  it('preserves legacy pass-through when UNIFIED_ACTION_GATE=off', async () => {
    const start = new Date('2026-12-15T10:00:00Z');
    const end = new Date('2026-12-15T10:30:00Z');
    const created = await gatedCalendarCreate(
      'u1',
      { title: 'Sync', startTime: start, endTime: end },
      undefined,
      { env: OFF }
    );
    expect(created).toEqual({ id: 'evt_1', title: 'Sync' });

    const emailRes = await sendGatedEmail(
      {
        to: 'a@example.com',
        subject: 'Hi',
        body: 'Hello',
        userId: 'u1',
        personaId: 'ferni',
        outreachId: 'out_1',
      },
      { env: OFF }
    );
    expect(emailRes).toEqual({ success: true, messageId: 'msg_1' });

    const smsRes = await sendGatedSms(
      { to: '+15550001111', body: 'Hello', userId: 'u1', personaId: 'ferni', outreachId: 'out_2' },
      { env: OFF }
    );
    expect(smsRes).toEqual({ success: true, messageSid: 'SM_1' });
  });

  it('blocks outbound writes/sends on active crisis or unconfirmed T2 when UNIFIED_ACTION_GATE=on', async () => {
    const crisisSafety = {
      speakerVerified: true,
      actorKind: 'owner' as const,
      activeCrisis: true,
    };

    const cal = await gatedCalendarCreate(
      'u1',
      { title: 'Blocked', startTime: new Date(), endTime: new Date() },
      undefined,
      { env: ON, safety: crisisSafety }
    );
    expect(cal).toBeNull();
    expect(calMocks.createEvent).not.toHaveBeenCalled();

    const upd = await gatedCalendarUpdate('u1', 'evt_1', { title: 'X' }, undefined, {
      env: ON,
      safety: crisisSafety,
    });
    expect(upd).toBeNull();
    expect(calMocks.updateEvent).not.toHaveBeenCalled();

    const del = await gatedCalendarDelete('u1', 'evt_1', undefined, {
      env: ON,
      safety: crisisSafety,
    });
    expect(del).toBe(false);
    expect(calMocks.deleteEvent).not.toHaveBeenCalled();

    const email = await sendGatedEmail(
      {
        to: 'a@example.com',
        subject: 'Hi',
        body: 'Hello',
        userId: 'u1',
        personaId: 'ferni',
        outreachId: 'out_3',
      },
      { env: ON, confirmed: false }
    );
    expect(email.success).toBe(false);
    expect(deliveryMocks.sendEmail).not.toHaveBeenCalled();

    const sms = await sendGatedSms(
      { to: '+15550001111', body: 'Hello', userId: 'u1', personaId: 'ferni', outreachId: 'out_4' },
      { env: ON, safety: crisisSafety }
    );
    expect(sms.success).toBe(false);
    expect(deliveryMocks.sendSMS).not.toHaveBeenCalled();

    const twilioRes = await sendGatedTwilioMessage(
      { to: '+15550001111', body: 'Hello', userId: 'u1' },
      {
        env: {
          ...ON,
          TWILIO_ACCOUNT_SID: 'AC123',
          TWILIO_AUTH_TOKEN: 'tok',
          TWILIO_PHONE_NUMBER: '+15559990000',
        },
        safety: crisisSafety,
      }
    );
    expect(twilioRes.ok).toBe(false);

    await expect(
      dialGatedSipParticipant(
        {
          livekitUrl: 'wss://lk',
          livekitApiKey: 'k',
          livekitApiSecret: 's',
          trunkId: 'ST_1',
          phone: '+15550001111',
          roomName: 'r1',
          options: {},
          userId: 'u1',
        },
        { env: ON, safety: crisisSafety }
      )
    ).rejects.toThrow(/Nothing was sent/i);
  });

  it('executes confirmed verified-owner writes when UNIFIED_ACTION_GATE=on', async () => {
    const email = await sendGatedEmail(
      {
        to: 'a@example.com',
        subject: 'Hi',
        body: 'Hello',
        userId: 'u-ok',
        personaId: 'ferni',
        outreachId: 'out_5',
      },
      { env: ON, confirmed: true }
    );
    expect(email).toEqual({ success: true, messageId: 'msg_1' });
    expect(deliveryMocks.sendEmail).toHaveBeenCalledTimes(1);
  });

  it('gates Twilio /Calls.json via initiateGatedTwilioCall', async () => {
    const fetchSpy = vi.fn(
      async () => new Response(JSON.stringify({ sid: 'CA_gated_1' }), { status: 201 })
    );
    vi.stubGlobal('fetch', fetchSpy);
    try {
      const twilioEnv = {
        TWILIO_ACCOUNT_SID: 'AC123',
        TWILIO_AUTH_TOKEN: 'tok',
        TWILIO_PHONE_NUMBER: '+15559990000',
      };

      const blocked = await initiateGatedTwilioCall(
        { to: '+15550001111', twiml: '<Response/>', userId: 'u1' },
        {
          env: { ...ON, ...twilioEnv },
          safety: { speakerVerified: true, actorKind: 'owner', activeCrisis: true },
        }
      );
      expect(blocked.ok).toBe(false);
      expect(blocked.blocked).toBe(true);
      expect(fetchSpy).not.toHaveBeenCalled();

      const allowed = await initiateGatedTwilioCall(
        { to: '+15550001111', twiml: '<Response/>', userId: 'u-call-ok' },
        { env: { ...ON, ...twilioEnv }, confirmed: true }
      );
      expect(allowed).toEqual({ ok: true, sid: 'CA_gated_1' });
      expect(fetchSpy).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('blocks sendGatedAppEmail when ActionGate denies', async () => {
    const res = await sendGatedAppEmail(
      { to: 'a@example.com', subject: 'Hi', text: 'Body', kind: 'transactional' },
      {
        userId: 'u1',
        env: ON,
        safety: { speakerVerified: true, actorKind: 'owner', activeCrisis: true },
      }
    );
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Nothing was sent/i);
  });

  it('sends the crisis reply email with the gate on, where any other email is refused', async () => {
    vi.stubEnv('UNIFIED_ACTION_GATE', 'on');
    const send = vi.fn(async () => ({ ok: true, provider: 'gmail' as const }));
    setEmailSenderForTests({ provider: 'gmail', isConfigured: () => true, send });
    try {
      const email = {
        to: 'a@example.com',
        subject: 'Hi',
        text: 'x',
        kind: 'transactional',
      } as const;
      const safety = { speakerVerified: true, actorKind: 'owner', activeCrisis: true } as const;
      expect((await sendGatedAppEmail(email, { userId: 'u1', safety })).ok).toBe(false);
      expect(send).not.toHaveBeenCalled();
      expect((await sendCrisisReplyEmail({ to: email.to, held: false })).ok).toBe(true);
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      setEmailSenderForTests(null);
      vi.unstubAllEnvs();
    }
  });
});
