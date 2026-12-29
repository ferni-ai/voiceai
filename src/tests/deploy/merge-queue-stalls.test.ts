/**
 * Two things stalled the merge queue on 2026-12-29:
 * - Orphaned queue runs (their group was rebuilt) held runners until the scheduled
 *   sweep, which often starts 10-30 minutes late. The sweep now also runs whenever
 *   the queue builds a group.
 * - A --depth=1 checkout fetch hung until Setup's 15-minute limit. A stalled fetch
 *   now aborts (git's low-speed limit) so actions/checkout retries it.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { triggers } from './workflow-jobs.js';

const WF = join(__dirname, '..', '..', '..', '.github', 'workflows');
const read = (f: string): string => readFileSync(join(WF, f), 'utf8');

describe('orphaned merge-queue runs are swept when the queue builds a group', () => {
  const sweep = read('cancel-orphan-queue-runs.yml');

  it('runs on merge_group as well as on its schedule', () => {
    expect(triggers('cancel-orphan-queue-runs.yml')).toEqual(
      expect.arrayContaining(['merge_group', 'schedule'])
    );
  });

  it('keeps the age floor, shorter on a queue build', () => {
    expect(sweep).toContain("MIN_AGE_MIN: ${{ github.event_name == 'merge_group' && '2' || '5' }}");
  });

  it('only sweeps on a queue build: yielding advisory PR runs stays on the schedule', () => {
    const yieldStep = sweep.slice(sweep.indexOf('- name: Yield advisory PR runs to main'));
    expect(yieldStep).toMatch(/^\s+if: github\.event_name != 'merge_group'/m);
  });

  it('never cancels a live group: the script only cancels runs whose queue ref is gone', () => {
    const script = readFileSync(
      join(__dirname, '..', '..', '..', 'scripts', 'ci', 'cancel-orphan-queue-runs.sh'),
      'utf8'
    );
    expect(script).toContain('event=merge_group');
    expect(script).toMatch(
      /grep -qxF "\$branch" <<<"\$before" \|\| grep -qxF "\$branch" <<<"\$after"/
    );
  });
});

describe('a stalled checkout fetch aborts so actions/checkout retries it', () => {
  it.each([
    'menu-e2e.yml',
    'data-layer-e2e.yml',
    'crisis-sweep.yml',
    'eval-gate.yml',
    'superhuman-frontier-eval.yml',
    'build.yml',
  ])('%s sets git low-speed limits for every step', (file) => {
    const wf = read(file);
    const env = wf.slice(wf.search(/^env:\n/m), wf.search(/^jobs:\n/m));
    expect(env).toContain("GIT_HTTP_LOW_SPEED_LIMIT: '1000'");
    expect(env).toContain("GIT_HTTP_LOW_SPEED_TIME: '60'");
  });
});

describe('ci.yml limits each checkout fetch without reaching the gate files guard', () => {
  const wf = read('ci.yml');
  const jobs = wf.split(/^(?= {2}[A-Za-z0-9_-]+:\s*$)/m);

  it('keeps git env out of workflow-level env', () => {
    const env = wf.slice(wf.search(/^env:\n/m), wf.search(/^jobs:\n/m));
    expect(env).not.toMatch(/GIT_/);
  });

  it('sets the low-speed limits on every checkout outside the guard job', () => {
    const checkouts = jobs
      .filter((job) => !job.includes('- name: Gate files guard'))
      .flatMap((job) => job.split(/^(?=\s+- )/m))
      .filter((step) => step.includes('uses: actions/checkout@'));
    expect(checkouts.length).toBeGreaterThan(5);
    for (const step of checkouts) {
      expect(step).toContain("GIT_HTTP_LOW_SPEED_LIMIT: '1000'");
      expect(step).toContain("GIT_HTTP_LOW_SPEED_TIME: '60'");
    }
  });
});
