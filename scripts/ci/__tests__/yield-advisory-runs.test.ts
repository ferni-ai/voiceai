/**
 * yield-advisory-runs.ts cancels only advisory pull-request runs, and only when a main
 * push or merge-queue job has waited for a runner.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ADVISORY,
  advisoryRuns,
  isProtected,
  longestWait,
  starvedRun,
  type Job,
  type Run,
} from '../yield-advisory-runs';

const ROOT = join(__dirname, '../../..');
const run = (name: string, event: string, head_branch = 'feat/x'): Run => ({
  id: 1,
  name,
  event,
  head_branch,
});

describe('yielding advisory runs to main', () => {
  it('protects main pushes and merge-queue runs, not PR runs or other branches', () => {
    expect(isProtected(run('CI', 'push', 'main'))).toBe(true);
    expect(isProtected(run('CI', 'merge_group', 'gh-readonly-queue/main/pr-1-abc'))).toBe(true);
    expect(isProtected(run('CI', 'pull_request'))).toBe(false);
    expect(isProtected(run('CI', 'push', 'develop'))).toBe(false);
  });

  it('measures only queued jobs', () => {
    const now = Date.parse('2026-12-22T11:00:00Z');
    const jobs = [
      { status: 'queued', created_at: '2026-12-22T10:45:00Z' },
      { status: 'in_progress', created_at: '2026-12-22T10:00:00Z' },
      { status: 'completed', created_at: '2026-12-22T09:00:00Z' },
    ];
    expect(longestWait(jobs, now)).toBe(15);
    expect(longestWait([{ status: 'completed', created_at: '2026-12-22T09:00:00Z' }], now)).toBe(0);
  });

  it('cancels only advisory pull_request runs, never a required or main run', () => {
    const runs = [
      run('Possible duplicates', 'pull_request'),
      run('AI Automation Suite', 'pull_request'),
      run('Possible duplicates', 'push', 'main'),
      run('CI', 'pull_request'),
      run('Lead Verified', 'pull_request'),
      run('Possible duplicates', 'schedule', 'main'),
    ];
    expect(advisoryRuns(runs).map((r) => `${r.name}/${r.event}`)).toEqual([
      'Possible duplicates/pull_request',
    ]);
  });

  it('yields only Possible duplicates, an advisory workflow outside the queue', () => {
    // AI Automation Suite posts the PR's AI review (operating model: every PR), so it stays.
    expect(ADVISORY).toEqual(['Possible duplicates']);
    const yml = readFileSync(join(ROOT, '.github/workflows/semantic-duplicates.yml'), 'utf8');
    expect(yml).toContain('name: Possible duplicates');
    expect(yml).toContain('Not a required check, never in the merge queue');
    expect(yml).not.toMatch(/^\s*merge_group:/m);
  });

  it('runs in the 10-minute sweep, after the orphan cancel', () => {
    const yml = readFileSync(join(ROOT, '.github/workflows/cancel-orphan-queue-runs.yml'), 'utf8');
    expect(yml).toContain('node --experimental-strip-types scripts/ci/yield-advisory-runs.ts');
    expect(yml.indexOf('yield-advisory-runs.ts')).toBeGreaterThan(
      yml.indexOf('cancel-orphan-queue-runs.sh')
    );
  });

  it('finds a main or queue run starved past the limit, not a starved PR run', () => {
    const now = Date.parse('2026-12-22T10:30:00Z');
    const waited = (min: number): Job[] => [
      { status: 'queued', created_at: new Date(now - min * 60_000).toISOString() },
    ];
    const pr = { ...run('CI', 'pull_request'), id: 2 };
    const main = { ...run('CI', 'push', 'main'), id: 3 };
    const jobs: Record<number, Job[]> = { 2: waited(30), 3: waited(12) };
    expect(starvedRun([pr, main], (r) => jobs[r.id] ?? [], now, 10)).toBe(main);
    expect(starvedRun([pr, main], (r) => jobs[r.id] ?? [], now, 15)).toBeUndefined();
  });

  it('pre-push checks it only for a branch with an open PR, and only exit 3 blocks', () => {
    const hook = readFileSync(join(ROOT, '.husky/pre-push'), 'utf8');
    const block = hook.slice(hook.indexOf('Runners short'), hook.indexOf('Starts on origin/main'));
    expect(block).toContain('pulls?head=ferni-ai:$branch&state=open');
    expect(block).toContain('yield-advisory-runs.ts" --check');
    expect(block).toMatch(/\$\? -eq 3/);
    expect(block).toContain('PUSH_QUEUE_OK');
    const src = readFileSync(join(ROOT, 'scripts/ci/yield-advisory-runs.ts'), 'utf8');
    expect(src).toMatch(/if \(check\) \{[\s\S]*?process\.exitCode = 3;\s*return;/);
  });
});
