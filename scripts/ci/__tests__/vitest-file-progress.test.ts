/**
 * The unit shards' file-progress reporter (#4724): each test file's start and end as it happens,
 * and the files still running, so a shard cancelled at its time limit names the file it hung on.
 * Fake clock and writer for the lines; one group drives the real vitest runner, so the hook
 * names are the ones vitest calls.
 */
import { spawnSync } from 'child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { afterAll, describe, expect, it } from 'vitest';
import type { TestModule } from 'vitest/node';
import FileProgressReporter, { OPEN_EVERY_MS } from '../vitest-file-progress.js';

const ROOT = '/work/app';
const mod = (rel: string, state = 'passed'): TestModule =>
  ({ moduleId: `${ROOT}/${rel}`, state: () => state }) as unknown as TestModule;

/** A reporter on a clock the row moves, its lines, and the one interval it asked for. */
function rig() {
  const lines: string[] = [];
  const clock = { at: 1_000 };
  const timers: Array<{ fn: () => void; ms: number; unrefs: number; stopped: boolean }> = [];
  const reporter = new FileProgressReporter({
    write: (line) => void lines.push(line),
    now: () => clock.at,
    every: (fn, ms) => {
      const timer = { fn, ms, unrefs: 0, stopped: false };
      timers.push(timer);
      return { unref: () => (timer.unrefs += 1) };
    },
    stop: () => timers.forEach((t) => (t.stopped = true)),
    root: ROOT,
  });
  return { reporter, lines, clock, timers };
}

describe('FileProgressReporter', () => {
  it('writes a start line when a file starts and an end line with its time and state', () => {
    const { reporter, lines, clock } = rig();
    reporter.onTestModuleStart(mod('src/a/__tests__/one.test.ts'));
    expect(lines).toEqual(['[file] start src/a/__tests__/one.test.ts']);
    clock.at += 2_500;
    reporter.onTestModuleEnd(mod('src/a/__tests__/one.test.ts', 'failed'));
    expect(lines.at(-1)).toBe('[file] end src/a/__tests__/one.test.ts 2500 ms failed');
  });

  it('lists every few minutes the files started and not ended, oldest first, and no ended one', () => {
    const { reporter, lines, clock, timers } = rig();
    reporter.onTestRunStart();
    expect(timers.map((t) => t.ms)).toEqual([OPEN_EVERY_MS]);
    reporter.onTestModuleStart(mod('src/slow.test.ts'));
    clock.at += 60_000;
    reporter.onTestModuleStart(mod('src/hung.test.ts'));
    reporter.onTestModuleStart(mod('src/done.test.ts'));
    reporter.onTestModuleEnd(mod('src/done.test.ts'));
    clock.at += 240_000;
    lines.length = 0;
    timers[0]!.fn();
    expect(lines).toEqual([
      '[file] still running src/slow.test.ts 300 s',
      '[file] still running src/hung.test.ts 240 s',
    ]);
  });

  it('never keeps a finished run alive: the interval is unref-ed, and stopped at run end', () => {
    const { reporter, timers } = rig();
    reporter.onTestRunStart();
    expect(timers[0]!.unrefs).toBe(1);
    expect(timers[0]!.stopped).toBe(false);
    reporter.onTestRunEnd();
    expect(timers[0]!.stopped).toBe(true);
  });

  it('names at run end a file that started and never ended', () => {
    const { reporter, lines, clock } = rig();
    reporter.onTestRunStart();
    reporter.onTestModuleStart(mod('src/hung.test.ts'));
    clock.at += 7_000;
    reporter.onTestRunEnd();
    expect(lines.at(-1)).toBe('[file] still running src/hung.test.ts 7 s');
  });
});

describe('the real vitest runner, on two tiny invented test files', () => {
  const NODE_MODULES = resolve(__dirname, '../../../node_modules');
  const REPORTER = resolve(__dirname, '../vitest-file-progress.ts');
  const dir = mkdtempSync(join(tmpdir(), 'file-progress-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('prints a start and an end line for each file, in the live output', () => {
    symlinkSync(NODE_MODULES, join(dir, 'node_modules'));
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}\n');
    writeFileSync(
      join(dir, 'vitest.config.mjs'),
      'export default { test: { include: ["src/*.test.mjs"] } };\n'
    );
    for (const name of ['first', 'second'])
      writeFileSync(
        join(dir, `src/${name}.test.mjs`),
        `import { it, expect } from 'vitest';\nit('${name} adds', () => expect(1 + 1).toBe(2));\n`
      );
    const run = spawnSync(
      process.execPath,
      [join(NODE_MODULES, 'vitest/vitest.mjs'), 'run', `--reporter=${REPORTER}`],
      { cwd: dir, encoding: 'utf8', env: { ...process.env, CI: 'true' }, timeout: 120_000 }
    );
    expect(run.status).toBe(0);
    for (const name of ['first', 'second']) {
      expect(run.stdout).toContain(`[file] start src/${name}.test.mjs`);
      expect(run.stdout).toMatch(
        new RegExp(`\\[file\\] end src/${name}\\.test\\.mjs \\d+ ms passed`)
      );
    }
    expect(run.stdout).not.toContain('still running');
  });
});
