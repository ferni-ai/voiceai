import { afterEach, describe, expect, it, vi } from 'vitest';

const { mockOwnerRefusal } = vi.hoisted(() => ({
  mockOwnerRefusal: vi.fn(async (_uid: string, phone: string) =>
    phone.includes('999') ? 'opted-out' : null
  ),
}));

vi.mock('../../../utils/consent-port.js', () => ({
  ownerRefusal: mockOwnerRefusal,
}));

vi.mock('../../outreach/deferred-calls.js', () => ({
  requesterNameNow: vi.fn(async () => 'Alex'),
}));

import {
  beginCrisisRead,
  holdForCrisis,
  resetCrisisMemoryHold,
} from '../../../utils/crisis-memory-hold.js';
import { outreachConfirmListeners } from '../../../tools/domains/communication/outreach/outreach-confirm.js';
import { noteLiveSession } from '../../../tools/registry/live-session.js';
import {
  NO_ACCOUNT_REFUSAL,
  OUTBOUND_TOOLS,
  THIRD_PARTY_TOOLS,
} from '../../../tools/registry/outbound-gate.js';
import { getToolDefinitions } from '../../../tools/domains/concierge/index.js';
import { bindConciergeCallBridge } from '../../outreach/concierge-bridge.js';
import {
  isConciergeLiveCallsEnabled,
  placeConciergeBusinessCall,
  registerConciergeCallInitiator,
  type ConciergeCallRequest,
} from '../outreach/live-call-bridge.js';

