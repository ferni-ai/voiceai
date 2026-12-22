/**
 * yield-advisory-runs.ts cancels only advisory pull-request runs, and only when a main
 * push or merge-queue job has waited for a runner.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ADVISORY, advisoryRuns, isProtected, longestWait, type Run } from '../yield-advisory-runs';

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
      run('AI Automation Suite', 'push', 'main'),
      run('CI', 'pull_request'),
      run('Lead Verified', 'pull_request'),
      run('Possible duplicates', 'schedule', 'main'),
    ];
    expect(advisoryRuns(runs).map((r) => `${r.name}/${r.event}`)).toEqual([
      'Possible duplicates/pull_request',
      'AI Automation Suite/pull_request',
    ]);
  });

  it('lists no workflow whose check main requires', () => {
    // Required contexts from branch protection and the queue ruleset (2026-12-22).
    const required = [
      'Frontend Quality',
      'Build & Test',
      'Security Scan',
      'Menu E2E',
      'Lint & Type Check',
      'Quality Gates (Blocking)',
      'Unit Tests',
      'Deploy & CI Config Tests',
      'Lead Verified',
      'Overlay Gallery (visual + contrast)',
      'Integration Tests (1/3)',
      'Integration Tests (2/3)',
      'Integration Tests (3/3)',
    ];
    for (const name of ADVISORY) {
      const file = name === 'Possible duplicates' ? 'semantic-duplicates.yml' : 'ai-automation.yml';
      const yml = readFileSync(join(ROOT, '.github/workflows', file), 'utf8');
      expect(yml).toContain(`name: ${name}`);
      expect(yml).not.toContain('merge_group');
      for (const check of required)
        expect(yml).not.toMatch(
          new RegExp(`^\\s+name: ${check.replace(/[()&]/g, '\\$&')}\\s*$`, 'm')
        );
    }
  });

  it('runs in the 10-minute sweep, after the orphan cancel', () => {
    const yml = readFileSync(join(ROOT, '.github/workflows/cancel-orphan-queue-runs.yml'), 'utf8');
    expect(yml).toContain('node --experimental-strip-types scripts/ci/yield-advisory-runs.ts');
    expect(yml.indexOf('yield-advisory-runs.ts')).toBeGreaterThan(
      yml.indexOf('cancel-orphan-queue-runs.sh')
    );
  });
});
