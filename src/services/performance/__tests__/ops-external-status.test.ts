/**
 * The ops orchestrator's external status check, driven through its real interval with the
 * status feeds replaced by recorded payloads. On main it polls Deepgram and OpenAI, which no
 * call uses, and never asks Cartesia or Google Cloud.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const notify = vi.fn();
vi.mock('../../slack-notifications.js', () => ({
  SlackNotificationService: class {
    notify = notify;
  },
}));
vi.mock('../../self-healing/health-monitors.js', () => ({
  checkServiceHealth: async () => ({ healthy: true }),
}));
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

describe('ops orchestrator external status check', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    notify.mockClear();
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

  it('polls OpenAI instead of Cartesia and Google Cloud when the OpenAI realtime pipeline is configured', async () => {
    const hosts = await externalTick({}, { VOICE_PIPELINE: 'openai-realtime' });
    expect(hosts.sort()).toEqual(['status.livekit.io', 'status.openai.com']);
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
});
