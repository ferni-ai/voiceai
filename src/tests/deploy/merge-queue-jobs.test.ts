/**
 * The merge queue builds up to 4 groups at once (max_entries_to_build in
 * ruleset 24473177; up to 8 entries merge together) and each group's checks
 * have 90 minutes. Jobs that no required check needs competed with the
 * required ones for runners on every group (a macOS iOS build among them), so
 * they run on the push to main instead, and a failed push run opens a main-red
 * issue (nightly-health.yml). This checks, by simulating merge_group and push:
 * - every required check still comes from the same job, and nothing that job
 *   needs is skipped in the queue;
 * - no job skipped in the queue reports a required check name (a skipped job
 *   reports success, so a required check from one would pass unrun);
 * - the moved jobs skip in the queue and still run on the push to main.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allNeeds, jobs, running, triggers, workflows } from './workflow-jobs.js';

/**
 * Branch protection's required contexts, from
 * `gh api repos/ferni-ai/voiceai/branches/main/protection/required_status_checks`
 * on 2026-10-19 (the only ruleset, 24473177, holds just the merge_queue rule).
 * Update this map when branch protection changes.
 */
const REQUIRED: Record<string, string> = {
  'Lint & Type Check': 'ci.yml#lint',
  'Frontend Quality': 'ci.yml#frontend-quality',
  'Unit Tests': 'ci.yml#test-unit',
  'Build & Test': 'build.yml#build',
  'Quality Gates (Blocking)': 'ci.yml#quality-gates',
  'Security Scan': 'ci.yml#security',
  'Integration Tests (1/3)': 'ci.yml#test-integration',
  'Integration Tests (2/3)': 'ci.yml#test-integration',
  'Integration Tests (3/3)': 'ci.yml#test-integration',
  'Menu E2E': 'menu-e2e.yml#gate',
};

/** Jobs no required check needs: skipped in the merge queue, run on the push to main. */
const POST_MERGE = [
  'ci.yml#test-agi-features',
  'ci.yml#build',
  'build-apps.yml#build-ios',
  'build-apps.yml#audit-ipad',
];

const queued = workflows().filter((w) => triggers(w).includes('merge_group'));
const all = queued.flatMap((w) => jobs(w));
const key = (w: string, id: string): string => `${w}#${id}`;
const inQueue = new Set(
  queued.flatMap((w) => [...running(w, 'merge_group')].map((id) => key(w, id)))
);
const onPush = (k: string): boolean => {
  const [w, id] = k.split('#');
  return running(w, 'push').has(id);
};

describe('the merge queue runs the required checks and only those', () => {
  it('reads the workflows (guards against an empty check)', () => {
    expect(queued).toEqual(expect.arrayContaining(['ci.yml', 'build.yml', 'menu-e2e.yml']));
    expect(all.length).toBeGreaterThan(20);
    expect(inQueue.size).toBeGreaterThan(8);
  });

  it('reads an expression-built matrix (the unit shards) as every value it can pick', () => {
    const shard = all.find((j) => j.workflow === 'ci.yml' && j.id === 'test-unit-shard');
    expect(shard?.checks).toEqual([
      'Unit Tests (1/8)',
      'Unit Tests (2/8)',
      'Unit Tests (3/8)',
      'Unit Tests (4/8)',
      'Unit Tests (5/8)',
      'Unit Tests (6/8)',
      'Unit Tests (7/8)',
      'Unit Tests (8/8)',
    ]);
  });

  it.each(Object.entries(REQUIRED))('%s comes from %s, which runs in the queue', (check, from) => {
    const producers = all.filter((j) => j.checks.includes(check)).map((j) => key(j.workflow, j.id));
    expect(producers).toEqual([from]);
    expect(inQueue.has(from)).toBe(true);
    const [w, id] = from.split('#');
    for (const need of allNeeds(w, id)) expect(inQueue.has(key(w, need))).toBe(true);
  });

  it('no job skipped in the queue reports a required check name', () => {
    const skipped = all.filter((j) => !inQueue.has(key(j.workflow, j.id)));
    expect(skipped.length).toBeGreaterThanOrEqual(POST_MERGE.length);
    expect(skipped.flatMap((j) => j.checks).filter((c) => c in REQUIRED)).toEqual([]);
  });

  it.each(POST_MERGE)('%s skips in the queue', (k) => {
    expect(all.map((j) => key(j.workflow, j.id))).toContain(k);
    expect(inQueue.has(k)).toBe(false);
  });

  it.each(POST_MERGE)('%s runs on the push to main', (k) => {
    expect(onPush(k)).toBe(true);
  });

  // The usual push to main follows a queue merge: queue-tested finds the queue run
  // for the same tree and setup reports node 'false', which skips the required
  // Node suite. The moved jobs must not ride on that output, or they never run.
  describe('after a queue merge (setup.outputs.node is false on the push)', () => {
    // setup's outputs on that push: queue-tested turns both 'false'
    const queueTested = running('ci.yml', 'push', {
      'needs.setup.outputs.node': 'false',
      'needs.setup.outputs.voice-eval': 'false',
    });
    const moved = POST_MERGE.filter((k) => k.startsWith('ci.yml#')).map((k) => k.split('#')[1]);

    it('the required Node suite does skip (the simulation is live)', () => {
      expect(queueTested.has('lint')).toBe(false);
      expect(queueTested.has('test-unit')).toBe(false);
    });

    it.each(moved)('ci.yml#%s still runs', (id) => {
      expect(queueTested.has(id)).toBe(true);
    });
  });

  it.each(POST_MERGE.filter((k) => k.startsWith('ci.yml#')))('%s runs nightly', (k) => {
    expect(running('ci.yml', 'schedule').has(k.split('#')[1])).toBe(true);
  });

  it('a failed push run of each moved job’s workflow opens a main-red issue', () => {
    const health = readFileSync(
      join(__dirname, '..', '..', '..', '.github/workflows/nightly-health.yml'),
      'utf8'
    );
    for (const name of ['CI', 'Build Native Apps']) {
      expect(health).toContain(`      - ${name}\n`);
      expect(health).toMatch(new RegExp(`report-main:[\\s\\S]*"${name}"`));
    }
    expect(health).toMatch(/report-main:[\s\S]*workflow_run\.event == 'push'/);
  });
});