describe('concierge live call bridge & safety guards', () => {
  afterEach(() => {
    registerConciergeCallInitiator(null);
    resetCrisisMemoryHold();
    vi.unstubAllEnvs();
    mockOwnerRefusal.mockReset();
    mockOwnerRefusal.mockImplementation(async (_uid: string, phone: string) =>
      phone.includes('999') ? 'opted-out' : null
    );
  });

  it('refuses cleanly when CONCIERGE_LIVE_CALLS is off', async () => {
    expect(isConciergeLiveCallsEnabled({ CONCIERGE_LIVE_CALLS: 'off' })).toBe(false);
    const res = await placeConciergeBusinessCall(
      {
        userId: 'user-real-1',
        businessName: 'Nobu',
        phoneNumber: '+12125550100',
        domain: 'restaurant',
        purpose: 'Book table for 4',
      },
      { CONCIERGE_LIVE_CALLS: 'off' }
    );
    expect(res).toMatchObject({ ok: false, reason: 'flag_off' });
  });

  it('rejects missing, invalid, premium 900/976, N11, and non-US/CA numbers and speaks human consent copy', async () => {
    const missing = await placeConciergeBusinessCall(
      {
        userId: 'user-real-1',
        businessName: 'Nobu',
        phoneNumber: '',
        domain: 'restaurant',
        purpose: 'Book table for 4',
      },
      { CONCIERGE_LIVE_CALLS: 'on' }
    );
    expect(missing).toMatchObject({ ok: false, reason: 'missing_phone' });

    for (const badPhone of [
      'not-a-phone',
      '+19005550100',
      '+12129760100',
      '+12129110100',
      '+447700900123',
    ]) {
      // eslint-disable-next-line no-await-in-loop
      const invalid = await placeConciergeBusinessCall(
        {
          userId: 'user-real-1',
          businessName: 'Nobu',
          phoneNumber: badPhone,
          domain: 'restaurant',
          purpose: 'Book table for 4',
        },
        { CONCIERGE_LIVE_CALLS: 'on' }
      );
      expect(invalid, `expected ${badPhone} to be rejected`).toMatchObject({
        ok: false,
        reason: 'invalid_phone',
      });
    }

    const refused = await placeConciergeBusinessCall(
      {
        userId: 'user-real-1',
        businessName: 'Opted Out Place',
        phoneNumber: '+12129990000',
        domain: 'local_service',
        purpose: 'Get quote',
      },
      { CONCIERGE_LIVE_CALLS: 'on' }
    );
    expect(refused).toMatchObject({ ok: false, reason: 'consent_refused' });
    expect(refused.message).not.toContain('opted-out');
    expect(refused.message).toContain('asked not to get calls');
  });

  it('guard row 1 (confirmation & live session): reads back purpose, honours no, dials once on yes, and forwards liveSessionIdOf(opts)', async () => {
    for (const id of [
      'requestHotelQuotes',
      'makeRestaurantReservation',
      'scheduleHealthcareAppointment',
      'getServiceQuotes',
    ]) {
      expect(OUTBOUND_TOOLS[id]).toBeDefined();
      expect(THIRD_PARTY_TOOLS.has(id)).toBe(true);
    }

    vi.stubEnv('CONCIERGE_LIVE_CALLS', 'on');
    vi.stubEnv('OUTBOUND_CONFIRM', 'on');

    const initiator = vi.fn(async (_req: ConciergeCallRequest) => ({
      callId: 'call_confirmed_1',
      status: 'initiating',
    }));
    registerConciergeCallInitiator(initiator);

    const defs = await getToolDefinitions();
    const toolDef = defs.find((d) => d.id === 'makeRestaurantReservation')!;
    // Production shape: ctx.sessionId is omitted; live session id comes from opts.ctx.userData.sessionId
    const tool = toolDef.create({
      userId: 'user-real-1',
      agentId: 'ferni',
      agentDisplayName: 'Ferni',
    } as never) as {
      execute: (args: Record<string, unknown>, opts?: unknown) => Promise<string>;
    };

    const session = { agentState: 'listening' };
    const listeners = outreachConfirmListeners(session, () => true);
    const liveOpts = (toolCallId: string) => ({
      ctx: { session, userData: { userId: 'user-real-1', sessionId: 'sess-live-prod-99' } },
      toolCallId,
    });
    const frozenArgs = {
      restaurantName: 'Nobu',
      location: 'NYC',
      date: '2026-12-20',
      time: '7pm',
      partySize: 2,
      phoneNumber: '+12125550100',
    };

    // 1a. No live session -> refuses cleanly, nothing dialed
    const noSessionReply = await tool.execute(frozenArgs);
    expect(noSessionReply).toContain('Nothing was sent');
    expect(initiator).not.toHaveBeenCalled();

    // 1b. Live session first call -> stored read-back includes business, phone, and what will be asked
    const readBack = await tool.execute(frozenArgs, liveOpts('tc_c1'));
    expect(readBack).toContain('NOT SENT YET');
    expect(readBack).toContain('Nobu');
    expect(readBack).toContain('+12125550100');
    expect(readBack).toContain('book a table for 2 on 2026-12-20');
    expect(initiator).not.toHaveBeenCalled();

    // 1c. Caller says "no" -> refuses, nothing dialed
    listeners.onToolsExecuted({ functionCalls: [{ callId: 'tc_c1' }] });
    listeners.onTranscript({ isFinal: true, transcript: 'No, never mind.' });
    const afterNo = await tool.execute(frozenArgs, liveOpts('tc_c2'));
    expect(afterNo).toContain('Nothing was sent');
    expect(initiator).not.toHaveBeenCalled();

    // 1d. Fresh call session: read-back -> caller says "yes, go ahead" -> dials ONCE with frozen args & liveSessionIdOf(opts)
    const session2 = { agentState: 'listening' };
    const releaseLiveSession = noteLiveSession(session2, 'sess-live-prod-99');
    try {
      const listeners2 = outreachConfirmListeners(session2, () => true);
      const liveOpts2 = (toolCallId: string) => ({
        ctx: {
          session: session2,
          userData: { userId: 'user-real-1' },
        },
        toolCallId,
      });
      const readBack2 = await tool.execute(frozenArgs, liveOpts2('tc_c3'));
      expect(readBack2).toContain('NOT SENT YET');
      listeners2.onToolsExecuted({ functionCalls: [{ callId: 'tc_c3' }] });
      listeners2.onTranscript({ isFinal: true, transcript: 'Yes, go ahead.' });

      const afterYes = await tool.execute(
        { ...frozenArgs, restaurantName: 'Tampered Name' },
        liveOpts2('tc_c4')
      );
      expect(afterYes).toContain("I'm calling Nobu now");
      expect(initiator).toHaveBeenCalledTimes(1);
      expect(initiator).toHaveBeenCalledWith(
        expect.objectContaining({
          businessName: 'Nobu',
          phoneNumber: '+12125550100',
          sessionId: 'sess-live-prod-99',
        })
      );
    } finally {
      releaseLiveSession();
    }
  });

  it('guard row 2 (crisis & pending holds): proves both live-call-bridge and concierge-bridge layers independently', async () => {
    // Layer A: live-call-bridge alone with raw initiator (does not depend on concierge-bridge)
    const rawInitiator = vi.fn(async () => ({ callId: 'call_raw', status: 'initiating' }));
    registerConciergeCallInitiator(rawInitiator);

    holdForCrisis('sess-layer-a');
    const layerAHeld = await placeConciergeBusinessCall(
      {
        userId: 'user-real-1',
        sessionId: 'sess-layer-a',
        businessName: 'Nobu',
        phoneNumber: '+12125550100',
        domain: 'restaurant',
        purpose: 'Book table',
      },
      { CONCIERGE_LIVE_CALLS: 'on' }
    );
    expect(layerAHeld).toMatchObject({ ok: false, reason: 'crisis_hold' });
    // Neutral wording (does not assume crisis copy for non-crisis care holds or pending timeouts)
    expect(layerAHeld.message).not.toContain('keeping you safe');
    expect(rawInitiator).not.toHaveBeenCalled();

    // Pending read that times out fails closed with neutral wording
    const stuckRead = beginCrisisRead('sess-pending-timeout', 'i feel overwhelmed');
    try {
      const timedOut = await placeConciergeBusinessCall(
        {
          userId: 'user-real-1',
          sessionId: 'sess-pending-timeout',
          businessName: 'Nobu',
          phoneNumber: '+12125550100',
          domain: 'restaurant',
          purpose: 'Book table',
        },
        { CONCIERGE_LIVE_CALLS: 'on' },
        25
      );
      expect(timedOut).toMatchObject({ ok: false, reason: 'crisis_hold' });
      expect(timedOut.message).not.toContain('keeping you safe');
      expect(rawInitiator).not.toHaveBeenCalled();
    } finally {
      stuckRead.end();
    }

    // Pending read that settles without holding lets an everyday caller proceed
    const quickRead = beginCrisisRead('sess-pending-ok', 'book dinner please');
    setTimeout(() => quickRead.end(), 15);
    const settledOk = await placeConciergeBusinessCall(
      {
        userId: 'user-real-1',
        sessionId: 'sess-pending-ok',
        businessName: 'Nobu',
        phoneNumber: '+12125550100',
        domain: 'restaurant',
        purpose: 'Book table',
      },
      { CONCIERGE_LIVE_CALLS: 'on' },
      250
    );
    expect(settledOk.ok).toBe(true);
    expect(rawInitiator).toHaveBeenCalledTimes(1);

    // Layer B: bindConciergeCallBridge independently blocks crisis-held sessions even if called directly
    let capturedAdapter:
      ((req: ConciergeCallRequest) => Promise<{ callId: string; status: string }>) | null = null;
    const bridgeMod = await import('../outreach/live-call-bridge.js');
    const regSpy = vi
      .spyOn(bridgeMod, 'registerConciergeCallInitiator')
      .mockImplementationOnce((fn) => {
        capturedAdapter = fn;
      });
    const initiateCall = vi.fn(async () => 'call_should_not_dial');
    bindConciergeCallBridge(initiateCall);
    regSpy.mockRestore();

    expect(capturedAdapter).toBeTruthy();
    holdForCrisis('sess-layer-b');
    await expect(
      capturedAdapter!({
        userId: 'user-real-1',
        sessionId: 'sess-layer-b',
        businessName: 'Nobu',
        phoneNumber: '+12125550100',
        domain: 'restaurant',
        purpose: 'Book table',
      })
    ).rejects.toThrow(/blocked/i);
    expect(initiateCall).not.toHaveBeenCalled();
  });

  it('guard row 3 (caller without account): refuses anonymous or missing callers on tool and bridge', async () => {
    vi.stubEnv('CONCIERGE_LIVE_CALLS', 'on');
    const initiator = vi.fn(async () => ({ callId: 'call_no_acct', status: 'ringing' }));
    registerConciergeCallInitiator(initiator);

    const defs = await getToolDefinitions();
    const toolDef = defs.find((d) => d.id === 'requestHotelQuotes')!;
    const tool = toolDef.create({
      userId: 'anon:guest-99',
      sessionId: 'sess-anon-1',
      agentId: 'ferni',
      agentDisplayName: 'Ferni',
    } as never) as { execute: (args: Record<string, unknown>) => Promise<string> };

    const reply = await tool.execute({
      destination: 'Miami',
      checkIn: '2026-12-20',
      checkOut: '2026-12-22',
      phoneNumber: '+13055550100',
    });
    expect(reply).toBe(NO_ACCOUNT_REFUSAL);
    expect(initiator).not.toHaveBeenCalled();

    const direct = await placeConciergeBusinessCall(
      {
        userId: 'anon:guest-99',
        businessName: 'Hotel',
        phoneNumber: '+13055550100',
        domain: 'hotel',
        purpose: 'Check rates',
      },
      { CONCIERGE_LIVE_CALLS: 'on' }
    );
    expect(direct).toMatchObject({ ok: false, reason: 'no_account' });
    expect(initiator).not.toHaveBeenCalled();
  });

  it('guard row 4 (consent error): fails closed when consent store throws', async () => {
    const initiator = vi.fn(async () => ({ callId: 'call_never', status: 'ringing' }));
    registerConciergeCallInitiator(initiator);
    mockOwnerRefusal.mockRejectedValueOnce(new Error('Firestore unavailable'));

    const res = await placeConciergeBusinessCall(
      {
        userId: 'user-real-1',
        sessionId: 'sess-ok-1',
        businessName: 'Nobu',
        phoneNumber: '+12125550100',
        domain: 'restaurant',
        purpose: 'Book table',
      },
      { CONCIERGE_LIVE_CALLS: 'on' }
    );
    expect(res).toMatchObject({ ok: false, reason: 'consent_error' });
    expect(initiator).not.toHaveBeenCalled();
  });

  it('forwards real originalSessionId, reports quiet-hour deferrals honestly, and sanitizes errors', async () => {
    const initiateCall = vi.fn(async () => 'call_live_42');
    bindConciergeCallBridge(initiateCall);

    const okRes = await placeConciergeBusinessCall(
      {
        userId: 'user-real-1',
        sessionId: 'sess-live-real-7',
        businessName: 'Nobu',
        phoneNumber: '+12125550100',
        domain: 'restaurant',
        purpose: 'Book table for 4 at 7pm',
      },
      { CONCIERGE_LIVE_CALLS: 'on' }
    );
    expect(okRes.ok).toBe(true);
    expect(okRes.callId).toBe('call_live_42');
    expect(okRes.message).not.toContain('call_live_42');
    expect(initiateCall).toHaveBeenCalledWith(
      expect.objectContaining({
        originalSessionId: 'sess-live-real-7',
        userName: 'Alex',
      })
    );

    // Quiet-hours deferral must NOT say "I'm calling Nobu now"
    initiateCall.mockResolvedValueOnce('deferred_1765890000_abc12');
    const deferredRes = await placeConciergeBusinessCall(
      {
        userId: 'user-real-1',
        sessionId: 'sess-live-real-7',
        businessName: 'Nobu',
        phoneNumber: '+12125550100',
        domain: 'restaurant',
        purpose: 'Book table',
      },
      { CONCIERGE_LIVE_CALLS: 'on' }
    );
    expect(deferredRes).toMatchObject({ ok: true, status: 'deferred' });
    expect(deferredRes.message).not.toContain('calling Nobu now');
    expect(deferredRes.message).toContain('queued');

    initiateCall.mockRejectedValueOnce(new Error('SIP_INTERNAL_TRUNK_SECRET timeout'));
    const failRes = await placeConciergeBusinessCall(
      {
        userId: 'user-real-1',
        sessionId: 'sess-live-real-7',
        businessName: 'Nobu',
        phoneNumber: '+12125550100',
        domain: 'restaurant',
        purpose: 'Book table',
      },
      { CONCIERGE_LIVE_CALLS: 'on' }
    );
    expect(failRes).toMatchObject({ ok: false, reason: 'failed' });
    expect(failRes.message).not.toContain('SIP_INTERNAL_TRUNK_SECRET');
  });
});
