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

  it('picks the Firebase client guard that #5743 broke only in the merge queue', () => {
    const path = 'src/utils/__tests__/node-code-no-firebase-client.test.ts';
    expect(repoScannerTests([path], (p) => readFileSync(join(ROOT, p), 'utf8'))).toEqual([path]);
  });

  it('picks walkers whose root is SRC, a parent two up, or a cwd-relative source folder', () => {
    // The verifier's misses (2026-12-22): each walks source as text, none uses ROOT.
    const paths = [
      'src/services/safety/__tests__/crisis-guided-line-floor.test.ts',
      'src/api/__tests__/typed-crisis-guidance-last.test.ts',
      'src/api/__tests__/auth-guards-awaited.test.ts',
    ];
    expect(repoScannerTests(paths, (p) => readFileSync(join(ROOT, p), 'utf8'))).toEqual(
      [...paths].sort()
    );
  });

  it('leaves out what the unit config excludes', () => {
    const scanner = 'readdirSync(ROOT)';
    const paths = [
      'src/a/__tests__/x.emulator.test.ts',
      'src/a/__tests__/y.integration.test.ts',
      'src/tests/__tests__/z.test.ts',
    ];
    expect(repoScannerTests(paths, () => scanner)).toEqual([]);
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
});
