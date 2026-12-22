/**
 * Unit tests that read the repository as text, which a pull request always runs.
 *
 * A pull request runs only the unit tests whose imports reach a changed file
 * (`vitest --changed`, ci.yml). A test that walks the tree (readdirSync, a glob,
 * `git ls-files`) and checks what it finds has no import edge to the files it
 * guards, so `--changed` skips it and a PR that breaks it first fails in the merge
 * queue's full run. There it fails every group built on top of it: #5743 added a
 * Node import chain to the Firebase client SDK, passed its PR's Unit Tests, and
 * from 2026-12-21 19:56Z to 12-22 08:46Z failed 14 merge groups on
 * node-code-no-firebase-client.test.ts, ejecting the innocent PRs queued behind it.
 *
 * A test counts when its source both enumerates files and reaches past its own
 * folder. scripts/ci/ and src/__tests__/decisions/ are left out: ci.yml already runs
 * both on every PR. About 115 files.
 *
 * Usage: node --experimental-strip-types scripts/ci/repo-scanner-tests.ts [--run]
 *   prints the files, or with --run hands them to vitest (unit config).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** Lists, walks or globs files. */
const ENUMERATES = /readdirSync|globSync|readdir\(|ls-files|'git'|walk[A-Za-z]*\(/;
/**
 * Reaches past the test's own folder, not just a fixture beside it: the repo root
 * (cwd, ROOT, `../../..`, git), a parent of the test's folder (`join(__dirname, '..', …)`,
 * `join(__dirname, '../..')`, `new URL('../bundles', import.meta.url)`, a SRC constant), or
 * a top-level folder named as a cwd-relative value (`walk('src')`, `['src/services/safety']`).
 * A relative import or `vi.mock('../../x')` alone doesn't count: it is an import edge.
 */
const REACHES_ROOT = new RegExp(
  [
    String.raw`process\.cwd\(\)|repoRoot|REPO_ROOT|\bROOT\b|\.\.\/\.\.\/\.\.|ls-files|rev-parse`,
    String.raw`,\s*['"\x60]\.\.(?:['"\x60]|\/)`,
    String.raw`new URL\(\s*['"\x60]\.\.\/`,
    String.raw`\bSRC(?:_ROOT|_DIR)?\b`,
    String.raw`[(\[,=]\s*['"\x60](?:src|scripts|apps|packages|\.github|e2e|design-system)(?:\/|['"\x60])`,
  ].join('|')
);
/** Unit test files (vitest.config.unit.ts includes). */
const UNIT_TEST =
  /^(src\/.*__tests__\/.*\.test\.ts|scripts\/.*__tests__\/.*\.test\.(ts|mjs)|scripts\/.*\.test\.mjs)$/;
/** What vitest.config.unit.ts excludes from those; vitest would drop them anyway. */
const UNIT_EXCLUDED = /\.(emulator|integration)\.test\.|\/e2e\/|^src\/tests\/(?!voice-eval\/)/;
/** Run on every PR by their own ci.yml steps already. */
const ALREADY_RUN = /^(scripts\/ci\/|src\/__tests__\/decisions\/)/;
/** The voice and crisis eval harness tests stay with the eval lanes, not this pick. */
const EVAL_HARNESS = /^scripts\/(voice|crisis)-eval\//;

/** Does this test source read the repository as text? */
export function isRepoScanner(source: string): boolean {
  return ENUMERATES.test(source) && REACHES_ROOT.test(source);
}

/** The repo-scanning unit test files among `paths`, read through `read`. */
export function repoScannerTests(paths: string[], read: (path: string) => string): string[] {
  return paths
    .filter(
      (p) =>
        UNIT_TEST.test(p) && !UNIT_EXCLUDED.test(p) && !ALREADY_RUN.test(p) && !EVAL_HARNESS.test(p)
    )
    .filter((p) => isRepoScanner(read(p)))
    .sort();
}

function main(): void {
  const tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);
  const files = repoScannerTests(tracked, (p) => readFileSync(p, 'utf8'));
  if (!process.argv.includes('--run')) {
    process.stdout.write(files.map((f) => `${f}\n`).join(''));
    return;
  }
  if (files.length === 0) throw new Error('found no repo-scanning unit tests; the heuristic broke');
  console.log(`Running ${files.length} repo-scanning unit test files`);
  const run = spawnSync(
    'pnpm',
    ['exec', 'vitest', 'run', '--config', 'vitest.config.unit.ts', ...files],
    {
      stdio: 'inherit',
    }
  );
  process.exit(run.status ?? 1);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
