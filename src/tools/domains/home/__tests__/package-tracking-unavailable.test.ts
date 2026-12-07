/**
 * Package tracking without a live provider.
 *
 * With no AfterShip key, or when AfterShip errors, the tools must say live
 * tracking is unavailable and report no status, ETA or events. The real
 * module is loaded fresh per test so the env read at import time is exercised.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../utils/safe-logger.js', () => {
  const mockLogger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(() => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() })),
  };
  return {
    getLogger: () => mockLogger,
    createLogger: () => mockLogger,
    safeLog: () => mockLogger,
  };
});

vi.mock('@livekit/agents', () => ({
  llm: {
    tool: vi.fn((config) => ({
      description: config.description,
      parameters: config.parameters,
      execute: config.execute,
    })),
  },
}));

vi.mock('../../../../services/calendar/calendar-bridge.js', () => ({
  syncTravelToCalendar: vi.fn(),
}));

import type { ToolContext } from '../../../registry/types.js';

type Packages = typeof import('../packages.js');
type ExecTool = { execute: (args: object, opts: unknown) => Promise<unknown> };

const TOOL_IDS = ['trackPackage', 'getPackages', 'checkPackageStatus'] as const;
const UPS_NUMBER = '1Z999AA10123456784';
const toolCtx = { userId: 'u-pkg', agentId: 'ferni', sessionId: 's1' } as ToolContext;
const opts = { toolCallId: 't', ctx: { userData: { userId: 'u-pkg' } } };

// Words and dates that would only appear if a status or ETA had been made up.
const INVENTED =
  /in transit|out for delivery|arriv|expected|label created|picked up|distribution center|\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{1,2}\b/i;

// Loads the production tool definitions the registry serves, via create(ctx).
async function load(env: Record<string, string>) {
  vi.resetModules();
  for (const key of ['AFTERSHIP_API_KEY', 'UPS_ACCESS_KEY', 'FEDEX_API_KEY']) {
    vi.stubEnv(key, env[key] ?? '');
  }
  const packages: Packages = await import('../packages.js');
  const { getPackageToolDefinitions } = await import('../../productivity/index.js');
  const defs = getPackageToolDefinitions();
  const tools = Object.fromEntries(
    TOOL_IDS.map((id) => {
      const def = defs.find((d) => d.id === id);
      if (!def) throw new Error(`${id} not registered`);
      return [id, def.create(toolCtx) as ExecTool];
    })
  ) as Record<(typeof TOOL_IDS)[number], ExecTool>;
  const run = async (id: (typeof TOOL_IDS)[number], args: object, callOpts: unknown = opts) =>
    String(await tools[id].execute(args, callOpts));
  return { packages, run };
}

function aftershipResponse(tracking: object, status = 200): Response {
  return new Response(JSON.stringify({ data: { tracking } }), { status });
}

// The productivity domain pulls in a lot; transform it once up front so the
// per-test fresh imports stay inside the default timeout.
beforeAll(async () => {
  await import('../../productivity/index.js');
}, 180_000);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('package tracking with no tracking key', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchSpy = vi.fn(() => {
      throw new Error('no network call expected');
    });
    vi.stubGlobal('fetch', fetchSpy);
  });

  it('the lookup is unavailable and carries no status, with no network call', async () => {
    const { packages } = await load({});
    expect(packages.isTrackingApiConfigured()).toBe(false);
    const outcome = await packages.fetchTrackingInfo(UPS_NUMBER, 'ups');
    expect(outcome).toEqual({ status: 'unavailable', reason: 'not-configured' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('trackPackage saves the package and says plainly it cannot look up tracking', async () => {
    const { run } = await load({});
    const text = await run('trackPackage', {
      trackingNumber: UPS_NUMBER,
      description: 'headphones',
    });
    expect(text).toContain("I can't look up live tracking right now");
    expect(text).toContain('headphones');
    expect(text).toContain('UPS');
    expect(text).toContain(UPS_NUMBER);
    expect(text).toContain('ups.com/track');
    expect(text).not.toMatch(INVENTED);
  });

  it('getPackages lists the saved package with no made-up status or ETA', async () => {
    const { run } = await load({});
    await run('trackPackage', { trackingNumber: UPS_NUMBER, description: 'headphones' });
    const text = await run('getPackages', {});
    expect(text).toContain('headphones');
    expect(text).toContain('no tracking update yet');
    expect(text).not.toMatch(INVENTED);
  });

  it('checkPackageStatus says it cannot look up tracking and invents nothing', async () => {
    const { run } = await load({});
    await run('trackPackage', { trackingNumber: UPS_NUMBER, description: 'headphones' });
    const text = await run('checkPackageStatus', { packageDescription: 'headphones' });
    expect(text).toContain("I can't look up live tracking right now");
    expect(text).not.toMatch(INVENTED);
  });
});

describe('package tracking when the provider errors', () => {
  it('is unavailable, not mock data, when AfterShip answers with an error status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('nope', { status: 500 })));
    const { packages, run } = await load({ AFTERSHIP_API_KEY: 'k' });
    expect(await packages.fetchTrackingInfo(UPS_NUMBER, 'ups')).toEqual({
      status: 'unavailable',
      reason: 'provider-error',
    });
    const text = await run('trackPackage', {
      trackingNumber: UPS_NUMBER,
      description: 'headphones',
    });
    expect(text).toContain("I can't look up live tracking right now");
    expect(text).not.toMatch(INVENTED);
    const status = await run('checkPackageStatus', { packageDescription: 'headphones' });
    expect(status).toContain("I can't look up live tracking right now");
    expect(status).not.toMatch(INVENTED);
  });

  it('is unavailable when the request throws', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    const { packages } = await load({ AFTERSHIP_API_KEY: 'k' });
    expect(await packages.fetchTrackingInfo(UPS_NUMBER, 'ups')).toEqual({
      status: 'unavailable',
      reason: 'provider-error',
    });
  });
});

describe('package tracking with a live provider', () => {
  const checkpoints = [
    { checkpoint_time: '2026-10-14T09:00:00Z', tag: 'InfoReceived', message: 'Label created' },
    {
      checkpoint_time: '2026-10-15T09:00:00Z',
      tag: 'InTransit',
      city: 'Louisville',
      message: 'Departed UPS facility',
    },
  ];

  it("reports the provider's status, ETA and events", async () => {
    // Flag off: dates in the host's zone, as before. Pinned to UTC, the servers' zone (#4712).
    vi.stubEnv('TZ', 'UTC');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        aftershipResponse({ expected_delivery: '2026-10-20T12:00:00Z', checkpoints })
      )
    );
    const { run } = await load({ AFTERSHIP_API_KEY: 'k' });
    const added = await run('trackPackage', {
      trackingNumber: UPS_NUMBER,
      description: 'headphones',
    });
    expect(added).toContain('Status: in transit');
    expect(added).toMatch(/Expected: \w+day, October 20/);
    const status = await run('checkPackageStatus', { packageDescription: 'headphones' });
    expect(status).toContain('**Status:** in transit');
    expect(status).toContain('Departed UPS facility');
  });

  it('PACKAGE_ETA_CALLER_ZONE on: the ETA is the date where the caller is, on any host (#4712)', async () => {
    // 02:00 UTC on the 21st is the evening of the 20th in New York.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        aftershipResponse({ expected_delivery: '2026-10-21T02:00:00Z', checkpoints })
      )
    );
    const inNewYork = {
      toolCallId: 't',
      ctx: { userData: { userId: 'u-pkg', callerTimezone: 'America/New_York' } },
    };
    for (const host of ['UTC', 'Pacific/Auckland']) {
      vi.stubEnv('TZ', host);
      const { run } = await load({ AFTERSHIP_API_KEY: 'k' });
      vi.stubEnv('PACKAGE_ETA_CALLER_ZONE', 'on');
      const added = await run(
        'trackPackage',
        { trackingNumber: UPS_NUMBER, description: 'lamp' },
        inNewYork
      );
      expect(added).toContain('Expected: Tuesday, October 20');
    }
  });

  it('PACKAGE_ETA_CALLER_ZONE on: checkPackageStatus gives the ETA and events in the caller zone (#4712)', async () => {
    // 02:00 UTC on the 21st is the evening of the 20th in New York; 03:00 UTC on the 16th is the 15th.
    const late = {
      checkpoint_time: '2026-10-16T03:00:00Z',
      tag: 'InTransit',
      message: 'Arrived at hub',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        aftershipResponse({
          expected_delivery: '2026-10-21T02:00:00Z',
          checkpoints: [...checkpoints, late],
        })
      )
    );
    const inNewYork = {
      toolCallId: 't',
      ctx: { userData: { userId: 'u-pkg', callerTimezone: 'America/New_York' } },
    };
    for (const host of ['UTC', 'Pacific/Auckland']) {
      vi.stubEnv('TZ', host);
      const { run } = await load({ AFTERSHIP_API_KEY: 'k' });
      vi.stubEnv('PACKAGE_ETA_CALLER_ZONE', 'on');
      await run('trackPackage', { trackingNumber: UPS_NUMBER, description: 'lamp' }, inNewYork);
      const status = await run('checkPackageStatus', { packageDescription: 'lamp' }, inNewYork);
      expect(status).toContain('**Expected:** Tuesday, October 20');
      expect(status).toContain('• Oct 15: Arrived at hub');
      expect(status).not.toContain('Oct 16');
    }
  });

  it('PACKAGE_ETA_CALLER_ZONE on: the Later list gives the ETA in the caller zone (#4712)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        aftershipResponse({ expected_delivery: '2026-10-21T02:00:00Z', checkpoints })
      )
    );
    const inNewYork = {
      toolCallId: 't',
      ctx: { userData: { userId: 'u-pkg', callerTimezone: 'America/New_York' } },
    };
    // Ten days before the ETA, so the package is under Later on any host.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-10T12:00:00Z'));
    try {
      for (const host of ['UTC', 'Pacific/Auckland']) {
        vi.stubEnv('TZ', host);
        const { packages, run } = await load({ AFTERSHIP_API_KEY: 'k' });
        vi.stubEnv('PACKAGE_ETA_CALLER_ZONE', 'on');
        await run('trackPackage', { trackingNumber: UPS_NUMBER, description: 'lamp' }, inNewYork);
        const tools = packages.createPackageTools() as unknown as Record<string, ExecTool>;
        const text = String(await tools.getDeliveryExpectations.execute({}, inNewYork));
        expect(text).toContain('**Later:**');
        expect(text).toContain('• lamp - Tue, Oct 20');
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('PACKAGE_ETA_CALLER_ZONE off: the ETA stays in the host zone, the caller zone unread (#4712)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        aftershipResponse({ expected_delivery: '2026-10-21T02:00:00Z', checkpoints })
      )
    );
    vi.stubEnv('TZ', 'Etc/UTC');
    const { run } = await load({ AFTERSHIP_API_KEY: 'k' });
    const added = await run(
      'trackPackage',
      { trackingNumber: UPS_NUMBER, description: 'lamp' },
      {
        toolCallId: 't',
        ctx: { userData: { userId: 'u-pkg', callerTimezone: 'America/New_York' } },
      }
    );
    expect(added).toContain('Expected: Wednesday, October 21');
  });

  it('gives no ETA when the provider gives none', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => aftershipResponse({ checkpoints }))
    );
    const { run } = await load({ AFTERSHIP_API_KEY: 'k' });
    const added = await run('trackPackage', {
      trackingNumber: UPS_NUMBER,
      description: 'headphones',
    });
    expect(added).toContain('Status: in transit');
    expect(added).not.toMatch(/Expected/);
  });

  it('keeps the last live status but says it is not fresh when a refresh fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(aftershipResponse({ checkpoints }))
        .mockResolvedValueOnce(new Response('nope', { status: 503 }))
    );
    const { run } = await load({ AFTERSHIP_API_KEY: 'k' });
    await run('trackPackage', { trackingNumber: UPS_NUMBER, description: 'headphones' });
    const status = await run('checkPackageStatus', { packageDescription: 'headphones' });
    expect(status).toContain(
      "The last status I had was in transit, but I couldn't get a fresh update"
    );
    expect(status).toContain("I can't look up live tracking right now");
  });
});
