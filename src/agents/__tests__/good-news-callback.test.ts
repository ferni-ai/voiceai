import { describe, expect, it, vi } from 'vitest';
import {
  CALLBACK_AFTER_MS,
  keepWinAfterCall,
  winFollowUp,
  winOf,
  type CallbackDeps,
} from '../good-news-callback.js';

const ON = { GOOD_NEWS_CALLBACK: 'on' };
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

describe('winOf', () => {
  it("keeps the caller's first good news in their words", () => {
    expect(winOf(call().turns)).toBe(WIN);
  });
  it('finds nothing in a call with no good news, or news with a but', () => {
    expect(winOf([user('Long day, the meeting ran late.')])).toBeNull();
    expect(winOf([user('I got the job but I am terrified to tell my boss.')])).toBeNull();
  });
  it('never reads what Ferni said', () => {
    expect(winOf([agent('I got the job!')])).toBeNull();
  });
});

describe('winFollowUp', () => {
  it('is a thread due a week after the call, sourced to the call', () => {
    const f = winFollowUp(call(), WIN, 'America/Denver');
    expect(f).toMatchObject({ kind: 'thread', text: WIN, repeat: null });
    expect(f.source).toEqual({ store: 'good-news', ref: 's1' });
    expect(Date.parse(f.dueAt ?? '') - started.getTime()).toBe(CALLBACK_AFTER_MS);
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
    ['the win is about a forgotten topic', { forgotten: async () => ['bakery'] }, 'forgotten'],
    ["forgotten topics can't be read", { forgotten: async () => null }, 'forgotten'],
  ])('keeps nothing when %s', async (_why, over, reason) => {
    const { d, open } = deps(over);
    expect(await keepWinAfterCall(call(), d)).toEqual({ kept: false, reason });
    expect(open).not.toHaveBeenCalled();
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
