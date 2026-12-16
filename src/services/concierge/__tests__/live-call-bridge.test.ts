import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../utils/consent-port.js', () => ({
  ownerRefusal: vi.fn(async (_uid: string, phone: string) =>
    phone.includes('999') ? 'number opted out' : null
  ),
}));

import {
  isConciergeLiveCallsEnabled,
  placeConciergeBusinessCall,
  registerConciergeCallInitiator,
} from '../outreach/live-call-bridge.js';

describe('concierge live call bridge', () => {
  afterEach(() => {
    registerConciergeCallInitiator(null);
  });

  it('refuses cleanly when CONCIERGE_LIVE_CALLS is off', async () => {
    expect(isConciergeLiveCallsEnabled({ CONCIERGE_LIVE_CALLS: 'off' })).toBe(false);
    const res = await placeConciergeBusinessCall(
      {
        userId: 'u1',
        businessName: 'Nobu',
        phoneNumber: '+12125550100',
        domain: 'restaurant',
        purpose: 'Book table for 4',
      },
      { CONCIERGE_LIVE_CALLS: 'off' }
    );
    expect(res).toMatchObject({ ok: false, reason: 'flag_off' });
  });

  it('asks for a phone number and enforces consent opt-outs when enabled', async () => {
    const missing = await placeConciergeBusinessCall(
      {
        userId: 'u1',
        businessName: 'Nobu',
        phoneNumber: '',
        domain: 'restaurant',
        purpose: 'Book table for 4',
      },
      { CONCIERGE_LIVE_CALLS: 'on' }
    );
    expect(missing).toMatchObject({ ok: false, reason: 'missing_phone' });

    const refused = await placeConciergeBusinessCall(
      {
        userId: 'u1',
        businessName: 'Opted Out Place',
        phoneNumber: '+15559990000',
        domain: 'local_service',
        purpose: 'Get quote',
      },
      { CONCIERGE_LIVE_CALLS: 'on' }
    );
    expect(refused).toMatchObject({ ok: false, reason: 'consent_refused' });
  });

  it('dispatches to the registered OnBehalfCallOrchestrator initiator when flag is on', async () => {
    const initiator = vi.fn(async () => ({ callId: 'call_live_42', status: 'ringing' }));
    registerConciergeCallInitiator(initiator);

    const res = await placeConciergeBusinessCall(
      {
        userId: 'u1',
        businessName: 'Nobu',
        phoneNumber: '+12125550100',
        domain: 'restaurant',
        purpose: 'Book table for 4 at 7pm',
      },
      { CONCIERGE_LIVE_CALLS: 'on' }
    );
    expect(res.ok).toBe(true);
    expect(res.callId).toBe('call_live_42');
    expect(initiator).toHaveBeenCalledWith(
      expect.objectContaining({ businessName: 'Nobu', phoneNumber: '+12125550100' })
    );
  });
});
