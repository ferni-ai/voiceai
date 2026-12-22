/**
 * The Android unit tests run when the spring spec changes. AudioEnvelopeSpringTest checks the
 * Kotlin constants against design-system/tokens/physics.json, so an edit to that file alone
 * must start the Android job, on pull requests and on pushes to main, and the job must fail
 * when a test fails.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const SPEC = 'design-system/tokens/physics.json';
const text = readFileSync(join(__dirname, '../../../.github/workflows/android-native.yml'), 'utf8');
const workflow = parse(text) as {
  on: { pull_request: { paths: string[] }; push: { paths: string[] } };
  jobs: Record<
    string,
    { 'continue-on-error'?: unknown; steps: Array<{ run?: string; 'continue-on-error'?: unknown }> }
  >;
};
const steps = Object.values(workflow.jobs).flatMap((job) => job.steps);

describe('the Android job starts when the spring spec changes', () => {
  it('a pull request or a push that only edits physics.json runs it', () => {
    for (const paths of [workflow.on.pull_request.paths, workflow.on.push.paths]) {
      expect(paths).toContain(SPEC);
      expect(paths).toContain('apps/android-native/**');
      // Still scoped: no other token file or folder-wide pattern.
      expect(paths.filter((p) => p.startsWith('design-system/'))).toEqual([SPEC]);
    }
  });

  it('runs the unit tests and fails when one fails', () => {
    expect(steps.some((s) => /gradlew\b[^\n]*\btestDebugUnitTest\b/.test(s.run ?? ''))).toBe(true);
    expect(
      Object.values(workflow.jobs).filter((j) => j['continue-on-error'] !== undefined)
    ).toEqual([]);
    expect(steps.filter((s) => s['continue-on-error'] !== undefined)).toEqual([]);
    expect(text).not.toMatch(/\|\|\s*true/);
  });
});
