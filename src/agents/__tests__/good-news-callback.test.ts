import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  noteCrisisRisk,
  resetCrisisCallRisk,
  trackCrisisRead,
} from '../../services/safety/crisis-call-risk.js';
import { keepWinAfterCall, type CallbackDeps } from '../good-news-callback.js';

const ON = { GOOD_NEWS_CALLBACK: 'on' };

afterEach(() => resetCrisisCallRisk());
const user = (content: string) => ({ role: 'user', content });
const agent = (content: string) => ({ role: 'assistant', content });
const WIN = 'Guess what, I got the job at the bakery!';
const started = new Date('2027-01-04T18:00:00Z');

function call(turns = [agent('Hey Sam.'), user(WIN), agent('No way, tell me everything.')]) {
  return {
    userId: 'u_fictional_owner_01',
    sessionId: 's1',
    turns,
    startedAt: started,
    timezone: 'America/Denver',
  };
}

function deps(over: Partial<CallbackDeps> = {}) {
  const open = vi.fn(async (_f: unknown, _now: Date) => ({}) as never);
  const d: CallbackDeps = {
    env: ON,
    cohorts: { get: async () => null } as unknown as CallbackDeps['cohorts'],
    verifiedOwner: () => true,
    store: () => ({ open }),
    forgotten: async () => [],
    riskNoted: () => false,
    now: () => started,
    ...over,
  };
  return { d, open };
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** What the after-call step kept for these turns: the follow-up, or null. */
async function kept(turns: ReturnType<typeof call>['turns']) {
  const { d, open } = deps();
  await keepWinAfterCall(call(turns), d);
  return (open.mock.calls[0]?.[0] ?? null) as Record<string, unknown> | null;
}

describe('the win it keeps', () => {
  it("keeps the caller's first good news in their words", async () => {
    expect(await kept(call().turns)).toMatchObject({ text: WIN });
  });
  it('finds nothing in a call with no good news, or news with a but', async () => {
    expect(await kept([user('Long day, the meeting ran late.')])).toBeNull();
    expect(await kept([user('I got the job but I am terrified to tell my boss.')])).toBeNull();
  });
  it('never reads what Ferni said', async () => {
    expect(await kept([agent('I got the job!')])).toBeNull();
  });
  it('cuts a long win at a word boundary, 200 characters at most', async () => {
    const long = `Guess what, I got the job at the bakery! ${'They loved my rye loaves. '.repeat(10)}`;
    const text = String((await kept([user(long)]))?.text);
    expect(text.length).toBeLessThanOrEqual(200);
    expect(long.startsWith(text)).toBe(true);
    expect(long[text.length]).toBe(' ');
  });
  it('is a thread due a week after the call, sourced to the call', async () => {
    const f = await kept(call().turns);
    expect(f).toMatchObject({ kind: 'thread', text: WIN, repeat: null });
    expect(f?.source).toEqual({ store: 'good-news', ref: 's1' });
    expect(Date.parse(String(f?.dueAt)) - started.getTime()).toBe(WEEK_MS);
  });
});

describe('keepWinAfterCall', () => {
  it('opens one follow-up for a win with the flag on', async () => {
    const { d, open } = deps();
    expect(await keepWinAfterCall(call(), d)).toEqual({ kept: true });
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0]).toMatchObject({ text: WIN, zone: 'America/Denver' });
  });

  it.each<[string, Partial<CallbackDeps>, string]>([
    ['the flag is off', { env: {} }, 'flag-off'],
    ['the caller is not the proven owner', { verifiedOwner: () => false }, 'not-owner'],
    ['crisis risk was noted on the call', { riskNoted: () => true }, 'crisis'],
    [
      "the call's crisis risk can't be read",
      {
        riskNoted: () => {
          throw new Error('unavailable');
        },
      },
      'crisis',
    ],
    ['the win is about a forgotten topic', { forgotten: async () => ['bakery'] }, 'forgotten'],
    ["forgotten topics can't be read", { forgotten: async () => null }, 'forgotten'],
  ])('keeps nothing when %s', async (_why, over, reason) => {
    const { d, open } = deps(over);
    expect(await keepWinAfterCall(call(), d)).toEqual({ kept: false, reason });
    expect(open).not.toHaveBeenCalled();
  });

  it("reads the call's own crisis state: risk noted or a read still in flight keeps nothing", async () => {
    const { d, open } = deps({ riskNoted: undefined });
    let finish: (v: { risk: string } | null) => void = () => undefined;
    const pending = trackCrisisRead(
      's1',
      WIN,
      new Promise<{ risk: string } | null>((r) => {
        finish = r;
      })
    );
    expect(await keepWinAfterCall(call(), d)).toEqual({ kept: false, reason: 'crisis' });
    finish({ risk: 'none' });
    await pending;
    expect(await keepWinAfterCall(call(), d)).toEqual({ kept: true });
    noteCrisisRisk('s1');
    expect(await keepWinAfterCall(call(), d)).toEqual({ kept: false, reason: 'crisis' });
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('keeps nothing without a zone or a win', async () => {
    const { d, open } = deps();
    expect(await keepWinAfterCall({ ...call(), timezone: undefined }, d)).toEqual({
      kept: false,
      reason: 'no-zone',
    });
    expect(await keepWinAfterCall(call([user('Just checking in.')]), d)).toEqual({
      kept: false,
      reason: 'no-win',
    });
    expect(open).not.toHaveBeenCalled();
  });
});
