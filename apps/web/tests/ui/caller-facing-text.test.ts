/**
 * Your Day showed the summarizer's word for the caller ("USER asked whether
 * the trip was planned out") and one call's summary under each of its topics.
 * Fixture text is made up.
 */
import { describe, expect, it, vi } from 'vitest';
import type { OpenThread } from '../../src/ui/ferni-hub-data.js';

vi.mock('../../src/services/firebase-auth.service.js', () => ({ getAuthState: () => null }));

const { callerFacing } = await import('../../src/utils/caller-facing-text.js');
const { readableThreads } = await import('../../src/ui/ferni-hub-data.js');

describe('callerFacing', () => {
  it('speaks to the caller instead of naming them USER', () => {
    expect(callerFacing('USER asked whether the trip was planned out')).toBe(
      'You asked whether the trip was planned out'
    );
    expect(callerFacing("Check in on how the USER's garden is doing")).toBe(
      'Check in on how your garden is doing'
    );
    expect(callerFacing("Ask how USER's dad is doing. USER sounded worried")).toBe(
      'Ask how your dad is doing. You sounded worried'
    );
  });

  it('makes the verb after USER agree with you', () => {
    expect(callerFacing('USER is planning a trip and USER has a dog')).toBe(
      'You are planning a trip and you have a dog'
    );
    expect(callerFacing("USER wants to rest. USER doesn't sleep and USER tries hard")).toBe(
      "You want to rest. You don't sleep and you try hard"
    );
    expect(callerFacing('USER misses home, so USER watches old films')).toBe(
      'You miss home, so you watch old films'
    );
    expect(callerFacing('USER status: USER always calls')).toBe('You status: you always calls');
  });

  it("leaves the caller's own words alone", () => {
    expect(callerFacing('set up a new user account at work')).toBe(
      'set up a new user account at work'
    );
    expect(callerFacing('USERNAME reset')).toBe('USERNAME reset');
  });

  it('shows a stored date as a person writes it, with the year only when it differs', () => {
    const now = new Date(2026, 11, 24);
    expect(callerFacing('looking for sheet music on 2026-12-27', now)).toBe(
      'looking for sheet music on December 27'
    );
    expect(callerFacing('USER plans a course on 2027-01-04', now)).toBe(
      'You plan a course on January 4, 2027'
    );
  });

  it("words the date in the app's language", () => {
    document.documentElement.lang = 'en-GB';
    try {
      expect(callerFacing('dinner on 2026-12-27', new Date(2026, 11, 24))).toBe(
        'dinner on 27 December'
      );
    } finally {
      document.documentElement.lang = '';
    }
  });

  it('leaves impossible dates and longer numbers alone', () => {
    for (const text of ['order 2026-13-40', 'part 12026-12-27', 'at 2026-12-27T10:00:00Z']) {
      expect(callerFacing(text)).toBe(text);
    }
  });
});

describe('readableThreads', () => {
  const thread = (topic: string, lastMessage: string): OpenThread => ({
    id: topic,
    personaId: 'ferni',
    personaName: 'Ferni',
    topic,
    lastMessage,
    updatedAt: '2026-11-19T10:00:00Z',
    isActive: false,
  });

  it('shows a call summary once, not under every topic of the call', () => {
    const out = readableThreads([
      thread('Packing for the weekend', 'USER asked whether the trip was planned'),
      thread('Background music during the call', 'USER asked whether the trip was planned'),
      thread('Hotels', 'Hotels'),
    ]);
    expect(out.map((t) => t.lastMessage)).toEqual([
      'You asked whether the trip was planned',
      '',
      '',
    ]);
  });
});
