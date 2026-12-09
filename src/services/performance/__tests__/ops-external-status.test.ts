/**
 * The ops orchestrator's external status check and service health check, driven through
 * their real intervals with the status feeds replaced by recorded payloads. On main the
 * status check polls Deepgram and OpenAI, which no call uses, and never asks Cartesia or
 * Google Cloud; the health check probes a fixed list that includes Deepgram.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { notify, warn, probed, unhealthy } = vi.hoisted(() => ({
  notify: vi.fn(),
  warn: vi.fn(),
  probed: [] as string[],
  unhealthy: new Set<string>(),
}));
vi.mock('../../slack-notifications.js', () => ({
  SlackNotificationService: class {
    notify = notify;
  },
}));
vi.mock('../../self-healing/health-monitors.js', () => ({
  checkServiceHealth: async (name: string) => {
    probed.push(name);
    return { healthy: !unhealthy.has(name) };
  },
}));
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const log: Record<string, unknown> = { info() {}, debug() {}, error() {}, warn };
  log.child = () => log;
  return { ...(await importOriginal<object>()), createLogger: () => log };
});
vi.mock('../../self-healing/circuit-breaker.js', () => ({ getAllCircuitStats: () => [] }));

function recorded(name: string): unknown {
  return JSON.parse(
    readFileSync(fileURLToPath(new URL(`./provider-status-feeds/${name}`, import.meta.url)), 'utf8')
  );
}

const EMPTY_STATUSPAGE = { status: { indicator: 'none' }, components: [] };

/** Runs one external status tick and returns the hosts polled. */
async function externalTick(
  feeds: { cartesia?: unknown; google?: unknown } = {},
  env: Record<string, string> = {}
): Promise<string[]> {
  const cartesia = feeds.cartesia ?? recorded('cartesia-summary.json');
  const google = feeds.google ?? recorded('google-incidents.json');
  vi.resetModules();
  const hosts: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    const host = new URL(url).host;
    hosts.push(host);
    const body =
      host === 'status.cartesia.ai'
        ? cartesia
        : host.includes('google')
          ? google
          : EMPTY_STATUSPAGE;
    return { ok: true, json: async () => body } as Response;
  });
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  const ops = await import('../ops-orchestrator.js');
  ops.startOpsOrchestrator({
    enableSlack: true,
    externalStatusIntervalMs: 1000,
    serviceHealthIntervalMs: 1e9,
    costCheckIntervalMs: 1e9,
    latencyCheckIntervalMs: 1e9,
  });
  await vi.advanceTimersByTimeAsync(1000);
  ops.stopOpsOrchestrator();
  return hosts.filter((h) => h.startsWith('status.'));
}

const UNREADABLE = 'Provider status feed unreadable; status unknown';

/**
 * Runs `ticks` external status ticks in one orchestrator. `answer(host, tick)` is each feed's
 * reply; the feeds default to the recordings.
 */
async function externalRun(
  ticks: number,
  answer: (host: string, tick: number) => { ok: boolean; status?: number; body?: unknown }
): Promise<void> {
  vi.resetModules();
  let tick = 0;
  vi.stubGlobal('fetch', async (url: string) => {
    const reply = answer(new URL(url).host, tick);
    return { ok: reply.ok, status: reply.status, json: async () => reply.body } as Response;
  });
  const ops = await import('../ops-orchestrator.js');
  ops.startOpsOrchestrator({
    enableSlack: true,
    externalStatusIntervalMs: 1000,
    serviceHealthIntervalMs: 1e9,
    costCheckIntervalMs: 1e9,
    latencyCheckIntervalMs: 1e9,
  });
  for (tick = 1; tick <= ticks; tick++) await vi.advanceTimersByTimeAsync(1000);
  ops.stopOpsOrchestrator();
}

const quietFeeds = (host: string) => ({
  ok: true,
  body:
    host === 'status.cartesia.ai'
      ? recorded('cartesia-summary.json')
      : host.includes('google')
        ? recorded('google-incidents.json')
        : EMPTY_STATUSPAGE,
});

