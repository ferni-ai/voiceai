/**
 * outreach-local-time (#4716): the day and time slot outreach analytics files an event under.
 * With OUTREACH_ANALYTICS_PERSON_ZONE on, in the person's saved zone; off, or with no valid zone,
 * on the server clock, as before. Fictional user ids.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

const contact = vi.hoisted(() => ({ getUserContactInfo: vi.fn() }));
vi.mock('../user-contact.js', () => contact);
const logged = vi.hoisted(() => {
  const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), child: vi.fn() };
  log.child.mockImplementation(() => log);
  return log;
});
vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => logged,
  getLogger: () => logged,
  safeLog: () => logged,
}));

import { outreachBuckets, outreachZone } from '../outreach-local-time.js';
import { getOutreachMetrics, recordOutreachEvent } from '../outreach-analytics.js';

const HOSTS = ['UTC', 'Pacific/Auckland', 'America/Los_Angeles'];
const LA = 'America/Los_Angeles';
/** 05:00 UTC Tuesday 21 January 2025: 21:00 Monday in Los Angeles. */
const AT = '2025-01-21T05:00:00Z';

let n = 0;
/** Records one event at `at` for a fresh user and reads back where analytics filed it. */
function filed(at: string, timeZone: string | undefined): { day: string; slot: string } {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(at));
  const userId = `u-riley-test-${++n}`;
  recordOutreachEvent({
    id: `o-${n}`,
    userId,
    type: 'reengagement_gentle',
    channel: 'push',
    delivered: true,
    timeZone,
  });
  const m = getOutreachMetrics('day', userId);
  return { day: m.bestDays[0]?.day ?? '', slot: m.bestTimeSlots[0]?.slot ?? '' };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  contact.getUserContactInfo.mockReset();
  logged.debug.mockClear();
});

describe('recordOutreachEvent with OUTREACH_ANALYTICS_PERSON_ZONE on', () => {
  it('files a 05:00Z Tuesday event for a Los Angeles user as Monday night, on any host', () => {
    for (const host of HOSTS) {
      vi.stubEnv('TZ', host);
      vi.stubEnv('OUTREACH_ANALYTICS_PERSON_ZONE', 'on');
      expect(filed(AT, LA), host).toEqual({ day: 'Monday', slot: 'night' });
    }
  });

  it('uses the server clock with no zone or an unknown one', () => {
    vi.stubEnv('OUTREACH_ANALYTICS_PERSON_ZONE', 'on');
    vi.stubEnv('TZ', 'UTC');
    expect(filed(AT, undefined)).toEqual({ day: 'Tuesday', slot: 'early_morning' });
    expect(filed(AT, 'Mars/Olympus_Mons')).toEqual({ day: 'Tuesday', slot: 'early_morning' });
    vi.stubEnv('TZ', 'Pacific/Auckland');
    expect(filed(AT, undefined)).toEqual({ day: 'Tuesday', slot: 'evening' });
  });
});

describe('recordOutreachEvent with OUTREACH_ANALYTICS_PERSON_ZONE off', () => {
  it('files the same event on the server clock, as Tuesday, whatever zone is passed', () => {
    vi.stubEnv('OUTREACH_ANALYTICS_PERSON_ZONE', 'off');
    vi.stubEnv('TZ', 'UTC');
    expect(filed(AT, LA)).toEqual({ day: 'Tuesday', slot: 'early_morning' });
    vi.stubEnv('TZ', 'Pacific/Auckland'); // 18:00 Tuesday in Auckland
    expect(filed(AT, LA)).toEqual({ day: 'Tuesday', slot: 'evening' });
  });

  it('matches the server-clock buckets from before the module at every hour of a week', () => {
    const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const before = (d: Date) => {
      const h = d.getHours();
      const slot =
        h >= 5 && h < 9
          ? 'early_morning'
          : h >= 9 && h < 12
            ? 'morning'
            : h >= 12 && h < 14
              ? 'midday'
              : h >= 14 && h < 17
                ? 'afternoon'
                : h >= 17 && h < 21
                  ? 'evening'
                  : 'night';
      return { dayOfWeek: DAYS[d.getDay()], timeSlot: slot };
    };
    for (const host of HOSTS) {
      vi.stubEnv('TZ', host);
      vi.stubEnv('OUTREACH_ANALYTICS_PERSON_ZONE', 'off');
      for (let h = 0; h < 168; h++) {
        const d = new Date(Date.parse('2025-03-03T00:30:00Z') + h * 3_600_000);
        expect(outreachBuckets(d, LA), `${host} ${d.toISOString()}`).toEqual(before(d));
      }
    }
  });
});

