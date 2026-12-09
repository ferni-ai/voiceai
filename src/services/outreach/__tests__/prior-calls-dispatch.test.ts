/**
 * ON_BEHALF_PRIOR_CALLS (#4469), wired: the real orchestrator reads Sam's own results
 * for the number it is about to ring and signs them into the agent dispatch with the
 * rest; off, the dispatch is main's and nothing is read. A fake LiveKit records the
 * dispatch exactly as sent; the records reader is the only stand-in for Firestore.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const lk = vi.hoisted(() => ({ dispatchMetadata: '' }));
const load = vi.hoisted(() =>
  vi.fn(async () => ({
    deferred: [] as Array<Record<string, unknown>>,
    results: [] as Array<Record<string, unknown>>,
  }))
);

vi.mock('livekit-server-sdk', () => ({
  RoomServiceClient: class {
    createRoom = vi.fn(async () => ({}));
    listParticipants = vi.fn(async () => [{ identity: 'agent-AJ_1', kind: 4 }]);
    deleteRoom = vi.fn(async () => undefined);
  },
  AgentDispatchClient: class {
    createDispatch = vi.fn(async (_room: string, _agent: string, opts: { metadata: string }) => {
      lk.dispatchMetadata = opts.metadata;
      return {};
    });
  },
  SipClient: class {
    createSipParticipant = vi.fn(async () => ({ participantId: 'PA_1' }));
  },
}));
vi.mock('../call-retry.js', () => ({ isCallOptedOut: vi.fn(async () => false) }));
vi.mock('../deferred-calls.js', () => ({ holdForCallHours: vi.fn(async () => null) }));
vi.mock('../call-result-capture.js', () => ({ captureCallResult: vi.fn(async () => undefined) }));
vi.mock('../call-status.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../call-status.js')>()),
  firestoreCallRecords: { load },
}));

vi.stubEnv('LIVEKIT_URL', 'wss://example.livekit.cloud');
vi.stubEnv('LIVEKIT_API_KEY', 'k');
vi.stubEnv('LIVEKIT_API_SECRET', 's');
vi.stubEnv('DISPATCH_SIGNING_SECRET', 'dispatch-secret');
vi.stubEnv('SIP_TRUNK_ID', 'ST_test');

const { getOnBehalfCallOrchestrator } = await import('../on-behalf-call-orchestrator.js');
const { AGENT_JOIN_WAIT_MS } = await import('../agent-join.js');
const { verifyOnBehalfDispatch } = await import('../on-behalf-dispatch.js');
// prior-calls.ts loads the reader lazily: loaded here, so the fake clock never races a real import.
await import('../call-recall.js');

const LINDA = '+12135550100';
const request = () =>
  ({
    userId: 'owner-1',
    userName: 'Sam',
    contactQuery: 'Linda',
    purpose: 'confirm the Saturday dinner',
    callType: 'business', // no message enrichment: the test stays off the model
    recordingConsent: false,
    resolvedContact: { name: 'Linda', phone: LINDA },
  }) as never;

/** Place the call and return the dispatch the agent got, parsed. */
async function dispatched(): Promise<Record<string, unknown>> {
  let settled = false;
  const placed = getOnBehalfCallOrchestrator()
    .initiateCall(request())
    .finally(() => {
      settled = true;
    });
  for (let waited = 0; !settled && waited <= AGENT_JOIN_WAIT_MS + 1_000; waited += 500) {
    await vi.advanceTimersByTimeAsync(500);
  }
  await placed;
  return JSON.parse(lk.dispatchMetadata) as Record<string, unknown>;
}

let yesterday = 0;
const voicemailYesterday = () => ({
  capturedAt: new Date(yesterday).toISOString(),
  request: { purpose: 'confirm the Saturday dinner', resolvedContact: { phone: LINDA } },
  outcome: { status: 'voicemail', voicemailLeft: true, message: 'CANARY-MESSAGE' },
});

beforeEach(() => {
  vi.useFakeTimers();
  yesterday = Date.now() - 86_400_000;
  lk.dispatchMetadata = '';
  load.mockResolvedValue({ deferred: [], results: [voicemailYesterday()] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks(); // the LiveKit and signing env stays stubbed for the module's singleton
});

describe('the orchestrator and ON_BEHALF_PRIOR_CALLS', () => {
  it('on: the dispatch carries the earlier voicemail, signed with the rest', async () => {
    vi.stubEnv('ON_BEHALF_PRIOR_CALLS', 'on');
    const sent = await dispatched();
    expect(load).toHaveBeenCalledWith('owner-1', expect.any(Date));
    expect(sent.lastCalls).toEqual([
      {
        at: yesterday,
        status: 'voicemail',
        voicemailLeft: true,
        ownerPurpose: 'confirm the Saturday dinner',
      },
    ]);
    expect(verifyOnBehalfDispatch(lk.dispatchMetadata, 'dispatch-secret')).toBe(true);
    expect(lk.dispatchMetadata).not.toContain('CANARY');
  });

  it("off: nothing is read and the dispatch has no lastCalls (main's)", async () => {
    vi.stubEnv('ON_BEHALF_PRIOR_CALLS', 'off');
    const sent = await dispatched();
    expect(load).not.toHaveBeenCalled();
    expect(sent).not.toHaveProperty('lastCalls');
    expect(verifyOnBehalfDispatch(lk.dispatchMetadata, 'dispatch-secret')).toBe(true);
  });
});