/** Runs the service health check once and returns the services probed, in order. */
async function healthRun(
  env: Record<string, string> = {},
  failing: string[] = [],
  nodeEnv = 'production'
): Promise<string[]> {
  vi.resetModules();
  probed.length = 0;
  unhealthy.clear();
  failing.forEach((name) => unhealthy.add(name));
  vi.stubEnv('NODE_ENV', nodeEnv);
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  const ops = await import('../ops-orchestrator.js');
  ops.startOpsOrchestrator({
    enableSlack: true,
    serviceHealthIntervalMs: 1000,
    externalStatusIntervalMs: 1e9,
    costCheckIntervalMs: 1e9,
    latencyCheckIntervalMs: 1e9,
  });
  await vi.advanceTimersByTimeAsync(1000);
  ops.stopOpsOrchestrator();
  return [...new Set(probed)];
}

describe('ops orchestrator external status check', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    notify.mockClear();
    warn.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('polls LiveKit, Cartesia and Google Cloud for the default pipeline, never Deepgram or OpenAI', async () => {
    const hosts = await externalTick();
    expect(hosts.sort()).toEqual([
      'status.cartesia.ai',
      'status.cloud.google.com',
      'status.livekit.io',
    ]);
  });

  it('polls OpenAI and Cartesia (its TTS), not Google Cloud, when the OpenAI realtime pipeline is configured', async () => {
    const hosts = await externalTick({}, { VOICE_PIPELINE: 'openai-realtime' });
    expect(hosts.sort()).toEqual(['status.cartesia.ai', 'status.livekit.io', 'status.openai.com']);
  });

  it('stays quiet when every provider is operational', async () => {
    await externalTick();
    expect(notify).not.toHaveBeenCalled();
  });

  it('alerts with the provider, its state and the affected components (derived: Cartesia STT/TTS US degraded)', async () => {
    const summary = recorded('cartesia-summary.json') as any;
    const degraded = {
      ...summary,
      status: { description: 'Minor Service Outage', indicator: 'minor' },
      components: summary.components.map((c: any) =>
        c.name.endsWith('(US)') && /^(Speech|Text)/.test(c.name)
          ? { ...c, status: 'degraded_performance' }
          : c
      ),
    };
    await externalTick({ cartesia: degraded });
    expect(notify).toHaveBeenCalledTimes(1);
    const alert = notify.mock.calls[0]![0];
    expect(alert.title).toBe('External Services Degraded');
    expect(alert.severity).toBe('warning');
    expect(alert.message).toBe(
      'Provider issues: Cartesia (degraded: Text to Speech (US), Speech to Text (US))'
    );
  });

  it('alerts on an active Vertex Gemini incident in our region, naming the product', async () => {
    const base = (recorded('google-incidents.json') as any[]).find(
      (i) => i.id === '41E5S3mkTGDfkZuJZH5k'
    );
    const { end: _end, ...open } = base;
    const incident = {
      ...open,
      currently_affected_locations: [{ id: 'us-central1', title: 'Iowa (us-central1)' }],
      most_recent_update: { ...base.most_recent_update, status: 'SERVICE_OUTAGE' },
    };
    await externalTick({ google: [incident] });
    expect(notify).toHaveBeenCalledTimes(1);
    const alert = notify.mock.calls[0]![0];
    expect(alert.severity).toBe('error');
    expect(alert.message).toBe(
      'Provider issues: Vertex AI (Gemini) (down: Gemini on Agent Platform)'
    );
  });

  it('alerts when Cartesia reports none overall but its speech component is degraded', async () => {
    const summary = recorded('cartesia-summary.json') as any;
    const cartesia = {
      ...summary,
      components: summary.components.map((c: any) =>
        c.name === 'Speech to Text (US)' ? { ...c, status: 'degraded_performance' } : c
      ),
    };
    await externalTick({ cartesia });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0]![0].message).toBe(
      'Provider issues: Cartesia (degraded: Speech to Text (US))'
    );
  });

  it('overall minor with only an unused Cartesia component degraded alerts without naming it', async () => {
    const summary = recorded('cartesia-summary.json') as any;
    const cartesia = {
      ...summary,
      status: { description: 'Minor Service Outage', indicator: 'minor' },
      components: summary.components.map((c: any) =>
        c.name === 'Playground' ? { ...c, status: 'degraded_performance' } : c
      ),
    };
    await externalTick({ cartesia });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0]![0].message).toBe('Provider issues: Cartesia (degraded)');
  });

  it('an unreadable feed warns once with the provider and reason, and sends no alert', async () => {
    await externalRun(1, (host) =>
      host.includes('google') ? { ok: false, status: 503 } : quietFeeds(host)
    );
    const warned = warn.mock.calls.filter((c) => c[1] === UNREADABLE);
    expect(warned).toEqual([
      [{ provider: 'Vertex AI (Gemini)', reason: 'HTTP 503', consecutiveChecks: 1 }, UNREADABLE],
    ]);
    expect(notify).not.toHaveBeenCalled();
  });

  it('a feed that stays unreadable warns on the first check and every tenth after, not every tick', async () => {
    await externalRun(22, (host) => (host.includes('google') ? { ok: false } : quietFeeds(host)));
    const streaks = warn.mock.calls
      .filter((c) => c[1] === UNREADABLE)
      .map((c) => c[0].consecutiveChecks);
    expect(streaks).toEqual([1, 11, 21]);
  });

  it('a feed that reads again and then breaks again warns again', async () => {
    await externalRun(3, (host, tick) =>
      host.includes('google') && tick !== 2 ? { ok: false, status: 500 } : quietFeeds(host)
    );
    const streaks = warn.mock.calls
      .filter((c) => c[1] === UNREADABLE)
      .map((c) => c[0].consecutiveChecks);
    expect(streaks).toEqual([1, 1]);
  });

  it('readable feeds never warn', async () => {
    await externalRun(3, quietFeeds);
    expect(warn.mock.calls.filter((c) => c[1] === UNREADABLE)).toEqual([]);
  });
});

