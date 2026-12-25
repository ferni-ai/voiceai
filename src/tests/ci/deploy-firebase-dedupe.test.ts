/**
 * deploy-firebase.yml's workflow_run dedupe: a green push run counts as "already
 * deployed" only if one of its Firebase deploy steps succeeded. On 2026-12-22 a push
 * run skipped Deploy App (not queue-tested) and still ended green; on 2026-12-24 a
 * push run's Deploy App job was green but its forward-only guard skipped every deploy
 * step. Both times the workflow_run that should have deployed skipped the app too.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const ROOT = join(__dirname, '..', '..', '..');
const workflow = parse(
  readFileSync(join(ROOT, '.github/workflows/deploy-firebase.yml'), 'utf8')
) as {
  jobs: Record<
    string,
    { name?: string; steps?: Array<{ id?: string; name?: string; run?: string }> }
  >;
};
const script = workflow.jobs.gate?.steps?.find((s) => s.id === 'dedupe')?.run ?? '';
const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

interface Step {
  name: string;
  conclusion: string;
}
interface Job {
  name: string;
  conclusion: string;
  steps?: Step[];
}

const APP_STEP = 'Deploy to Firebase (johnb-app / app.ferni.ai)';
const LANDING_STEP = 'Deploy landing to Firebase';
const guard = (c: string): Step => ({ name: 'Forward-only guard', conclusion: c });

/** Runs the dedupe step against a fake gh; returns its already_deployed output. */
function dedupe(pushRuns: Array<{ id: number; jobs: Job[] }>): string {
  const dir = mkdtempSync(join(tmpdir(), 'dedupe-'));
  dirs.push(dir);
  const runs = { workflow_runs: pushRuns.map((r) => ({ id: r.id, conclusion: 'success' })) };
  writeFileSync(join(dir, 'runs.json'), JSON.stringify(runs));
  for (const r of pushRuns)
    writeFileSync(join(dir, `${r.id}.json`), JSON.stringify({ jobs: r.jobs }));
  // Honours --jq like the real gh, so main's old step runs as it would in CI.
  const gh = `#!/usr/bin/env bash
case "$2" in
  */workflows/*) f="${dir}/runs.json" ;;
  */runs/*/jobs*) id=\${2#*/runs/}; f="${dir}/\${id%%/*}.json" ;;
esac
if [ "$3" = "--jq" ]; then jq -r "$4" "$f"; else cat "$f"; fi
`;
  writeFileSync(join(dir, 'gh'), gh);
  chmodSync(join(dir, 'gh'), 0o755);
  const out = join(dir, 'out');
  writeFileSync(out, '');
  const res = spawnSync('bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', script], {
    env: {
      PATH: `${dir}:/usr/bin:/bin`,
      GITHUB_REPOSITORY: 'o/r',
      GITHUB_OUTPUT: out,
      SHA: 'b'.repeat(40),
    },
    encoding: 'utf8',
  });
  expect(res.status, res.stdout + res.stderr).toBe(0);
  return /already_deployed=(\w+)/.exec(readFileSync(out, 'utf8'))?.[1] ?? '';
}

const gate: Job = { name: 'Gate & Change Detection', conclusion: 'success' };

describe('deploy-firebase.yml workflow_run dedupe', () => {
  it('names the deploy jobs it looks for', () => {
    expect(workflow.jobs['deploy-app']?.name).toBe('Deploy App');
    expect(workflow.jobs['deploy-landing']?.name).toBe('Deploy Landing');
    expect(script).toContain('"Deploy App"');
    expect(script).toContain('"Deploy Landing"');
    const stepNames = (job: string) => (workflow.jobs[job]?.steps ?? []).map((s) => s.name);
    expect(stepNames('deploy-app')).toContain(APP_STEP);
    expect(stepNames('deploy-landing')).toContain(LANDING_STEP);
    expect(script).toContain(`"${APP_STEP}"`);
    expect(script).toContain(`"${LANDING_STEP}"`);
  });

  it("deploys when the push run's Deploy App was green but the guard skipped its deploy steps (2026-12-24)", () => {
    const putOff = [
      gate,
      {
        name: 'Deploy App',
        conclusion: 'success',
        steps: [guard('success'), { name: APP_STEP, conclusion: 'skipped' }],
      },
      { name: 'Deploy Landing', conclusion: 'skipped' },
    ];
    expect(dedupe([{ id: 1, jobs: putOff }])).toBe('false');
  });

  it('skips when a push run really deployed the landing page', () => {
    const landed = [
      gate,
      { name: 'Deploy App', conclusion: 'skipped' },
      {
        name: 'Deploy Landing',
        conclusion: 'success',
        steps: [guard('success'), { name: LANDING_STEP, conclusion: 'success' }],
      },
    ];
    expect(dedupe([{ id: 1, jobs: landed }])).toBe('true');
  });

  it('deploys when the green push run skipped both deploy jobs (00ab541b, 2026-12-22)', () => {
    const skipped = [
      gate,
      { name: 'Deploy App', conclusion: 'skipped' },
      { name: 'Deploy Landing', conclusion: 'skipped' },
    ];
    expect(dedupe([{ id: 1, jobs: skipped }])).toBe('false');
  });

  it('skips when a push run really deployed the app', () => {
    const deployed = [
      gate,
      {
        name: 'Deploy App',
        conclusion: 'success',
        steps: [guard('success'), { name: APP_STEP, conclusion: 'success' }],
      },
      { name: 'Deploy Landing', conclusion: 'skipped' },
    ];
    expect(
      dedupe([
        { id: 1, jobs: [gate] },
        { id: 2, jobs: deployed },
      ])
    ).toBe('true');
  });

  it('deploys when there is no push run', () => {
    expect(dedupe([])).toBe('false');
  });
});
