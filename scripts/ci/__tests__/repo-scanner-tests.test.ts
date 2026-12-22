/**
 * repo-scanner-tests.ts picks the unit tests that read the repo as text, and ci.yml runs
 * them on every pull request (`--changed` can't see their inputs).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isRepoScanner, repoScannerTests } from '../repo-scanner-tests';
import { unitShardStep } from '../unit-shard-step';

const ROOT = join(__dirname, '../../..');
const STEP = 'Run the repo-scanning unit tests';

describe('repo-scanning unit tests', () => {
  it('picks a test that walks git ls-files from the repo root', () => {
    const src =
      "const ROOT = join(__dirname, '../../..');\nexecFileSync('git', ['ls-files'], { cwd: ROOT });";
    expect(isRepoScanner(src)).toBe(true);
  });

  it('leaves out a test that only imports what it checks', () => {
    expect(isRepoScanner("import { add } from '../add';\nexpect(add(1, 2)).toBe(3);")).toBe(false);
  });

  it('leaves out a test that reads a fixture beside itself', () => {
    expect(isRepoScanner("readdirSync(join(__dirname, 'fixtures'))")).toBe(false);
  });

  it('keeps unit test paths only, and skips the folders ci.yml already runs', () => {
    const scanner = 'readdirSync(ROOT)';
    const files: Record<string, string> = {
      'src/a/__tests__/scan.test.ts': scanner,
      'src/a/__tests__/plain.test.ts': 'expect(1).toBe(1)',
      'src/a/scan.ts': scanner,
      'scripts/ci/__tests__/scan.test.ts': scanner,
      'src/__tests__/decisions/scan.test.ts': scanner,
      'scripts/x/__tests__/scan.test.mjs': scanner,
    };
    expect(repoScannerTests(Object.keys(files), (p) => files[p] ?? '')).toEqual([
      'scripts/x/__tests__/scan.test.mjs',
      'src/a/__tests__/scan.test.ts',
    ]);
  });

  it('leaves out the files vitest.config.unit.ts excludes', () => {
    const files = [
      'src/a/__tests__/scan.emulator.test.ts',
      'src/a/__tests__/scan.integration.test.ts',
      'src/e2e/__tests__/scan.test.ts',
      'src/tests/__tests__/scan.test.ts',
      'src/tests/voice-eval/__tests__/scan.test.ts',
    ];
    expect(repoScannerTests(files, () => 'readdirSync(ROOT)')).toEqual([
      'src/tests/voice-eval/__tests__/scan.test.ts',
    ]);
  });

  // One row per way a test names the tree it walks, each read from a real guard.
  it.each([
    [
      'the Firebase client guard #5743 broke in the merge queue',
      'src/utils/__tests__/node-code-no-firebase-client.test.ts',
    ],
    ["a SRC = join(__dirname, '..', '..') walk", 'src/api/__tests__/auth-guards-awaited.test.ts'],
    ["a join(__dirname, '../..') walk", 'src/utils/__tests__/firestore-ref-wrapping.test.ts'],
    [
      "a walk('src') from the working directory",
      'src/api/__tests__/typed-crisis-guidance-last.test.ts',
    ],
    [
      "a list of 'src/…' folders read from the working directory",
      'src/services/safety/__tests__/crisis-guided-line-floor.test.ts',
    ],
    [
      "a new URL('../bundles', import.meta.url) walk",
      'src/personas/__tests__/character-lines-you-dont-cross.test.ts',
    ],
    [
      "a join(dirname(…), '..', 'bundles') walk",
      'src/personas/__tests__/persona-canon-facts.test.ts',
    ],
  ])('picks %s', (_, path) => {
    expect(repoScannerTests([path], (p) => readFileSync(join(ROOT, p), 'utf8'))).toEqual([path]);
  });

  it.each([
    ["readdirSync(join(__dirname, '..', '..'))"],
    ["readdirSync(join(__dirname, '../..'))"],
    ["readdirSync(join(import.meta.dirname, '..'))"],
    ["readdirSync(fileURLToPath(new URL('../data', import.meta.url)))"],
    ['const SRC_DIR = here();\nreaddirSync(SRC_DIR)'],
    ["walk('src');"],
    ['const DIRS = [`scripts/ci`];\nDIRS.map((d) => readdirSync(d));'],
  ])('picks %j', (src) => {
    expect(isRepoScanner(src)).toBe(true);
  });

  it('leaves out the voice and crisis eval harness tests', () => {
    const files = [
      'scripts/voice-eval/__tests__/scan.test.mjs',
      'scripts/voice-eval/nightly/__tests__/scan.test.mjs',
      'scripts/crisis-eval/__tests__/scan.test.ts',
    ];
    expect(repoScannerTests(files, () => "readdirSync(join(__dirname, '..', '..'))")).toEqual([]);
  });

  it('a quoted top-level path counts only as a value, not as an import specifier', () => {
    const src = ["import x from 'src/a';", "readdirSync(join(__dirname, 'data'));"].join('\n');
    expect(isRepoScanner(src)).toBe(false);
  });

  it('leaves out relative imports of a parent folder: they are import edges', () => {
    const src = [
      "import { load } from '../../store';",
      "vi.mock('../../store');",
      "const mod = await import('../../store');",
      "readdirSync(join(__dirname, 'data'));",
    ].join('\n');
    expect(isRepoScanner(src)).toBe(false);
  });

  it('ci.yml runs them on every pull request, on shard 1, never soft', () => {
    const step = unitShardStep(readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8'), STEP);
    const field = (key: string): string | undefined =>
      step
        .map((l) => new RegExp(`^\\s+(?:- )?${key}:\\s*(.*)$`).exec(l)?.[1])
        .find((v) => v !== undefined);
    expect(field('if')).toBe("env.FULL_SUITE != 'true' && matrix.shard == 1");
    expect(field('run')).toBe(
      'node --experimental-strip-types scripts/ci/repo-scanner-tests.ts --run'
    );
    expect(field('continue-on-error')).toBeUndefined();
    expect(field('NODE_ENV')).toBe('test');
  });

  // The step is skipped when FULL_SUITE is true: then the full run covers every unit test.
  it('when FULL_SUITE is true, the full run takes every unit test file, unfiltered', () => {
    const step = unitShardStep(
      readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8'),
      'Run full unit test suite'
    ).join('\n');
    expect(step).toMatch(/if: env\.FULL_SUITE == 'true'\n/);
    expect(step).toContain(
      'args=(--config vitest.config.unit.ts --shard=${{ matrix.shard }}/8 --reporter='
    );
    expect(step).not.toMatch(/--changed|--project|--dir|\.test\.ts|-t /);
    expect(step).toMatch(/pnpm exec vitest run "\$\{args\[@\]\}"/);
  });
});
