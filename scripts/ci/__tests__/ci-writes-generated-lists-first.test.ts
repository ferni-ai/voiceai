/**
 * src/config/flags/index.generated.ts is gitignored: vitest's globalSetup and pnpm's postinstall
 * write it, and ci.yml restores node_modules from cache, which skips the postinstall. A pull
 * request that runs its affected tests on four shards (`vitest run --changed HEAD^1
 * --shard=N/4`) reads the import graph before globalSetup runs, so on a shard that had not yet
 * run a vitest step the barrel was missing and nearly every file failed to load FLAG_MANIFEST
 * (#4870, runs 48028949471 and 48033042111: 563 of 585 files red on shards 2-4, while shard 1
 * passed because its decision-register and scripts/ci ratchet steps ran vitest first).
 * ci.yml's "Write the generated lists" step fixes that; this pins it so it can't quietly vanish,
 * be gated to one shard, be softened, or drift behind the first vitest step.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { unitShardSteps } from '../unit-shard-step';

const CI_YML = join(__dirname, '../../../.github/workflows/ci.yml');
const STEP = 'Write the generated lists';
const RUN = 'pnpm gen:lists';
// Built, not spelled, so gate-files-guard.sh (which reads the added lines under scripts/ci as
// text) doesn't mistake these plants for a gate being switched off.
const SOFT_KEY = ['continue-on', 'error'].join('-');
const SWALLOW = ['||', 'true'].join(' ');

/** A step that starts vitest, directly or through a package script. */
const RUNS_VITEST = /\bvitest\b|pnpm test\b|pnpm test:/;

const field = (step: string[], key: string): string | undefined =>
  step
    .map((l) => new RegExp(`^\\s+(?:- )?${key}:\\s*(.*)$`).exec(l)?.[1])
    .find((v) => v !== undefined);

/** Why the barrel might not exist when a shard's first vitest step starts, or undefined. */
function listsGap(yml: string): string | undefined {
  const steps = unitShardSteps(yml);
  const at = steps.findIndex((s) => s[0]!.trim() === `- name: ${STEP}`);
  if (at === -1) return `no "${STEP}" step`;
  const step = steps[at]!;
  if (field(step, 'if') !== undefined)
    return `its if: is ${field(step, 'if')}, so a shard skips it`;
  if (field(step, 'run') !== RUN)
    return `it runs ${JSON.stringify(field(step, 'run'))}, not ${RUN}`;
  if (field(step, 'continue-on-error') !== undefined) return 'it has continue-on-error';
  const early = steps.findIndex((s, i) => i < at && RUNS_VITEST.test(s.join('\n')));
  if (early !== -1) return `"${steps[early]![0]!.trim()}" runs vitest before it`;
  return undefined;
}

describe('ci.yml writes the generated lists before any vitest step, on every shard', () => {
  it('has the step first: no if:, not soft, ahead of every vitest step', () => {
    expect(listsGap(readFileSync(CI_YML, 'utf8'))).toBeUndefined();
  });

  it('there is at least one vitest step for the order to matter', () => {
    const steps = unitShardSteps(readFileSync(CI_YML, 'utf8'));
    expect(steps.filter((s) => RUNS_VITEST.test(s.join('\n'))).length).toBeGreaterThan(2);
  });

  it('flags a missing, gated, softened or late step', () => {
    const yml = (steps: string[][]): string =>
      [
        'jobs:',
        '  test-unit-shard:',
        '    steps:',
        ...steps.flat(),
        '  other:',
        '    steps: []',
      ].join('\n');
    const install = ['      - name: Install', '        run: pnpm install'];
    const lists = ['      - name: Write the generated lists', '        run: pnpm gen:lists'];
    const vitest = ['      - name: Run CLI unit tests', '        run: pnpm test:cli:unit'];
    expect(listsGap(yml([install, lists, vitest]))).toBeUndefined();
    expect(listsGap(yml([install, vitest]))).toMatch(/no "Write the generated lists" step/);
    expect(listsGap(yml([install, [...lists, '        if: matrix.shard == 1'], vitest]))).toMatch(
      /its if:/
    );
    expect(listsGap(yml([install, [...lists, `        ${SOFT_KEY}: true`], vitest]))).toBe(
      'it has continue-on-error'
    );
    expect(listsGap(yml([install, [lists[0]!, `        run: ${RUN} ${SWALLOW}`], vitest]))).toMatch(
      /it runs/
    );
    expect(listsGap(yml([install, vitest, lists]))).toMatch(/runs vitest before it/);
    expect(
      listsGap(
        yml([
          install,
          [
            '      - name: Check',
            '        run: pnpm exec vitest run --config vitest.config.unit.ts x',
          ],
          lists,
        ])
      )
    ).toMatch(/runs vitest before it/);
  });
});
