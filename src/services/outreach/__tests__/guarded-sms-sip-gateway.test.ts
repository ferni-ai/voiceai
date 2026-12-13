import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockSendSMS = vi.fn();

vi.mock('../delivery/sms-delivery.js', () => ({
  sendSMS: (...args: unknown[]) => mockSendSMS(...args),
  handleSMSStatus: vi.fn(),
}));

vi.mock('../sip-bridge.js', () => ({
  handleCallStatus: vi.fn(),
  handleMachineDetection: vi.fn(),
}));

import { UnifiedActionGate } from '../../actions/action-gate.js';
import { sendGuardedSMS } from '../delivery/guarded-sms-gateway.js';
import { dialGuardedSipParticipant } from '../guarded-sip-gateway.js';

const sampleSms = {
  to: '+15550100199',
  body: 'Quick check-in.',
  personaId: 'ferni',
  userId: 'user-demo-12345',
  outreachId: 'outreach-demo-sms',
};

describe('guarded-sms-and-sip-gateways', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendSMS.mockResolvedValue({ success: true, messageSid: 'SM123', status: 'queued' });
  });

  it('delegates SMS directly when UNIFIED_ACTION_GATE is off', async () => {
    const res = await sendGuardedSMS(sampleSms, { env: {} });
    expect(res.success).toBe(true);
    expect(mockSendSMS).toHaveBeenCalledWith(sampleSms);
  });

  it('blocks SMS during active crisis when UNIFIED_ACTION_GATE is on', async () => {
    const res = await sendGuardedSMS(sampleSms, {
      env: { UNIFIED_ACTION_GATE: 'on' },
      gate: new UnifiedActionGate(),
      safety: { speakerVerified: true, actorKind: 'owner', activeCrisis: true },
    });
    expect(res.success).toBe(false);
    expect(mockSendSMS).not.toHaveBeenCalled();
  });

  it('delegates SIP dial when UNIFIED_ACTION_GATE is off and blocks unverified callers when on', async () => {
    const createSipParticipant = vi.fn().mockResolvedValue({ participantId: 'sip-1' });
    const client = { createSipParticipant };

    const res = await dialGuardedSipParticipant(
      client,
      'trunk-1',
      '+15550100199',
      'room-1',
      { participantIdentity: 'phone_1' },
      { userId: 'user-demo-12345', env: {} }
    );
    expect(res.participantId).toBe('sip-1');
    expect(createSipParticipant).toHaveBeenCalledTimes(1);

    await expect(
      dialGuardedSipParticipant(
        client,
        'trunk-1',
        '+15550100199',
        'room-2',
        { participantIdentity: 'phone_2' },
        {
          userId: 'user-demo-12345',
          env: { UNIFIED_ACTION_GATE: 'on' },
          gate: new UnifiedActionGate(),
          safety: { speakerVerified: false, actorKind: 'unverified' },
        }
      )
    ).rejects.toThrow(/Nothing was/i);
    expect(createSipParticipant).toHaveBeenCalledTimes(1);
  });
});