// The unit shard matrix, FULL_SUITE and AFFECTED_SHARDED are copies of one condition.
// If they drift, a full run can create one shard that runs --shard=1/4 and the Unit
// Tests gate passes on a quarter of the suite (the gate also checks the count at run
// time).
describe('the unit shards cover the whole suite on a full run', () => {
  const ci = readFileSync(join(__dirname, '..', '..', '..', '.github/workflows/ci.yml'), 'utf8');
  const matrix =
    /^ {8}shard: \$\{\{ fromJSON\(\((.+)\) && '\[([^\]]*)\]' \|\| '\[1\]'\) \}\}$/m.exec(ci);
  const full = /^ {6}FULL_SUITE: \$\{\{ (.+) \}\}$/m.exec(ci);
  const sharded = /^ {6}AFFECTED_SHARDED: \$\{\{ (.+) \}\}$/m.exec(ci);
  const setup = /^ {2}setup:\n([\s\S]*?)(?=^ {2}[\w-]+:\n)/m.exec(ci)?.[1] ?? '';

  it('builds the matrix from exactly the FULL_SUITE and AFFECTED_SHARDED conditions', () => {
    expect(matrix?.[1]).toBeTruthy();
    expect(full?.[1]).toBeTruthy();
    expect(sharded?.[1]).toBe("needs.setup.outputs.unit-affected-sharded == 'true'");
    expect(matrix?.[1]).toBe(`${full?.[1]} || ${sharded?.[1]}`);
  });

  // A PR whose diff hits a vitest forceRerunTriggers file runs the whole suite under
  // `--changed`; on one shard that timed out (#2508). Setup's answer must widen the
  // matrix, and only an explicit 'false' may narrow it (an empty output runs four).
  it('gives a PR four shards when setup says --changed will run the whole suite', () => {
    expect(full?.[1]).toBe(
      "github.event_name != 'pull_request' || contains(github.event.pull_request.labels.*.name, 'ci:full-tests') || needs.setup.outputs.unit-full-suite != 'false' || needs.setup.outputs.full-tests == 'true'"
    );
    expect(setup).toMatch(/^ {6}unit-full-suite: \$\{\{ steps\.unit-full\.outputs\.needed \}\}$/m);
    expect(setup).toMatch(
      /^ {8}id: unit-full\n(?: {8}.*\n)*? {8}run: node scripts\/ci\/unit-full-suite-needed\.mjs HEAD\^1 \|\| echo "needed=true" >> "\$GITHUB_OUTPUT"$/m
    );
  });

  // #2717 (crisis safety) went green on shard 1 alone; the label that widens it is
  // easy to forget and does not re-run CI once added. Setup's full-tests answers
  // from the PR's files (which paths count: src/tests/ci/merge-queue-scope.test.ts),
  // and from the crisis lane's paths, read from autonomy-policy.json at run time.
  it('gives a PR four shards when it touches crisis-safety or memory code, or any crisis-lane path', () => {
    expect(full?.[1]).toContain("needs.setup.outputs.full-tests == 'true'");
    expect(setup).toMatch(
      /^ {6}full-tests: \$\{\{ steps\.risky\.outputs\.matched == 'true' \|\| steps\.crisis-lane\.outputs\.matched == 'true' \}\}$/m
    );
    expect(setup).toMatch(
      /^ {8}id: risky\n {8}uses: \.\/\.github\/actions\/pr-changes\n {8}with:\n {10}include: '\^src\/.+'$/m
    );
    expect(setup).toMatch(
      /^ {8}id: crisis-lane\n(?: {8}if: .*\n)? {8}uses: \.\/\.github\/actions\/pr-changes\n {8}with:\n {10}include: \$\{\{ steps\.crisis-lane-paths\.outputs\.include \}\}$/m
    );
  });

  it('creates as many shards as each one divides the suite into, and the gate expects that many', () => {
    const shards = matrix?.[2].split(/,\s*/) ?? [];
    const runs = /--shard=\$\{\{ matrix\.shard \}\}\/(\d+)/.exec(ci)?.[1];
    const affectedRuns = /args\+=\("--shard=\$SHARD\/(\d+)"\)/.exec(ci)?.[1];
    const gate = /^ +true\/\* \| false\/true\) want=(\d+) ;;$/m.exec(ci)?.[1];
    const single = /^ +false\/false\) want=(\d+) ;;$/m.exec(ci)?.[1];
    expect(shards).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    expect(Number(runs)).toBe(shards.length);
    expect(Number(affectedRuns)).toBe(shards.length);
    expect(Number(gate)).toBe(shards.length);
    expect(Number(single)).toBe(1);
  });

  // `--changed HEAD^1` on a flag file selects ~1,500 test files; one shard timed out
  // on them (7 of 22 attempts, 2026-10-29). Setup counts the affected files and the
  // shards split a big set eight ways. Only an explicit 'true' splits it, so a PR that
  // runs the whole suite (no count taken) never reads a stale answer.
  it('splits a big affected set over the eight shards, counted by setup', () => {
    expect(setup).toMatch(
      /^ {6}unit-affected-sharded: \$\{\{ steps\.unit-affected\.outputs\.sharded \}\}$/m
    );
    expect(setup).toMatch(
      /^ {6}unit-affected-count: \$\{\{ steps\.unit-affected\.outputs\.count \}\}$/m
    );
    expect(setup).toMatch(
      /^ {8}id: unit-affected\n(?: {8}.*\n)*? {8}run: node scripts\/ci\/unit-affected-count\.mjs HEAD\^1 \|\| echo "sharded=true" >> "\$GITHUB_OUTPUT"$/m
    );
    // Not counted (and so not run) where the PR already runs the whole suite.
    const step = /^ {8}id: unit-affected\n((?: {8}.*\n)*)/m.exec(setup)?.[1] ?? '';
    expect(step).toContain("steps.unit-full.outputs.needed == 'false'");
    expect(step).toContain("steps.risky.outputs.matched != 'true'");
    expect(step).toContain("'ci:full-tests'");
    expect(sharded?.[1]).toBe("needs.setup.outputs.unit-affected-sharded == 'true'");
    // The affected run takes its shard only when sharded, and still runs `--changed`.
    expect(ci).toContain(
      'args=(--config vitest.config.unit.ts --changed HEAD^1 --passWithNoTests)'
    );
    expect(ci).toContain('if [ "$AFFECTED_SHARDED" = true ]; then args+=("--shard=$SHARD/8"); fi');
    expect(ci).toContain('pnpm exec vitest run "${args[@]}"');
  });

  // A cancelled or skipped required check counts as passed, so the gate must run
  // whatever the shards did and turn red unless every one succeeded.
  const gateJob = /^ {2}test-unit:\n([\s\S]*?)(?=^ {2}[\w-]+:\n)/m.exec(ci)?.[1] ?? '';

  it('the Unit Tests gate still runs when a shard or CLI check fails or is cancelled', () => {
    expect(gateJob).toMatch(/^ {4}needs: \[setup, test-unit-shard, cli-checks\]$/m);
    expect(gateJob).toMatch(/^ {4}if: always\(\) && /m);
  });

  it('the Unit Tests gate fails unless setup, every shard, and CLI checks succeeded', () => {
    expect(gateJob).toMatch(
      // `exit 1` inside this branch: no line between `then` and it may be the branch's `fi`.
      /if \[ "\$SETUP" != success \] \|\| \[ "\$SHARDS" != success \] \|\| \[ "\$CLI" != success \]; then\n(?:(?! *fi\n).*\n)*? +exit 1\n +fi\n/
    );
  });
});
