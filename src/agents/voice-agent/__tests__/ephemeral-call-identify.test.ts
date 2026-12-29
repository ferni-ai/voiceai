/**
 * identifyUser with EPHEMERAL_CALL: a call that asks to keep nothing runs as a throwaway
 * subject, never the account its metadata names, and its erase is registered on the job.
 * Off, or when the call doesn't ask, identification is untouched.
 */
import type { Room } from '@livekit/rtc-node';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { identifyFromMetadata } = vi.hoisted(() => ({
  identifyFromMetadata: vi.fn(async () => ({
    userId: 'Abc123AccountUid0000000000000',
    source: { type: 'firebase' },
    profile: { name: 'Robin' },
  })),
}));

vi.mock('../../../services/identity/user-identification.js', () => ({ identifyFromMetadata }));
vi.mock('../../../services/superhuman/commitment-prefetch.js', () => ({
  prefetchUserCommitments: async () => {},
}));
vi.mock('../../../services/trust-and-identity/voice-agent-integration.js', () => ({
  onSessionStart: async () => ({ identityContext: {} }),
}));
vi.mock('../../../services/voice/voice-speaker-change.js', () => ({
  getSpeakerChangeDetector: () => ({ on: vi.fn(), start: vi.fn() }),
}));

const { identifyUser } = await import('../user-identification-handler.js');

const room = { remoteParticipants: new Map(), on: vi.fn(), off: vi.fn() } as unknown as Room;
const asks = JSON.stringify({ memory: 'none', userId: 'Abc123AccountUid0000000000000' });

function job() {
  const callbacks: Array<() => Promise<void>> = [];
  return {
    callbacks,
    host: { addShutdownCallback: (cb: () => Promise<void>) => callbacks.push(cb) },
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  identifyFromMetadata.mockClear();
});

describe('identifyUser for a call that keeps nothing', () => {
  it('runs as a throwaway subject and registers its erase, with the flag on', async () => {
    vi.stubEnv('EPHEMERAL_CALL', 'on');
    const { callbacks, host } = job();
    const result = await identifyUser({
      jobMetadata: asks,
      room,
      sessionId: 's-1',
      shutdown: host,
    });
    expect(result.userId).toMatch(/^ephemeral:/);
    expect(result.userName).toBeUndefined();
    expect(result.identificationSource).toBe('ephemeral');
    expect(identifyFromMetadata).not.toHaveBeenCalled();
    expect(callbacks).toHaveLength(1);
  });

  it('identifies the account as before with the flag off', async () => {
    const { callbacks, host } = job();
    const result = await identifyUser({
      jobMetadata: asks,
      room,
      sessionId: 's-2',
      shutdown: host,
    });
    expect(result.userId).toBe('Abc123AccountUid0000000000000');
    expect(callbacks).toHaveLength(0);
  });

  it('identifies the account as before when the call does not ask', async () => {
    vi.stubEnv('EPHEMERAL_CALL', 'on');
    const { callbacks, host } = job();
    const jobMetadata = JSON.stringify({ userId: 'Abc123AccountUid0000000000000' });
    const result = await identifyUser({ jobMetadata, room, sessionId: 's-3', shutdown: host });
    expect(result.userId).toBe('Abc123AccountUid0000000000000');
    expect(callbacks).toHaveLength(0);
  });
});
