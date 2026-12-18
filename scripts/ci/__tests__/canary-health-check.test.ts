import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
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

  it('goes red when live canary bake observes HTTP 5xx errors even if /health returns 200', async () => {
    const fetchImpl = vi.fn(async () => ({ status: 200 }));
    const res = await runCanaryHealthCheck({
      canaryUrl: 'https://green---john-bogle-ui-abc.a.run.app',
      prodUrl: 'https://john-bogle-ui-abc.a.run.app',
      percentRaw: '10',
      errorCount5xx: 2,
      max5xxErrors: 0,
      attempts: 3,
      intervalMs: 0,
      fetchImpl,
      sleepImpl: async () => undefined,
    });
    expect(res.ok).toBe(false);
    expect(res.reason).toContain('live HTTP 5xx');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('deploy-production.yml restores traffic by revision before removing green tag on canary rollback', () => {
    const wfPath = join(__dirname, '../../../.github/workflows/deploy-production.yml');
    const doc = parse(readFileSync(wfPath, 'utf8')) as {
      jobs?: {
        'deploy-ui'?: {
          steps?: Array<{ id?: string; name?: string; if?: string; run?: string }>;
        };
      };
    };
    const steps = doc.jobs?.['deploy-ui']?.steps ?? [];
    const canaryStep = steps.find((s) => s.id === 'canary');
    const rollbackStep = steps.find((s) => s.name === 'Rollback on failure');

    expect(canaryStep?.run).toContain('prev_revision=');
    expect(canaryStep?.run).toContain('canary_shifted=true');
    expect(canaryStep?.run).toContain('gcloud logging read');
    expect(canaryStep?.run).toContain('httpRequest.status>=500');

    expect(rollbackStep?.if).toContain("steps.canary.outcome == 'failure'");
    const rollbackRun = rollbackStep?.run ?? '';
    const restoreIdx = rollbackRun.indexOf('--to-revisions');
    const removeTagIdx = rollbackRun.indexOf('--remove-tags green');
    expect(restoreIdx).toBeGreaterThan(-1);
    expect(removeTagIdx).toBeGreaterThan(restoreIdx);
  });
});
