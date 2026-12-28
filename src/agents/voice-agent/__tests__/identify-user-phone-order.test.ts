import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Room } from '@livekit/rtc-node';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const order = vi.hoisted(() => [] as string[]);

const mocks = vi.hoisted(() => ({
  identifyFromMetadata: vi.fn(),
  recognizePhoneSession: vi.fn(),
  prefetchUserCommitments: vi.fn(async (uid: string) => {
    order.push(`prefetch:${uid}`);
  }),
  onSessionStart: vi.fn(async (_sid: string, metadata: Record<string, unknown>) => {
    order.push(`identitySession:${String(metadata.userId ?? 'none')}`);
    return {
      identityContext: {
        userId: String(metadata.userId ?? 'anon'),
        trustLevel: 'standard',
        hasPhone: true,
        voiceConfidence: 0.9,
        relationshipStage: 'established',
      },
    };
  }),
  speakerStart: vi.fn((uid?: string) => {
    order.push(`speakerChange:${uid ?? 'none'}`);
  }),
  linkPhoneToProfile: vi.fn(async () => true),
  attachVerifiedPhone: vi.fn(async () => ({ ok: true })),
  verifyCode: vi.fn(async () => ({ valid: true, phone: '+15551234567' })),
  getVerificationStatus: vi.fn(async () => ({ phone: '+15551234567' })),
  reserveConfirmTry: vi.fn(async () => 'ok'),
}));

vi.mock('../../../services/identity/user-identification.js', () => ({
  identifyFromMetadata: mocks.identifyFromMetadata,
  linkPhoneToProfile: mocks.linkPhoneToProfile,
}));
vi.mock('../../../services/superhuman/commitment-prefetch.js', () => ({
  prefetchUserCommitments: mocks.prefetchUserCommitments,
}));
vi.mock('../../../services/trust-and-identity/voice-agent-integration.js', () => ({
  onSessionStart: mocks.onSessionStart,
}));
vi.mock('../../../services/voice/voice-speaker-change.js', () => ({
  getSpeakerChangeDetector: () => ({
    on: vi.fn(),
    start: mocks.speakerStart,
    getChangeConfidenceThreshold: () => 0.8,
  }),
}));
vi.mock('../../voice-agent-entry/caller-recognition.js', () => ({
  callerRecognitionEnabled: () => true,
  accountNamedByDispatch: () => false,
  recognizePhoneSession: async (...args: unknown[]) => {
    order.push('recognizePhoneSession');
    return mocks.recognizePhoneSession(...args);
  },
  rememberDispatchIdentity: vi.fn(),
  startReturningCaller: vi.fn(async () => undefined),
  watchCallerPhone: vi.fn(),
}));
vi.mock('../../../services/platform/cohort-flags.js', () => ({
  applyCallerFlags: vi.fn(async () => undefined),
}));
vi.mock('../../../services/identity/firebase-auth.js', () => ({
  attachVerifiedPhone: mocks.attachVerifiedPhone,
}));
vi.mock('../../../services/trust-and-identity/verification-store.js', () => ({
  createVerificationCode: vi.fn(),
  getVerificationStatus: mocks.getVerificationStatus,
  verifyCode: mocks.verifyCode,
}));
vi.mock('../../../services/outreach/verification-text.js', () => ({
  reserveConfirmTry: mocks.reserveConfirmTry,
  textVerificationCode: vi.fn(),
}));

import { identifyUser } from '../user-identification-handler.js';
import { handleVerifyPhone } from '../../../api/verify-phone-routes.js';

describe('Phone-to-Web identity ordering & verification backfill', () => {
  beforeEach(() => {
    order.length = 0;
    vi.clearAllMocks();
  });

  it('runs recognizePhoneSession BEFORE prefetchUserCommitments, startIdentitySession, and setupSpeakerChangeDetection', async () => {
    mocks.identifyFromMetadata.mockResolvedValue({
      userId: 'anon:placeholder',
      source: { type: 'anonymous' },
      profile: null,
    });
    mocks.recognizePhoneSession.mockResolvedValue({
      userId: 'web-uid-99',
      userName: 'Taylor',
    });

    const result = await identifyUser({
      jobMetadata: JSON.stringify({ callType: 'inbound_phone' }),
      room: { on: vi.fn(), once: vi.fn(), off: vi.fn() } as unknown as Room,
      sessionId: 'sess-phone-1',
    });

    expect(result.userId).toBe('web-uid-99');
    expect(result.userName).toBe('Taylor');
    expect(result.identificationSource).toBe('phone');
    expect(order).toEqual([
      'recognizePhoneSession',
      'prefetch:web-uid-99',
      'identitySession:web-uid-99',
      'speakerChange:web-uid-99',
    ]);
  });

  it('verify-phone confirm invokes best-effort non-blocking linkPhoneToProfile after attachVerifiedPhone succeeds', async () => {
    const req = Readable.from([
      Buffer.from(JSON.stringify({ phone: '+15551234567', code: '123456' })),
    ]) as unknown as IncomingMessage;
    req.method = 'POST';
    req.url = '/api/outreach/verify-phone/confirm';
    req.headers = {};

    const res = {
      statusCode: 200,
      body: '',
      writeHead(status: number) {
        this.statusCode = status;
        return this;
      },
      end(chunk?: string) {
        if (chunk) this.body += chunk;
        return this;
      },
    };

    await handleVerifyPhone(req, res as unknown as ServerResponse, '/verify-phone/confirm', {
      userId: 'web-uid-99',
      firebaseUid: 'web-uid-99',
      isAdmin: false,
      isDevMode: false,
      authMethod: 'firebase',
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ success: true, phoneLinked: true });
    expect(mocks.attachVerifiedPhone).toHaveBeenCalledWith('web-uid-99', '+15551234567');
    expect(mocks.linkPhoneToProfile).toHaveBeenCalledWith('web-uid-99', '+15551234567');
  });
});
