import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../services/outreach/call-booking.js', () => ({
  withCallBooking: vi.fn(async (_call: unknown, _turns: unknown, outcome: object) => ({
    ...outcome,
    booking: { when: '2026-10-22T15:00:00.000Z', confirmation: 'BX-7731' },
  })),
}));

import { completeOnBehalfCall, type CallLifecyclePorts } from '../on-behalf-call-lifecycle.js';
import { withCallBooking } from '../../../services/outreach/call-booking.js';
import { buildOnBehalfDispatch } from '../../../services/outreach/on-behalf-dispatch.js';

describe('completeOnBehalfCall booking', () => {
  it('reports the call with what the call booked, read from its transcript', async () => {
    const turns = [
      { role: 'agent' as const, content: 'Hi, booking a cleaning for Sam.' },
      { role: 'recipient' as const, content: 'Thursday at 11, code BX-7731.' },
    ];
    const call = buildOnBehalfDispatch({
      callId: 'c-book',
      requester: {
        userId: 'user-1',
        name: 'Sam',
        timezone: 'America/New_York',
        originalSessionId: 's-orig',
      },
      contact: { name: 'Bright Smiles', phone: '+15550100101' },
      purpose: 'book a cleaning',
      objective: 'new_appointment',
      callType: 'business',
    });
    const report = vi.fn<CallLifecyclePorts['report']>(async () => undefined);
    const ports: CallLifecyclePorts = {
      readDisposition: () => undefined,
      readTranscript: () => turns,
      analyze: async () => null,
      report,
    };

    await completeOnBehalfCall('s-book', call, 60, true, ports);

    expect(withCallBooking).toHaveBeenCalledWith(call, turns, expect.any(Object));
    expect(report.mock.calls[0]?.[1].booking).toEqual({
      when: '2026-10-22T15:00:00.000Z',
      confirmation: 'BX-7731',
    });
  });
});