describe('ops orchestrator service health check', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    notify.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it.each([
    [{}, ['livekit', 'cartesia', 'gemini', 'firestore']],
    [{ VOICE_PIPELINE: 'gemini-live' }, ['livekit', 'gemini', 'cartesia', 'firestore']],
    [{ VOICE_PIPELINE: 'openai-realtime' }, ['livekit', 'openai', 'cartesia', 'firestore']],
  ])('with %j in production it probes %j, never Deepgram', async (env, expected) => {
    expect(await healthRun(env)).toEqual(expected);
  });

  it('probes only Firestore in development', async () => {
    expect(await healthRun({}, [], 'development')).toEqual(['firestore']);
  });

  it('a failing provider of the configured pipeline is critical', async () => {
    await healthRun({ VOICE_PIPELINE: 'openai-realtime' }, ['openai']);
    expect(notify.mock.calls[0]![0].title).toBe('Critical Services Down');
    expect(notify.mock.calls[0]![0].message).toBe('Services failing: openai');
  });

  it.each(['gemini-live', 'openai-realtime'])(
    'a failing Cartesia is critical on %s, which speaks through its TTS',
    async (pipeline) => {
      await healthRun({ VOICE_PIPELINE: pipeline }, ['cartesia']);
      expect(notify.mock.calls[0]![0].title).toBe('Critical Services Down');
      expect(notify.mock.calls[0]![0].message).toBe('Services failing: cartesia');
    }
  );

  it('a failing Firestore is a warning, not critical', async () => {
    await healthRun({}, ['firestore']);
    expect(notify.mock.calls[0]![0].title).toBe('Services Degraded');
  });
});
