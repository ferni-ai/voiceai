/**
 * ON_BEHALF_PRIOR_CALLS (#4469), the server side: before a call placed for Sam is
 * dispatched, how Sam's last calls to the same number ended, from Sam's own call
 * results (prior-calls.ts → call-recall.ts resultsToPhone), signed with the rest of
 * the dispatch (on-behalf-dispatch.ts).
 *
 * Owner decision 2026-11-29: the next call may know when each call was, how it ended,
 * whether a voicemail was left, and what Sam asked Ferni to pass on or ask. Never
 * anything Linda said, and no contact notes. Fictional people and numbers only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CallRecords } from '../call-status.js';
import { withPriorCalls } from '../prior-calls.js';
import {
  buildOnBehalfDispatch,
  priorCallsIn,
  signDispatch,
  verifyOnBehalfDispatch,
} from '../on-behalf-dispatch.js';

const KEY = 'test-dispatch-key';
const DAY = 86_400_000;
/** Thursday 2026-11-26, 11:00 in Denver. */
const NOW = Date.parse('2026-11-26T18:00:00Z');
const LINDA = '+15555550123';
const PURPOSE = 'ask if she can come Sunday';
const iso = (ms: number): string => new Date(ms).toISOString();

/** A canary in every stored field the next call must never see. */
const CANARY = {
  message: 'CANARY-MESSAGE she misses Sam',
  summary: 'CANARY-SUMMARY Linda talked about her knee scan',
  outcome: 'CANARY-OUTCOME I reached Linda and she said yes',
  action: 'CANARY-ACTION call the clinic',
  callbackTime: 'CANARY-CALLBACK after six',
  transcript: 'CANARY-TRANSCRIPT hello, who is this',
  said: 'CANARY-SAID',
  notes: 'CANARY-NOTES private note about Linda',
  context: 'CANARY-CONTEXT do not mention the party',
};

interface ResultOptions {
  phone?: string;
  voicemailLeft?: boolean;
  purpose?: string;
  expireAt?: Date;
}

/** One result as call-result-capture.ts stores it, under bogle_users/sam-uid/on_behalf_calls. */
const result = (at: number, status: string, o: ResultOptions = {}) => ({
  callId: `onbehalf_${at}`,
  userId: 'sam-uid',
  capturedAt: iso(at),
  ...(o.expireAt && { expireAt: o.expireAt }),
  transcript: [{ speaker: 'contact', text: CANARY.transcript }],
  summary: CANARY.summary,
  request: {
    contactQuery: 'Linda',
    contactName: 'Linda',
    contactNotes: CANARY.notes,
    resolvedContact: { name: 'Linda', phone: o.phone ?? LINDA, notes: CANARY.notes },
    purpose: o.purpose ?? PURPOSE,
    userPreferences: { additionalContext: CANARY.context },
  },
  outcome: {
    callId: `onbehalf_${at}`,
    status,
    objectiveAchieved: false,
    outcome: CANARY.outcome,
    message: CANARY.message,
    transcriptSummary: CANARY.summary,
    actionItems: [CANARY.action],
    callbackTime: CANARY.callbackTime,
    said: [CANARY.said],
    ...(o.voicemailLeft !== undefined && { voicemailLeft: o.voicemailLeft }),
  },
});

const recordsOf = (results: object[]) => {
  const load = vi.fn(async () => ({
    deferred: [] as Array<Record<string, unknown>>,
    results: results as Array<Record<string, unknown>>,
  }));
  const records: CallRecords = { load };
  return { records, load };
};

type Dispatch = ReturnType<typeof buildOnBehalfDispatch>;
const dispatch = (over: Partial<Dispatch> = {}): Dispatch =>
  buildOnBehalfDispatch({
    callId: 'call-sam-linda-2',
    requester: {
      userId: 'sam-uid',
      name: 'Sam',
      timezone: 'America/Denver',
      originalSessionId: 'sam-app-call',
    },
    contact: { name: 'Linda', phone: LINDA, relationship: 'friend' },
    purpose: PURPOSE,
    objective: 'deliver_message',
    callType: 'personal',
    ...over,
  });

beforeEach(() => vi.stubEnv('ON_BEHALF_PRIOR_CALLS', 'on'));
afterEach(() => vi.unstubAllEnvs());

