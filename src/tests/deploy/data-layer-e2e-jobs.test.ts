/**
 * data-layer-e2e.yml runs two optional jobs (Entity Resolver Emulator, Data Layer
 * Unit Tests) on pull requests unless the repository variable OPTIONAL_CI is
 * 'off', and always on the nightly schedule. An unset repository variable reads as
 * '' on GitHub, so a repo that never set OPTIONAL_CI runs them. This pins both
 * directions of that condition against the workflow-jobs simulation, which must
 * read `vars.X` the way GitHub does (#3378's queue group failed when it could not).
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadPolicy, POLICY_PATH } from '../../../scripts/ci/autonomy-lanes.js';
import { crisisLaneInclude } from '../../../scripts/ci/crisis-lane-include.js';
import { type Event, jobs, running } from './workflow-jobs.js';

const WORKFLOW = 'data-layer-e2e.yml';
const OPTIONAL = ['entity-resolver-emulator', 'unit-tests'];
const OPTIONAL_CI_OFF = { 'vars.OPTIONAL_CI': 'off' };

/** The optional jobs that run for the event. */
function optionalRunning(event: Event, outputs: Record<string, string> = {}): string[] {
  const ran = running(WORKFLOW, event, outputs);
  return OPTIONAL.filter((id) => ran.has(id));
}

describe('data-layer-e2e optional jobs and vars.OPTIONAL_CI', () => {
  it('reads both optional jobs, each gated on vars.OPTIONAL_CI (guards against reading the wrong file)', () => {
    const conds = jobs(WORKFLOW).filter((j) => OPTIONAL.includes(j.id));
    expect(conds.map((j) => j.id)).toEqual(OPTIONAL);
    for (const j of conds) expect(j.if).toContain("vars.OPTIONAL_CI != 'off'");
  });

  it('on a pull request with OPTIONAL_CI unset runs them (unset reads as empty)', () => {
    expect(optionalRunning('pull_request')).toEqual(OPTIONAL);
  });

  it("on a pull request with OPTIONAL_CI 'off' skips them (the override is live)", () => {
    expect(optionalRunning('pull_request', OPTIONAL_CI_OFF)).toEqual([]);
  });

  it("on the nightly schedule runs them even with OPTIONAL_CI 'off'", () => {
    expect(optionalRunning('schedule', OPTIONAL_CI_OFF)).toEqual(OPTIONAL);
  });
});

const ROOT = join(__dirname, '..', '..', '..');
const YML = readFileSync(join(ROOT, '.github/workflows', WORKFLOW), 'utf8');
const NO_CHANGE = {
  'needs.changes.outputs.data_layer': 'false',
  'needs.changes.outputs.crisis': 'false',
};

/** The `changes` job's include regexes, one per line. */
function changeFilter(): RegExp[] {
  const block = /include: \|-\n((?: {12}\S.*\n)+)/.exec(YML)?.[1] ?? '';
  return block
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => new RegExp(l));
}

/** Runs the gate job's Verdict script with the given needs results; returns its exit code. */
function gate(env: Record<string, string>): number {
  const script = /- name: Verdict\n(?: {8}.*\n)*? {8}run: \|\n((?: {10}.*\n)+)/.exec(YML)?.[1];
  if (!script) throw new Error('gate Verdict script not found');
  try {
    execFileSync('bash', ['-c', script.replace(/^ {10}/gm, '')], {
      env: { PATH: process.env.PATH, ...env },
      stdio: 'ignore',
    });
    return 0;
  } catch (e) {
    return (e as { status: number }).status;
  }
}

