import { afterEach, describe, expect, it, vi } from 'vitest';

const { mockOwnerRefusal, mockCrisisRiskThisCall } = vi.hoisted(() => ({
  mockOwnerRefusal: vi.fn(async (_uid: string, phone: string) =>
    phone.includes('999') ? 'number opted out' : null
  ),
  mockCrisisRiskThisCall: vi.fn(() => false),
}));

vi.mock('../../../utils/consent-port.js', () => ({
  ownerRefusal: mockOwnerRefusal,
}));

vi.mock('../../safety/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../safety/index.js')>();
  return {
    ...actual,
    crisisRiskThisCall: mockCrisisRiskThisCall,
  };
});

vi.mock('../../outreach/deferred-calls.js', () => ({
  requesterNameNow: vi.fn(async () => 'Alex'),
}));

import { holdForCrisis, resetCrisisMemoryHold } from '../../../utils/crisis-memory-hold.js';
import { NO_ACCOUNT_REFUSAL, OUTBOUND_TOOLS } from '../../../tools/registry/outbound-gate.js';
import { getToolDefinitions } from '../../../tools/domains/concierge/index.js';
import { bindConciergeCallBridge } from '../../outreach/concierge-bridge.js';
import {
  isConciergeLiveCallsEnabled,
  placeConciergeBusinessCall,
  registerConciergeCallInitiator,
} from '../outreach/live-call-bridge.js';

describe('concierge live call bridge & safety guards', () => {
  afterEach(() => {
    registerConciergeCallInitiator(null);
    resetCrisisMemoryHold();
    mockCrisisRiskThisCall.mockReset();
    mockCrisisRiskThisCall.mockReturnValue(false);
    mockOwnerRefusal.mockReset();
    mockOwnerRefusal.mockImplementation(async (_uid: string, phone: string) =>
      phone.includes('999') ? 'number opted out' : null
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

  it('asks for a valid phone number and enforces consent opt-outs when enabled', async () => {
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

    const invalid = await placeConciergeBusinessCall(
      {
        userId: 'user-real-1',
        businessName: 'Nobu',
        phoneNumber: 'not-a-phone',
        domain: 'restaurant',
        purpose: 'Book table for 4',
      },
      { CONCIERGE_LIVE_CALLS: 'on' }
    );
    expect(invalid).toMatchObject({ ok: false, reason: 'invalid_phone' });

    const refused = await placeConciergeBusinessCall(
      {
        userId: 'user-real-1',
        businessName: 'Opted Out Place',
        phoneNumber: '+15559990000',
        domain: 'local_service',
        purpose: 'Get quote',
      },
      { CONCIERGE_LIVE_CALLS: 'on' }
    );
    expect(refused).toMatchObject({ ok: false, reason: 'consent_refused' });
  });

  it('guard row 1 (confirmation): wraps all 4 concierge tools in OUTBOUND_TOOLS and blocks unconfirmed calls', async () => {
    for (const id of [
      'requestHotelQuotes',
      'makeRestaurantReservation',
      'scheduleHealthcareAppointment',
      'getServiceQuotes',
    ]) {
      expect(OUTBOUND_TOOLS[id]).toBeDefined();
    }

    const prevLive = process.env.CONCIERGE_LIVE_CALLS;
    const prevConfirm = process.env.OUTREACH_CONFIRM;
    process.env.CONCIERGE_LIVE_CALLS = 'on';
    process.env.OUTREACH_CONFIRM = 'on';
    const initiator = vi.fn(async () => ({ callId: 'call_should_not_run', status: 'ringing' }));
    registerConciergeCallInitiator(initiator);

    try {
      const defs = await getToolDefinitions();
      const toolDef = defs.find((d) => d.id === 'makeRestaurantReservation')!;
      const tool = toolDef.create({
        userId: 'user-real-1',
        sessionId: 'sess-confirm-1',
        agentId: 'ferni',
        agentDisplayName: 'Ferni',
      } as never) as { execute: (args: Record<string, unknown>) => Promise<string> };

      const reply = await tool.execute({
        restaurantName: 'Nobu',
        location: 'NYC',
        date: '2026-12-20',
        partySize: 2,
        phoneNumber: '+12125550100',
      });
      expect(initiator).not.toHaveBeenCalled();
      expect(reply).not.toContain("I'm calling Nobu");
    } finally {
      if (prevLive === undefined) delete process.env.CONCIERGE_LIVE_CALLS;
      else process.env.CONCIERGE_LIVE_CALLS = prevLive;
      if (prevConfirm === undefined) delete process.env.OUTREACH_CONFIRM;
      else process.env.OUTREACH_CONFIRM = prevConfirm;
    }
  });

  it('guard row 2 (crisis hold): blocks calls on crisis-held sessions in both bridge and orchestrator adapter', async () => {
    const initiateCall = vi.fn(async () => 'call_blocked');
    bindConciergeCallBridge(initiateCall);

    // 2a: session marked in crisis-memory-hold
    holdForCrisis('sess-crisis-1');
    const heldDirect = await placeConciergeBusinessCall(
      {
        userId: 'user-real-1',
        sessionId: 'sess-crisis-1',
        businessName: 'Nobu',
        phoneNumber: '+12125550100',
        domain: 'restaurant',
        purpose: 'Book table',
      },
      { CONCIERGE_LIVE_CALLS: 'on' }
    );
    expect(heldDirect).toMatchObject({ ok: false, reason: 'crisis_hold' });
    expect(initiateCall).not.toHaveBeenCalled();

    // 2b: session flagged by crisisRiskThisCall inside concierge-bridge
    mockCrisisRiskThisCall.mockReturnValue(true);
    const heldBridge = await placeConciergeBusinessCall(
      {
        userId: 'user-real-1',
        sessionId: 'sess-crisis-2',
        businessName: 'Nobu',
        phoneNumber: '+12125550100',
        domain: 'restaurant',
        purpose: 'Book table',
      },
      { CONCIERGE_LIVE_CALLS: 'on' }
    );
    expect(heldBridge).toMatchObject({ ok: false, reason: 'crisis_hold' });
    expect(initiateCall).not.toHaveBeenCalled();
  });

  it('guard row 3 (caller without account): refuses anonymous or missing callers on tool and bridge', async () => {
    const prevLive = process.env.CONCIERGE_LIVE_CALLS;
    process.env.CONCIERGE_LIVE_CALLS = 'on';
    const initiator = vi.fn(async () => ({ callId: 'call_no_acct', status: 'ringing' }));
    registerConciergeCallInitiator(initiator);

    try {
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
    } finally {
      if (prevLive === undefined) delete process.env.CONCIERGE_LIVE_CALLS;
      else process.env.CONCIERGE_LIVE_CALLS = prevLive;
    }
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

  it('forwards real originalSessionId through bindConciergeCallBridge and sanitizes errors', async () => {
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