describe('outreachBuckets in a zone (flag on)', () => {
  const at = (iso: string, zone: string) => {
    vi.stubEnv('OUTREACH_ANALYTICS_PERSON_ZONE', 'on');
    return outreachBuckets(new Date(iso), zone);
  };

  it('follows Los Angeles into daylight time, not one fixed offset', () => {
    // 9 March 2025, 10:00 UTC: Los Angeles moves to -07:00. 16:30 UTC is 09:30 PDT (08:30 PST).
    expect(at('2025-03-09T16:30:00Z', LA)).toEqual({ dayOfWeek: 'Sunday', timeSlot: 'morning' });
    expect(at('2025-03-09T07:59:00Z', LA)).toEqual({ dayOfWeek: 'Saturday', timeSlot: 'night' });
  });

  it('follows Auckland into daylight time', () => {
    // 28 Sep 2025: NZ moves to +13 at 14:00 UTC on the 27th. 20:30 UTC is 09:30 NZDT (08:30 NZST).
    expect(at('2025-09-27T20:30:00Z', 'Pacific/Auckland')).toEqual({
      dayOfWeek: 'Sunday',
      timeSlot: 'morning',
    });
  });

  it('gives each side of the date line its own day', () => {
    // 11:00 UTC Tuesday 21 Jan 2025: 01:00 Wednesday on Kiritimati, 00:00 Tuesday in Pago Pago.
    expect(at('2025-01-21T11:00:00Z', 'Pacific/Kiritimati')).toEqual({
      dayOfWeek: 'Wednesday',
      timeSlot: 'night',
    });
    expect(at('2025-01-21T11:00:00Z', 'Pacific/Pago_Pago')).toEqual({
      dayOfWeek: 'Tuesday',
      timeSlot: 'night',
    });
  });

  it('crosses the year boundary and each slot edge', () => {
    // 31 Dec 2025 is a Wednesday; New York is -05:00.
    expect(at('2026-01-01T04:59:00Z', 'America/New_York')).toEqual({
      dayOfWeek: 'Wednesday',
      timeSlot: 'night',
    });
    expect(at('2026-01-01T05:00:00Z', 'America/New_York')).toEqual({
      dayOfWeek: 'Thursday',
      timeSlot: 'night',
    });
    const edges: Array<[string, string]> = [
      ['09:59', 'night'],
      ['10:00', 'early_morning'],
      ['13:59', 'early_morning'],
      ['14:00', 'morning'],
      ['17:00', 'midday'],
      ['19:00', 'afternoon'],
      ['22:00', 'evening'],
      ['01:59', 'evening'],
      ['02:00', 'night'],
    ];
    for (const [utc, slot] of edges) {
      const day = utc < '05:00' ? '2026-01-02' : '2026-01-01';
      expect(at(`${day}T${utc}:00Z`, 'America/New_York').timeSlot, utc).toBe(slot);
    }
  });
});

describe('outreachZone', () => {
  it('reads nothing with the flag off', async () => {
    vi.stubEnv('OUTREACH_ANALYTICS_PERSON_ZONE', 'off');
    contact.getUserContactInfo.mockResolvedValue({ timezone: LA });
    expect(await outreachZone('u-riley-test')).toBeUndefined();
    expect(contact.getUserContactInfo).not.toHaveBeenCalled();
  });

  it("gives the person's saved zone with the flag on, and nothing for a bad or missing one", async () => {
    vi.stubEnv('OUTREACH_ANALYTICS_PERSON_ZONE', 'on');
    contact.getUserContactInfo.mockResolvedValueOnce({ timezone: LA });
    expect(await outreachZone('u-riley-test')).toBe(LA);
    contact.getUserContactInfo.mockResolvedValueOnce({ timezone: 'Mars/Olympus_Mons' });
    expect(await outreachZone('u-riley-test')).toBeUndefined();
    contact.getUserContactInfo.mockResolvedValueOnce(null);
    expect(await outreachZone('u-riley-test')).toBeUndefined();
    expect(await outreachZone(undefined)).toBeUndefined();
    expect(contact.getUserContactInfo).toHaveBeenCalledTimes(3);
  });

  it('falls back to the server clock when the read fails, logging the id and a reason only', async () => {
    vi.stubEnv('OUTREACH_ANALYTICS_PERSON_ZONE', 'on');
    contact.getUserContactInfo.mockRejectedValueOnce(new Error('firestore down'));
    expect(await outreachZone('u-riley-test')).toBeUndefined();
    expect(logged.debug).toHaveBeenCalledWith(
      { userId: 'u-riley-test', reason: 'zone-read-failed' },
      expect.any(String)
    );
  });
});
