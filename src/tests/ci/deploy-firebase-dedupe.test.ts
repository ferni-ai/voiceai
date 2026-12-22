/**
 * deploy-firebase.yml's workflow_run dedupe: a green push run counts as "already
 * deployed" only if one of its deploy jobs succeeded. On 2026-12-22 a push run
 * skipped Deploy App (not queue-tested) and still ended green, so the workflow_run
 * that should have deployed 00ab541b skipped the app too.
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
  jobs: Record<string, { name?: string; steps?: { id?: string; run?: string }[] }>;
};
const script = workflow.jobs.gate?.steps?.find((s) => s.id === 'dedupe')?.run ?? '';
const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

type Job = { name: string; conclusion: string };

/** Runs the dedupe step against a fake gh; returns its already_deployed output. */
function dedupe(pushRuns: { id: number; jobs: Job[] }[]): string {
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
      { name: 'Deploy App', conclusion: 'success' },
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
