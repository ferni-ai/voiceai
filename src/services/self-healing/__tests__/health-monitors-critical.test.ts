/**
 * Which health monitors make the overall status "critical": the services the configured
 * voice pipeline depends on (healthServices), not a fixed list. The 15 s poll set is a
 * separate list, pinned here so a change to it is a decision rather than a drift.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Mod = typeof import('../health-monitors.js');

/** Every monitor answers from this map; a name not in it is healthy. */
async function load(down: readonly string[]): Promise<Mod> {
  vi.resetModules(); // a fresh module has fresh circuit breakers and no cached results
  const mod = await import('../health-monitors.js');
  for (const monitor of mod.getMonitors()) {
    const healthy = !down.includes(monitor.name);
    monitor.check = async () => ({ healthy, latencyMs: 1, ...(healthy ? {} : { error: 'down' }) });
  }
  return mod;
}

async function overallAfterChecks(down: string[], env: Record<string, string>) {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  const mod = await load(down);
  const full = await mod.runAllHealthChecks();
  return { full: full.overall, cached: mod.getCachedHealthStatus().overall };
}

describe('overall health is critical when a service the pipeline uses is down', () => {
  beforeEach(() => {
    vi.stubEnv('VOICE_PIPELINE', '');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ['livekit', 'critical'],
    ['cartesia', 'critical'],
    ['gemini', 'critical'],
    ['openai', 'degraded'], // not in the cascade: unhealthy, but no call needs it
    ['firestore', 'degraded'],
  ])('cascade, %s down: %s', async (service, expected) => {
    const got = await overallAfterChecks([service], {});
    expect(got).toEqual({ full: expected, cached: expected });
  });

  it.each([
    ['openai', 'critical'], // the realtime pipeline's own provider
    ['livekit', 'critical'],
    ['cartesia', 'critical'], // text-only: every reply is spoken by Cartesia TTS
    ['gemini', 'degraded'], // unused by this pipeline
  ])('openai-realtime, %s down: %s', async (service, expected) => {
    const got = await overallAfterChecks([service], { VOICE_PIPELINE: 'openai-realtime' });
    expect(got).toEqual({ full: expected, cached: expected });
  });

  it.each([
    ['gemini-live', 'cartesia', 'critical'], // text-only: every reply is spoken by Cartesia TTS
    ['gemini-live', 'gemini', 'critical'],
    ['gemini-live', 'openai', 'degraded'],
    ['gemini-native-audio', 'cartesia', 'critical'],
    ['gemini-native-audio', 'gemini', 'critical'],
    ['gemini-native-audio', 'openai', 'degraded'],
  ])('%s, %s down: %s', async (pipeline, service, expected) => {
    const got = await overallAfterChecks([service], { VOICE_PIPELINE: pipeline });
    expect(got).toEqual({ full: expected, cached: expected });
  });

  it.each(['', 'openai-realtime'])('nothing down is healthy (VOICE_PIPELINE=%s)', async (pipe) => {
    const got = await overallAfterChecks([], { VOICE_PIPELINE: pipe });
    expect(got).toEqual({ full: 'healthy', cached: 'healthy' });
  });

  it('a monitor with no result yet still reads as down, as before', async () => {
    const mod = await load([]);
    expect(mod.getCachedHealthStatus().overall).toBe('critical'); // nothing has been checked
  });
});

describe('the 15 s poll set is its own list', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(['', 'openai-realtime'])(
    'is livekit, gemini and firestore (VOICE_PIPELINE=%s)',
    async (pipe) => {
      vi.stubEnv('VOICE_PIPELINE', pipe);
      const mod = await load([]);
      const polled: string[] = [];
      for (const monitor of mod.getMonitors()) {
        const check = monitor.check;
        monitor.check = async () => {
          polled.push(monitor.name);
          return check();
        };
      }
      vi.useFakeTimers();
      try {
        mod.startHealthMonitoring(10 * 60_000, 15_000);
        await vi.advanceTimersByTimeAsync(0); // the initial sweep checks every monitor
        polled.length = 0;
        await vi.advanceTimersByTimeAsync(15_000); // only the poll set runs again
      } finally {
        mod.stopHealthMonitoring();
        vi.useRealTimers();
      }
      expect([...new Set(polled)].sort()).toEqual(['firestore', 'gemini', 'livekit']);
    }
  );
});
