import { describe, expect, it, vi } from 'vitest';
import { runCanaryHealthCheck, validateCanaryPercent } from '../canary-health-check.js';

describe('canary-health-check', () => {
  it('fails closed on invalid or out-of-range PROD_CANARY_PERCENT values', () => {
    for (const bad of ['', '0', '100', '-5', '10.5', 'abc']) {
      expect(validateCanaryPercent(bad).ok, `expected "${bad}" to fail`).toBe(false);
    }
    expect(validateCanaryPercent('10')).toEqual({ ok: true, percent: 10 });
    expect(validateCanaryPercent('50')).toEqual({ ok: true, percent: 50 });
  });

  it('rejects probing the main production service URL instead of the green revision tag URL', async () => {
    const fetchImpl = vi.fn(async () => ({ status: 200 }));
    const res = await runCanaryHealthCheck({
      canaryUrl: 'https://john-bogle-ui-abc.a.run.app',
      prodUrl: 'https://john-bogle-ui-abc.a.run.app',
      percentRaw: '10',
      fetchImpl,
      sleepImpl: async () => undefined,
    });
    expect(res.ok).toBe(false);
    expect(res.reason).toContain('green revision tag URL');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('goes red when the canary tag URL fails even if the main production URL is healthy', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      // Main production URL returns 200, canary tag URL returns 500
      if (url.startsWith('https://green---john-bogle-ui-abc.a.run.app')) {
        return { status: 500 };
      }
      return { status: 200 };
    });

    const res = await runCanaryHealthCheck({
      canaryUrl: 'https://green---john-bogle-ui-abc.a.run.app',
      prodUrl: 'https://john-bogle-ui-abc.a.run.app',
      percentRaw: '10',
      attempts: 3,
      intervalMs: 0,
      fetchImpl,
      sleepImpl: async () => undefined,
    });

    expect(res.ok).toBe(false);
    expect(res.probedUrls).toEqual(['https://green---john-bogle-ui-abc.a.run.app/health']);
    expect(res.statuses).toEqual([500]);
    expect(res.reason).toContain('HTTP 500');
  });

  it('passes when all probes against the green revision tag URL return HTTP 200', async () => {
    const fetchImpl = vi.fn(async () => ({ status: 200 }));
    const res = await runCanaryHealthCheck({
      canaryUrl: 'https://green---john-bogle-ui-abc.a.run.app',
      prodUrl: 'https://john-bogle-ui-abc.a.run.app',
      percentRaw: '10',
      attempts: 3,
      intervalMs: 0,
      fetchImpl,
      sleepImpl: async () => undefined,
    });

    expect(res.ok).toBe(true);
    expect(res.probedUrls).toEqual([
      'https://green---john-bogle-ui-abc.a.run.app/health',
      'https://green---john-bogle-ui-abc.a.run.app/health',
      'https://green---john-bogle-ui-abc.a.run.app/health',
    ]);
    expect(res.statuses).toEqual([200, 200, 200]);
  });
});
