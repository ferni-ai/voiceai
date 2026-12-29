// An incident-response run must end red unless the health check found every service healthy.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const ROOT = resolve(__dirname, '../../..');
type Step = { name?: string; run?: string };
const wf = parse(readFileSync(join(ROOT, '.github/workflows/incident-response.yml'), 'utf8')) as {
  jobs: Record<string, { steps?: Step[] }>;
};
const summary = Object.values(wf.jobs)
  .flatMap((j) => j.steps ?? [])
  .find((s) => s.name === 'Summary')?.run;
const dir = mkdtempSync(join(tmpdir(), 'incident-summary-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function runSummary(healthy: string): number | null {
  // ${{ }} expressions are filled by GitHub; any text stands in for them here.
  const script = (summary ?? '').replace(/\$\{\{[^}]*\}\}/g, 'x');
  return spawnSync('bash', ['-e', '-c', script], {
    env: { ...process.env, HEALTHY: healthy, GITHUB_STEP_SUMMARY: join(dir, 'summary.md') },
  }).status;
}

describe('incident-response Summary', () => {
  it('fails when a checked service is still unhealthy', () => {
    expect(runSummary('false')).toBe(1);
  });

  it('fails when the health check gave no answer', () => {
    expect(runSummary('')).toBe(1);
  });

  it('passes when every service is healthy', () => {
    expect(runSummary('true')).toBe(0);
  });
});