describe('ON_BEHALF_PRIOR_CALLS off', () => {
  it("row 1: the dispatch is the same object, nothing is read, and it signs to main's bytes", async () => {
    vi.stubEnv('ON_BEHALF_PRIOR_CALLS', 'off');
    const stored = result(NOW - 2 * DAY, 'voicemail', { voicemailLeft: true });
    const { records, load } = recordsOf([stored]);
    const placed = dispatch();
    const out = await withPriorCalls(placed, NOW, records);
    expect(out).toBe(placed);
    expect(load).not.toHaveBeenCalled();
    const signed = JSON.stringify(signDispatch(out, KEY, NOW));
    expect(signed).toBe(JSON.stringify(signDispatch(dispatch(), KEY, NOW)));
    expect(signed).not.toContain('lastCalls');
  });
});

describe('ON_BEHALF_PRIOR_CALLS on: what the dispatch carries', () => {
  // The read's limit is a timer: with fake timers it never fires unless a row moves the clock,
  // so no row depends on how fast the machine is (CI under load used up 1 s, #4621).
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => vi.useRealTimers());

  it("row 2: a voicemail Tuesday: when, how it ended, the message left and Sam's purpose, signed with the rest", async () => {
    const tuesday = NOW - 2 * DAY;
    const { records, load } = recordsOf([result(tuesday, 'voicemail', { voicemailLeft: true })]);
    const out = await withPriorCalls(dispatch(), NOW, records);
    expect(load).toHaveBeenCalledWith('sam-uid', new Date(NOW - 30 * DAY));
    expect(out.lastCalls).toEqual([
      { at: tuesday, status: 'voicemail', voicemailLeft: true, ownerPurpose: PURPOSE },
    ]);

    const raw = JSON.stringify(signDispatch(out, KEY));
    expect(verifyOnBehalfDispatch(raw, KEY)).toBe(true);
    expect(priorCallsIn(raw)).toEqual({ lastCalls: out.lastCalls, timezone: 'America/Denver' });
    // Covered by the signature: how it ended can't be changed after signing.
    const altered = JSON.parse(raw) as { lastCalls: Array<{ status: string }> };
    altered.lastCalls = altered.lastCalls.map((call) => ({ ...call, status: 'answered' }));
    expect(verifyOnBehalfDispatch(JSON.stringify(altered), KEY)).toBe(false);
  });

  it('row 3: allowlist: nothing Linda said, no summary, transcript or note ever reaches the dispatch', async () => {
    const long = `${'word '.repeat(60)}END`;
    const { records } = recordsOf([
      result(NOW - DAY, 'completed', { voicemailLeft: true }),
      result(NOW - 2 * DAY, 'voicemail', { voicemailLeft: false, purpose: long }),
    ]);
    const out = await withPriorCalls(dispatch(), NOW, records);
    const sent = JSON.stringify(signDispatch(out, KEY));
    expect(out.lastCalls).toHaveLength(2); // the absence below is not of an empty dispatch
    expect(sent).not.toMatch(/CANARY/);
    const allowed = ['at', 'status', 'voicemailLeft', 'ownerPurpose'];
    const keys = (out.lastCalls ?? []).flatMap((call) => Object.keys(call));
    expect(keys.filter((k) => !allowed.includes(k))).toEqual([]);
    // "Left a message" only on a voicemail; Sam's purpose one line, capped.
    expect(out.lastCalls?.[0]).toEqual({
      at: NOW - DAY,
      status: 'answered',
      ownerPurpose: PURPOSE,
    });
    expect(out.lastCalls?.[1]?.ownerPurpose).toHaveLength(160);
    expect(out.lastCalls?.[1]?.ownerPurpose).not.toContain('END');
  });

  it("row 4: another phone's records are never used", async () => {
    const other = result(NOW - DAY, 'voicemail', { phone: '+15555550199', voicemailLeft: true });
    const placed = dispatch();
    expect(await withPriorCalls(placed, NOW, recordsOf([other]).records)).toBe(placed);

    const mixed = recordsOf([other, result(NOW - 3 * DAY, 'no_answer')]);
    const out = await withPriorCalls(dispatch(), NOW, mixed.records);
    expect(out.lastCalls).toEqual([
      { at: NOW - 3 * DAY, status: 'no_answer', ownerPurpose: PURPOSE },
    ]);
  });

  it('row 5: a result past its expiry is never read', async () => {
    const expired = result(NOW - 2 * DAY, 'voicemail', {
      voicemailLeft: true,
      expireAt: new Date(NOW - 1),
    });
    const placed = dispatch();
    expect(await withPriorCalls(placed, NOW, recordsOf([expired]).records)).toBe(placed);
  });

  it('row 6: the newest two that ended, newest first; failed and unconfirmed left out, busy is no answer', async () => {
    const { records } = recordsOf([
      result(NOW - 5 * DAY, 'completed'),
      result(NOW - 1 * DAY, 'failed'),
      result(NOW - 2 * DAY, 'busy'),
      result(NOW - 3 * DAY, 'unconfirmed'),
      result(NOW - 4 * DAY, 'voicemail', { voicemailLeft: true }),
    ]);
    const out = await withPriorCalls(dispatch(), NOW, records);
    expect(out.lastCalls).toEqual([
      { at: NOW - 2 * DAY, status: 'no_answer', ownerPurpose: PURPOSE },
      { at: NOW - 4 * DAY, status: 'voicemail', voicemailLeft: true, ownerPurpose: PURPOSE },
    ]);
  });

  it('row 7: no records, a guest requester, no phone or a failed read: the same dispatch', async () => {
    const placed = dispatch();
    expect(await withPriorCalls(placed, NOW, recordsOf([]).records)).toBe(placed);

    const guest = dispatch({ requester: { ...placed.requester, userId: 'anon:guest-1' } });
    const read = recordsOf([result(NOW - DAY, 'voicemail', { voicemailLeft: true })]);
    expect(await withPriorCalls(guest, NOW, read.records)).toBe(guest);
    const noPhone = dispatch({ contact: { name: 'Linda', phone: '' } });
    expect(await withPriorCalls(noPhone, NOW, read.records)).toBe(noPhone);
    expect(read.load).not.toHaveBeenCalled();

    const failing: CallRecords = { load: vi.fn(async () => Promise.reject(new Error('down'))) };
    expect(await withPriorCalls(placed, NOW, failing)).toBe(placed);
  });

  it('row 8: a read slower than its limit never holds the call: the same dispatch, at the limit', async () => {
    const placed = dispatch();
    let reading = (): void => undefined;
    const started = new Promise<void>((resolve) => {
      reading = resolve;
    });
    // A store that never answers: without the limit this await would never settle.
    const hung: CallRecords = {
      load: vi.fn(() => {
        reading();
        return new Promise<never>(() => {
          // never settles
        });
      }),
    };
    let settled = false;
    const out = withPriorCalls(placed, NOW, hung, 50).finally(() => {
      settled = true;
    });
    await started;
    await vi.advanceTimersByTimeAsync(49);
    expect(settled).toBe(false); // the read still has 1 ms
    await vi.advanceTimersByTimeAsync(1);
    expect(await out).toBe(placed);
    expect(hung.load).toHaveBeenCalledTimes(1);

    // An answer inside the limit still carries the earlier call.
    const quick = recordsOf([result(NOW - DAY, 'voicemail', { voicemailLeft: true })]);
    const carried = await withPriorCalls(dispatch(), NOW, quick.records, 1000);
    expect(carried.lastCalls).toHaveLength(1);
  });

  it("row 9: the limit starts after call-recall loads: a slow first load doesn't use it up", async () => {
    // A fresh prior-calls whose call-recall import takes 1.5 s (a cold start under load): the
    // limit (1 s) must count from the read, so the earlier call still reaches the dispatch.
    vi.resetModules();
    let loaded = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      loaded = resolve;
    });
    vi.doMock('../call-recall.js', async (importOriginal) => {
      await gate;
      return importOriginal();
    });
    try {
      const { withPriorCalls: fresh } = await import('../prior-calls.js');
      const quick = recordsOf([result(NOW - DAY, 'voicemail', { voicemailLeft: true })]);
      const out = fresh(dispatch(), NOW, quick.records);
      await vi.advanceTimersByTimeAsync(1500);
      loaded();
      expect((await out).lastCalls).toHaveLength(1);
      expect(quick.load).toHaveBeenCalledTimes(1);
    } finally {
      vi.doUnmock('../call-recall.js');
    }
  });
});
