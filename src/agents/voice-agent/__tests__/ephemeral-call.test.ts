import { describe, expect, it, vi } from 'vitest';
import {
  asksToKeepNothing,
  EPHEMERAL_PREFIX,
  ephemeralSubjectFor,
  eraseEphemeralSubject,
  ephemeralIdentity,
} from '../ephemeral-call.js';
import { namesNoAccount, isPersonAccountId } from '../../../utils/synthetic-user.js';

const { eraseUserRecord } = vi.hoisted(() => ({
  eraseUserRecord: vi.fn(async (_id: string) => undefined),
}));
vi.mock('../../../services/platform/erase-user-record.js', () => ({
  eraseUserRecord,
  findUserRecordRemnants: vi.fn(async () => []),
}));
vi.mock('../../../utils/firebase-admin-app.js', () => ({ getAdminFirestore: () => ({}) }));

const ASKS = JSON.stringify({ memory: 'none', userId: 'Abc123' });
const ON = { EPHEMERAL_CALL: 'on' };

function deps(left: string[] = []) {
  return {
    erase: vi.fn(async (_id: string) => undefined),
    remnants: vi.fn(async (_id: string) => left),
    sleep: vi.fn(async (_ms: number) => undefined),
  };
}

describe('asksToKeepNothing', () => {
  it('reads memory: "none" from the dispatch metadata', () => {
    expect(asksToKeepNothing(ASKS)).toBe(true);
  });

  it('asks for nothing on other values, missing or unreadable metadata', () => {
    expect(asksToKeepNothing(JSON.stringify({ memory: 'all' }))).toBe(false);
    expect(asksToKeepNothing(JSON.stringify({ userId: 'Abc123' }))).toBe(false);
    expect(asksToKeepNothing(undefined)).toBe(false);
    expect(asksToKeepNothing('{not json')).toBe(false);
    expect(asksToKeepNothing('"none"')).toBe(false);
  });
});

describe('ephemeralSubjectFor', () => {
  it('is null with the flag off, even when the call asks', () => {
    expect(ephemeralSubjectFor(ASKS, {})).toBeNull();
    expect(ephemeralSubjectFor(ASKS, { EPHEMERAL_CALL: 'off' })).toBeNull();
  });

  it('is null with the flag on when the call does not ask', () => {
    expect(ephemeralSubjectFor(JSON.stringify({ userId: 'Abc123' }), ON)).toBeNull();
  });

  it('mints a fresh throwaway subject per call, never the account', () => {
    const a = ephemeralSubjectFor(ASKS, ON);
    const b = ephemeralSubjectFor(ASKS, ON);
    expect(a?.startsWith(EPHEMERAL_PREFIX)).toBe(true);
    expect(a).not.toBe(b);
    expect(a).not.toContain('Abc123');
  });

  it('names no account, so account sweeps (outreach, scheduled calls) skip it', () => {
    const id = ephemeralSubjectFor(ASKS, ON)!;
    expect(namesNoAccount(id)).toBe(true);
    expect(isPersonAccountId(id)).toBe(false);
  });
});

describe('eraseEphemeralSubject', () => {
  it('refuses any id that is not a throwaway subject', async () => {
    const d = deps();
    await expect(eraseEphemeralSubject('Abc123', d)).rejects.toThrow(/not a throwaway/);
    await expect(eraseEphemeralSubject('anon:1', d)).rejects.toThrow(/not a throwaway/);
    expect(d.erase).not.toHaveBeenCalled();
  });

  it('waits, erases, waits, erases again, then checks what is left', async () => {
    const d = deps();
    const order: string[] = [];
    d.sleep.mockImplementation(async (ms: number) => void order.push(`wait ${ms}`));
    d.erase.mockImplementation(async () => void order.push('erase'));
    d.remnants.mockImplementation(async () => (order.push('check'), []));
    await expect(eraseEphemeralSubject('ephemeral:x', d)).resolves.toEqual([]);
    expect(order).toEqual(['wait 1000', 'erase', 'wait 8000', 'erase', 'check']);
  });

  it('returns the stores still holding the subject', async () => {
    await expect(eraseEphemeralSubject('ephemeral:x', deps(['users/{uid}']))).resolves.toEqual([
      'users/{uid}',
    ]);
  });
});

describe('ephemeralIdentity', () => {
  it('registers the erase at shutdown, and a failed erase never throws into it', async () => {
    vi.useFakeTimers();
    try {
      const callbacks: Array<() => Promise<void>> = [];
      const host = { addShutdownCallback: (cb: () => Promise<void>) => callbacks.push(cb) };
      const who = ephemeralIdentity(ASKS, host, ON);
      expect(who?.userId.startsWith(EPHEMERAL_PREFIX)).toBe(true);
      expect(callbacks).toHaveLength(1);
      expect(eraseUserRecord).not.toHaveBeenCalled();
      eraseUserRecord.mockRejectedValueOnce(new Error('unavailable'));
      const done = callbacks[0]!();
      await vi.runAllTimersAsync();
      await expect(done).resolves.toBeUndefined();
      expect(eraseUserRecord).toHaveBeenCalledWith(who?.userId);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is null, registering nothing, with the flag off or no job', () => {
    const callbacks: Array<() => Promise<void>> = [];
    const host = { addShutdownCallback: (cb: () => Promise<void>) => callbacks.push(cb) };
    expect(ephemeralIdentity(ASKS, host, {})).toBeNull();
    expect(ephemeralIdentity(ASKS, undefined, ON)).toBeNull();
    expect(callbacks).toHaveLength(0);
  });
});
