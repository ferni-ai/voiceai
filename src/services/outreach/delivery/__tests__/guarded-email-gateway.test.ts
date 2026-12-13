import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockSendEmail = vi.fn();

vi.mock('../email-delivery.js', () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
  isEmailDeliveryAvailable: vi.fn(() => true),
  generatePersonaEmailHTML: vi.fn(() => '<p>test</p>'),
}));

import { UnifiedActionGate } from '../../../actions/action-gate.js';
import { sendGuardedEmail } from '../guarded-email-gateway.js';

const sampleMessage = {
  to: 'alex.demo@example.com',
  subject: 'Quick check-in',
  body: 'Just checking in.',
  personaId: 'ferni',
  userId: 'user-demo-12345',
  outreachId: 'outreach-demo-1',
};

describe('guarded-email-gateway', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendEmail.mockResolvedValue({ success: true, messageId: 'msg-1', status: 'sent' });
  });

  it('passes directly through to email-delivery when UNIFIED_ACTION_GATE is off', async () => {
    const result = await sendGuardedEmail(sampleMessage, { env: {} });
    expect(result.success).toBe(true);
    expect(result.messageId).toBe('msg-1');
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail).toHaveBeenCalledWith(sampleMessage);
  });

  it('blocks email delivery when UNIFIED_ACTION_GATE is on and caller is in crisis', async () => {
    const result = await sendGuardedEmail(sampleMessage, {
      env: { UNIFIED_ACTION_GATE: 'on' },
      gate: new UnifiedActionGate(),
      safety: { speakerVerified: true, actorKind: 'owner', activeCrisis: true },
    });
    expect(result.success).toBe(false);
    expect(result.error).toBeTruthy();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('executes email delivery when UNIFIED_ACTION_GATE is on and safety checks pass', async () => {
    const result = await sendGuardedEmail(sampleMessage, {
      env: { UNIFIED_ACTION_GATE: 'on' },
      gate: new UnifiedActionGate(),
      safety: { speakerVerified: true, actorKind: 'owner' },
      confirmed: true,
    });
    expect(result.success).toBe(true);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
  });
});
