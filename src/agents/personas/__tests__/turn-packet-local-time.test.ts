/**
 * The context packet's "Their time" line, read from formatInZone's per-zone formatter. Its old
 * toLocaleString call with options built a new ICU formatter on every turn, outside the JS heap.
 * These rows hold the line to what that call wrote, across DST changes and odd offsets, keep an
 * unknown zone out of the packet, and check that a turn calls no toLocale*String.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => null }));

import { turnPacket } from '../context-packet/turn-packet.js';

const ZONES = [
  'America/New_York',
  'Europe/London',
  'Asia/Kolkata',
  'Australia/Lord_Howe',
  'Pacific/Chatham',
  'America/St_Johns',
  'Pacific/Kiritimati',
  'UTC',
];
const AT = { weekday: 'long', hour: 'numeric', minute: '2-digit' } as const;
const START = Date.UTC(2028, 0, 1);
// 4 h 13 min steps over a year: every hour of the day, and both sides of each DST change, in each zone
const STEP = 253 * 60_000;
const instants = Array.from(
  { length: Math.ceil((366 * 86_400_000) / STEP) },
  (_, i) => START + i * STEP
);

const oldFormats = new Map<string, Intl.DateTimeFormat>();
/** What the old toLocaleString call wrote; one formatter per zone here, so the rows stay cheap. */
function oldLine(now: number, zone: string): string {
  let f = oldFormats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { ...AT, timeZone: zone });
    oldFormats.set(zone, f);
  }
  return f.format(now);
}

const packet = (now: number, timeZone?: string): string =>
  turnPacket({}, { words: 'hi', notes: [], now, timeZone }).text;

afterEach(() => vi.restoreAllMocks());

describe("the context packet's local time from the shared per-zone formatter", () => {
  it('writes the line the old toLocaleString call wrote, in every zone across a year', () => {
    // The oracle matches the literal old call (checked on a sample, so it can stand for it)
    for (const now of instants.slice(0, 40)) {
      for (const zone of ZONES) {
        expect(oldLine(now, zone)).toBe(
          new Date(now).toLocaleString('en-US', { ...AT, timeZone: zone })
        );
      }
    }
    let checked = 0;
    for (const now of instants) {
      for (const zone of ZONES) {
        expect(packet(now, zone).split('\n'), `${zone} ${new Date(now).toISOString()}`).toContain(
          `- Their time: ${oldLine(now, zone)}`
        );
        checked++;
      }
    }
    expect(checked).toBe(ZONES.length * instants.length);
  });

  it('leaves the line out for no zone or one the runtime does not know', () => {
    const now = Date.parse('2028-03-06T23:30:00Z');
    expect(packet(now)).not.toContain('Their time');
    expect(packet(now, 'Mars/Olympus_Mons')).not.toContain('Their time');
    expect(packet(now, 'Asia/Kolkata')).toContain('Their time: Tuesday 5:00 AM'); // positive control
  });

  it('calls no toLocale*String, so it builds no hidden formatter per turn', () => {
    const spies = (['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'] as const).map(
      (m) => vi.spyOn(Date.prototype, m)
    );
    const calls = (): number => spies.reduce((n, s) => n + s.mock.calls.length, 0);
    new Date(0).toLocaleString('en-US', { timeZone: 'UTC' }); // positive control: counted
    expect(calls()).toBe(1);
    for (const now of instants.slice(0, 30)) for (const zone of ZONES) packet(now, zone);
    expect(calls()).toBe(1);
  });
});
