/**
 * Preflight for the memory suites (#4649 part B): both napi bindings load in this checkout.
 * Install puts them there (scripts/ci/native-bindings.ts); without them 64 memory tests
 * fail with "Cannot find module '@ferni/perf-<platform>'", so this row names the cause.
 */
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('native bindings preflight', () => {
  it("node -e \"require('./apps/rust-perf'); require('./apps/rust-audio')\" exits 0", () => {
    const run = spawnSync(
      process.execPath,
      ['-e', "require('./apps/rust-perf'); require('./apps/rust-audio')"],
      { cwd: process.cwd(), encoding: 'utf8' }
    );
    // The loader's error line (e.g. Cannot find module '@ferni/perf-darwin-arm64'), not its stack.
    const why =
      run.stderr.split('\n').find((l) => /^\s*\w*Error:|Cannot find/.test(l)) ?? run.stderr;
    expect(run.status, why).toBe(0);
  });
});
