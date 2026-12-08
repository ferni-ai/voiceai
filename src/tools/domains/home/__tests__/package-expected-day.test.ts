/**
 * Delivery Expectations by the caller's day (#4727). With PACKAGE_ETA_CALLER_ZONE on, Expected
 * Today and Expected Tomorrow are the caller's calendar days; off, or with no valid zone, the
 * host's midnights decide, exactly as before. Fictional caller and invented packages.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { packageDay } from '../package-dates.js';

vi.mock('../../../../utils/safe-logger.js', () => {
  const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return { getLogger: () => log, createLogger: () => log, safeLog: () => log };
});
vi.mock('@livekit/agents', () => ({
  llm: { tool: vi.fn((config: { execute: unknown }) => ({ execute: config.execute })) },
}));

const HOSTS = ['UTC', 'Pacific/Auckland', 'America/Los_Angeles'];
const NY = 'America/New_York';

type Exec = { execute: (args: object, opts: unknown) => Promise<unknown> };

/** Delivery Expectations for one caller, with each package's ETA from a stubbed AfterShip. */
async function expectations(
  etas: Record<string, string>,
  callerTimezone: string | undefined
): Promise<string> {
  vi.resetModules();
  vi.stubEnv('AFTERSHIP_API_KEY', 'test-key');
  const queue = Object.values(etas);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      const expected_delivery = queue.shift();
      const checkpoints = [
        { checkpoint_time: '2026-10-19T12:00:00Z', tag: 'InTransit', message: 'Moving' },
      ];
      return new Response(
        JSON.stringify({ data: { tracking: { expected_delivery, checkpoints } } })
      );
    })
  );
  const packages = await import('../packages.js');
  for (const [description, , n] of Object.keys(etas).map((d, i) => [d, 0, i] as const)) {
    await packages.addPackage({
      userId: 'u-riley-test',
      trackingNumber: `1Z999AA1012345678${n}`,
      description,
      carrier: 'ups',
    });
  }
  const tool = packages.createPackageTools().getDeliveryExpectations as unknown as Exec;
  const ctx = { userData: { userId: 'u-riley-test', callerTimezone } };
  return String(await tool.execute({}, { toolCallId: 't', ctx }));
}

/** The heading a package is listed under ("Expected Today", "Expected Tomorrow", "Later"). */
function sectionOf(text: string, description: string): string | undefined {
  let section: string | undefined;
  for (const line of text.split('\n')) {
    const heading = line.match(
      /\*\*(Expected Today|Expected Tomorrow|Later|Out for Delivery Now):\*\*/
    );
    if (heading) section = heading[1];
    else if (line.startsWith(`• ${description}`)) return section;
  }
  return undefined;
}

/** What the tool did before #4727: the host's midnights. */
function hostSection(eta: string, now: Date): string {
  const day = (d: Date) => new Date(d).setHours(0, 0, 0, 0);
  const tomorrow = new Date(day(now));
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (day(new Date(eta)) === day(now)) return 'Expected Today';
  return day(new Date(eta)) === tomorrow.getTime() ? 'Expected Tomorrow' : 'Later';
}