describe('Emulator Tests on pull requests follow the data-layer change filter', () => {
  it('a pull request that changes nothing the filter lists skips it', () => {
    expect(running(WORKFLOW, 'pull_request', NO_CHANGE).has('emulator-tests')).toBe(false);
  });

  it('a pull request that changes a listed path runs it', () => {
    const listed = { ...NO_CHANGE, 'needs.changes.outputs.data_layer': 'true' };
    expect(running(WORKFLOW, 'pull_request', listed).has('emulator-tests')).toBe(true);
  });

  it('a pull request that changes only a crisis-lane path runs it', () => {
    const crisis = { ...NO_CHANGE, 'needs.changes.outputs.crisis': 'true' };
    expect(running(WORKFLOW, 'pull_request', crisis).has('emulator-tests')).toBe(true);
  });

  it('the crisis filter reads the crisis lane from autonomy-policy.json, not a copied list', () => {
    expect(YML).toContain(
      'if include=$(node --experimental-strip-types scripts/ci/crisis-lane-include.ts) && [ -n "$include" ]; then'
    );
    expect(YML).toContain('include: ${{ steps.crisis-paths.outputs.include }}');
    expect(YML).toContain('crisis: ${{ steps.crisis.outputs.matched }}');
  });

  it('fails closed: a missing policy, a node failure or empty output each match every path', () => {
    expect(crisisLaneInclude(join(ROOT, 'no-such-policy.json'))).toBe('.');
    const step =
      /- name: Which paths are in the crisis lane\?\n(?: {8}.*\n)*? {8}run: \|\n((?: {10}.*\n)+)/.exec(
        YML
      )?.[1];
    if (!step) throw new Error('crisis-paths step not found');
    const dir = mkdtempSync(join(tmpdir(), 'crisis-paths-'));
    try {
      // A stand-in `node`: exits 1, or prints nothing. pr-changes then greps the PR's files with the include.
      for (const [name, fake] of [
        ['exit 1', 'echo "^x$"; exit 1'],
        ['empty output', 'exit 0'],
      ]) {
        writeFileSync(join(dir, 'node'), `#!/bin/sh\n${fake}\n`, { mode: 0o755 });
        const out = join(dir, 'out');
        writeFileSync(out, '');
        execFileSync('bash', ['-c', step.replace(/^ {10}/gm, '')], {
          env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_OUTPUT: out },
          stdio: 'ignore',
        });
        const include = /^include=(.*)$/m.exec(readFileSync(out, 'utf8'))?.[1];
        expect(include, name).toBe('.');
        // pr-changes' match: any changed file, crisis-lane or not, sets matched=true.
        expect(
          execFileSync('grep', ['-E', '--', include ?? ''], {
            input: 'docs/readme.md\n',
          }).toString(),
          name
        ).toBe('docs/readme.md\n');
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('every crisis-lane path matches the crisis filter, and some miss the data-layer list', () => {
    const include = new RegExp(crisisLaneInclude());
    const lane = loadPolicy(POLICY_PATH).lanes.crisis.paths.filter((p) => !p.startsWith('!'));
    expect(lane.length).toBeGreaterThan(20);
    const samples = lane.map((g) => g.replace(/\*\*/g, 'x').replace(/\*/g, 'crisis'));
    expect(samples.filter((f) => !include.test(f))).toEqual([]);
    const filter = changeFilter();
    expect(samples.filter((f) => !filter.some((r) => r.test(f))).length).toBeGreaterThan(0);
  });

  it.each(['merge_group', 'schedule'] as const)('%s runs it whatever the filter says', (event) => {
    expect(running(WORKFLOW, event, NO_CHANGE).has('emulator-tests')).toBe(true);
  });

  it('the filter matches every tracked emulator test, its config, the rules, the indexes and src/memory', () => {
    const tracked = execFileSync(
      'git',
      ['ls-files', '-z', '*.emulator.test.ts', '*.emulator.test.mjs'],
      {
        cwd: ROOT,
        encoding: 'utf8',
        maxBuffer: 1 << 28,
      }
    )
      .split('\0')
      .filter(Boolean);
    expect(tracked.length).toBeGreaterThan(50);
    const filter = changeFilter();
    const files = [
      ...tracked,
      'vitest.config.emulator.ts',
      'firestore.rules',
      'firestore.indexes.json',
      'src/memory/x.ts',
    ];
    expect(files.filter((f) => !filter.some((r) => r.test(f)))).toEqual([]);
  });

  it('the gate passes a pull request that skipped both for no change, and nothing else that skipped', () => {
    const skipped = {
      CHANGES: 'success',
      DATA_LAYER: 'false',
      CRISIS: 'false',
      FIRESTORE_E2E: 'skipped',
      EMULATOR_TESTS: 'skipped',
    };
    expect(gate({ ...skipped, EVENT: 'pull_request' })).toBe(0);
    expect(gate({ ...skipped, EVENT: 'merge_group' })).toBe(1);
    expect(gate({ ...skipped, EVENT: 'pull_request', DATA_LAYER: 'true' })).toBe(1);
    expect(gate({ ...skipped, EVENT: 'pull_request', CHANGES: 'failure' })).toBe(1);
    expect(gate({ ...skipped, EVENT: 'pull_request', CRISIS: 'true' })).toBe(1);
    expect(
      gate({ ...skipped, EVENT: 'pull_request', CRISIS: 'true', EMULATOR_TESTS: 'success' })
    ).toBe(0);
    expect(gate({ ...skipped, EVENT: 'merge_group', EMULATOR_TESTS: 'success' })).toBe(0);
    expect(
      gate({
        ...skipped,
        EVENT: 'pull_request',
        DATA_LAYER: 'true',
        EMULATOR_TESTS: 'success',
        FIRESTORE_E2E: 'success',
      })
    ).toBe(0);
  });
});
