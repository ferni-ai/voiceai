/**
 * readRecentCrisis (#4922): crisis, none or unknown, for its two read modes. An unreadable
 * history or no database is `unknown`, never `none`; a quiet-only record holds content back
 * but is never an event a reply may remember.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { pathFirestore } from '../../outreach/proactive-channels/__tests__/path-firestore.js';
import {
  holdQuietHere,
  QUIET_ONLY_SOURCE,
  releaseQuietHere,
} from '../../human-transfer/crisis-signals.js';
import { holdsContentBack, readRecentCrisis, type RecentCrisisMode } from '../recent-crisis.js';

const UID = 'u-recent';
const NOW = new Date('2026-11-20T15:00:00Z');
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

const CRISIS = { severity: 9, suicidalIdeation: true };
type State = 'crisis' | 'none' | 'quietOnly' | 'minorHold' | 'old' | 'minor';

function dbFor(state: State) {
  const docs = new Map<string, Record<string, unknown>>();
  const signal = (signals: object, extra: object = {}, at = daysAgo(2)) =>
    docs.set(`bogle_users/${UID}/crisis_signals/s1`, { timestamp: at, signals, ...extra });
  if (state === 'crisis') signal(CRISIS);
  if (state === 'quietOnly') signal(CRISIS, { source: QUIET_ONLY_SOURCE });
  if (state === 'old') signal(CRISIS, {}, daysAgo(30));
  if (state === 'minor') signal({ severity: 3, anxietyDisorder: true });
  if (state === 'minorHold') {
    docs.set(`minor_care_holds/${UID}`, { quietUntil: NOW.getTime() + 86_400_000 });
  }
  return pathFirestore(docs) as never;
}

const broken = {
  collection: () => {
    throw new Error('firestore down');
  },
} as never;

const read = (db: unknown, mode: RecentCrisisMode) =>
  readRecentCrisis(db as never, UID, { mode, now: NOW });

afterEach(() => releaseQuietHere(UID));

describe('readRecentCrisis, holdsContent', () => {
  it.each([
    ['crisis', 'crisis'],
    ['quietOnly', 'crisis'],
    ['minorHold', 'crisis'],
    ['none', 'none'],
    ['old', 'none'],
    ['minor', 'none'],
  ] as const)('%s → %s', async (state, expected) => {
    expect((await read(dbFor(state), 'holdsContent')).state).toBe(expected);
  });

  it('an unreadable history is unknown, and holds content back', async () => {
    const recent = await read(broken, 'holdsContent');
    expect(recent).toEqual({ state: 'unknown' });
    expect(holdsContentBack(recent)).toBe(true);
  });

  it('no database is unknown, and holds content back', async () => {
    const recent = await read(null, 'holdsContent');
    expect(recent).toEqual({ state: 'unknown' });
    expect(holdsContentBack(recent)).toBe(true);
  });

  it("this process's quiet counts before any read, even with no database", async () => {
    holdQuietHere(UID, NOW.getTime() + 60_000);
    expect(await read(null, 'holdsContent')).toEqual({ state: 'crisis', crises: [] });
  });
});

describe('readRecentCrisis, remembersEvents', () => {
  it('a crisis-level event is remembered with its record', async () => {
    const recent = await read(dbFor('crisis'), 'remembersEvents');
    expect(recent.state).toBe('crisis');
    expect(recent.state === 'crisis' && recent.crises[0]?.timestamp).toBe(daysAgo(2));
  });

  it('a quiet-only record is never an event to remember', async () => {
    expect(await read(dbFor('quietOnly'), 'remembersEvents')).toEqual({ state: 'none' });
  });

  it("neither hold is an event: a minor-care quiet or this process's quiet", async () => {
    holdQuietHere(UID, NOW.getTime() + 60_000);
    expect(await read(dbFor('minorHold'), 'remembersEvents')).toEqual({ state: 'none' });
  });

  it('unreadable or no database is unknown, never none', async () => {
    expect(await read(broken, 'remembersEvents')).toEqual({ state: 'unknown' });
    expect(await read(null, 'remembersEvents')).toEqual({ state: 'unknown' });
  });
});

describe('holdsContentBack', () => {
  it('holds back on crisis and unknown, lets content through only on none', () => {
    expect(holdsContentBack({ state: 'crisis', crises: [] })).toBe(true);
    expect(holdsContentBack({ state: 'unknown' })).toBe(true);
    expect(holdsContentBack({ state: 'none' })).toBe(false);
  });
});