function at(iso: string): Date {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
  return new Date(iso);
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('Delivery Expectations with PACKAGE_ETA_CALLER_ZONE on', () => {
  it('a New York caller at 21:00 Tuesday: a package due 10:00 Wednesday is tomorrow, on any host', async () => {
    // 01:00 UTC Wednesday 21 October is 21:00 Tuesday in New York; 14:00 UTC is 10:00 Wednesday.
    for (const host of HOSTS) {
      vi.stubEnv('TZ', host);
      vi.stubEnv('PACKAGE_ETA_CALLER_ZONE', 'on');
      at('2026-10-21T01:00:00Z');
      const text = await expectations(
        { 'Garden hose': '2026-10-21T14:00:00Z', 'Desk lamp': '2026-10-21T02:30:00Z' },
        NY
      );
      expect(sectionOf(text, 'Garden hose'), host).toBe('Expected Tomorrow');
      expect(sectionOf(text, 'Desk lamp'), host).toBe('Expected Today');
    }
  });

  it("late evening: a package due half an hour after the caller's midnight is tomorrow", async () => {
    // 03:30 UTC is 23:30 Tuesday in New York; 04:30 UTC is 00:30 Wednesday there.
    for (const host of HOSTS) {
      vi.stubEnv('TZ', host);
      vi.stubEnv('PACKAGE_ETA_CALLER_ZONE', 'on');
      at('2026-10-21T03:30:00Z');
      const text = await expectations({ 'Tea kettle': '2026-10-21T04:30:00Z' }, NY);
      expect(sectionOf(text, 'Tea kettle'), host).toBe('Expected Tomorrow');
    }
  });

  it("with no valid zone, the host's midnights decide, as before", async () => {
    for (const host of HOSTS) {
      vi.stubEnv('TZ', host);
      vi.stubEnv('PACKAGE_ETA_CALLER_ZONE', 'on');
      const now = at('2026-10-21T01:00:00Z');
      for (const zone of [undefined, 'Mars/Olympus_Mons']) {
        const text = await expectations({ 'Garden hose': '2026-10-21T14:00:00Z' }, zone);
        expect(sectionOf(text, 'Garden hose'), `${host} ${zone}`).toBe(
          hostSection('2026-10-21T14:00:00Z', now)
        );
      }
    }
  });
});

describe('Delivery Expectations with PACKAGE_ETA_CALLER_ZONE off', () => {
  it("groups by the host's midnights, whatever the caller's zone", async () => {
    const etas = { 'Garden hose': '2026-10-21T14:00:00Z', 'Tea kettle': '2026-10-22T11:30:00Z' };
    for (const host of HOSTS) {
      vi.stubEnv('TZ', host);
      vi.stubEnv('PACKAGE_ETA_CALLER_ZONE', 'off');
      const now = at('2026-10-21T01:00:00Z');
      const text = await expectations(etas, NY);
      for (const [description, eta] of Object.entries(etas)) {
        expect(sectionOf(text, description), `${host} ${description}`).toBe(hostSection(eta, now));
      }
    }
    // The host's clock really is what decides: on UTC the hose is today, in Auckland tomorrow.
    vi.stubEnv('TZ', 'UTC');
    expect(hostSection('2026-10-21T14:00:00Z', at('2026-10-21T01:00:00Z'))).toBe('Expected Today');
    vi.stubEnv('TZ', 'Pacific/Auckland');
    expect(hostSection('2026-10-21T14:00:00Z', at('2026-10-21T01:00:00Z'))).toBe(
      'Expected Tomorrow'
    );
  });
});

describe('packageDay in a zone', () => {
  const day = (eta: string, now: string, zone: string) =>
    packageDay(new Date(eta), new Date(now), zone);

  it('follows New York across the end of daylight time, not one fixed offset', () => {
    // 04:30 UTC 1 Nov is 00:30 Sunday (-04:00); 04:30 UTC 2 Nov is 23:30 Sunday (-05:00).
    expect(day('2026-11-02T04:30:00Z', '2026-11-01T04:30:00Z', NY)).toBe('today');
    expect(day('2026-11-02T05:30:00Z', '2026-11-01T04:30:00Z', NY)).toBe('tomorrow');
  });

  it('follows Auckland across the start of daylight time', () => {
    // NZ moves to +13 at 02:00 on Sunday 27 Sep 2026. 12:30 UTC Sat is 00:30 Sunday (+12).
    expect(day('2026-09-27T10:30:00Z', '2026-09-26T12:30:00Z', 'Pacific/Auckland')).toBe('today');
    expect(day('2026-09-27T11:30:00Z', '2026-09-26T12:30:00Z', 'Pacific/Auckland')).toBe(
      'tomorrow'
    );
  });

  it('gives each side of the date line its own day', () => {
    // 11:00 UTC Tue 20 Oct: 01:00 Wednesday on Kiritimati (+14), 00:00 Tuesday in Pago Pago (-11).
    const now = '2026-10-20T11:00:00Z';
    expect(day('2026-10-21T09:00:00Z', now, 'Pacific/Kiritimati')).toBe('today');
    expect(day('2026-10-21T11:00:00Z', now, 'Pacific/Kiritimati')).toBe('tomorrow');
    // 09:00 UTC on the 21st is still 22:00 Tuesday in Pago Pago; 11:00 UTC is its midnight.
    expect(day('2026-10-21T09:00:00Z', now, 'Pacific/Pago_Pago')).toBe('today');
    expect(day('2026-10-21T11:00:00Z', now, 'Pacific/Pago_Pago')).toBe('tomorrow');
    expect(day('2026-10-22T11:00:00Z', now, 'Pacific/Pago_Pago')).toBe('later');
  });

  it('crosses the year boundary', () => {
    // 04:00 UTC 1 Jan 2027 is 23:00 New Year's Eve in New York; 06:00 UTC is 01:00 New Year's Day.
    expect(day('2027-01-01T06:00:00Z', '2027-01-01T04:00:00Z', NY)).toBe('tomorrow');
    expect(day('2027-01-01T04:30:00Z', '2027-01-01T04:00:00Z', NY)).toBe('today');
  });

  it("an unknown zone falls back to the host's midnights, without throwing", () => {
    // In New York this ETA is tomorrow; on a UTC host it is today, in Auckland tomorrow.
    for (const [host, want] of [
      ['UTC', 'today'],
      ['Pacific/Auckland', 'tomorrow'],
    ]) {
      vi.stubEnv('TZ', host);
      expect(day('2026-10-21T14:00:00Z', '2026-10-21T01:00:00Z', 'Mars/Olympus_Mons'), host).toBe(
        want
      );
    }
  });

  it('an ETA in the past, or not a time, is later, without throwing', () => {
    expect(day('2026-10-19T12:00:00Z', '2026-10-21T01:00:00Z', NY)).toBe('later');
    expect(packageDay(new Date(NaN), new Date('2026-10-21T01:00:00Z'), NY)).toBe('later');
  });
});
