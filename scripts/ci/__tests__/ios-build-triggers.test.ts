/**
 * The iOS build runs when the spring spec changes. AudioEnvelopeSpringTests (FerniDesign)
 * checks the Swift constants against design-system/tokens/physics.json, so an edit to that file
 * alone must start the iOS job, on pull requests (the ios-changes include, which pr-changes
 * greps with `grep -E`) and on pushes to main (`on.push.paths`).
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const SPEC = 'design-system/tokens/physics.json';
const workflow = parse(
  readFileSync(join(__dirname, '../../../.github/workflows/build-apps.yml'), 'utf8')
) as {
  on: { push: { paths: string[] } };
  jobs: { 'ios-changes': { steps: Array<{ id?: string; with?: { include?: string } }> } };
};
const include = workflow.jobs['ios-changes'].steps.find((s) => s.id === 'ios')?.with?.include;

/** grep -E's exit for `path` against the include: 0 match, 1 no match, 2 a regex it can't parse. */
const grepStatus = (path: string) =>
  spawnSync('grep', ['-Eq', '--', include ?? '', '-'], { input: `${path}\n` }).status;

describe('the iOS build starts when the spring spec changes', () => {
  it('a pull request that only edits physics.json runs the iOS job', () => {
    expect(include).toBeTruthy();
    expect(grepStatus(SPEC)).toBe(0);
    // Still scoped: the app counts, other tokens and other code don't.
    expect(grepStatus('apps/ios-native/Ferni/App.swift')).toBe(0);
    expect(grepStatus('design-system/tokens/colors.json')).toBe(1);
    expect(grepStatus(`${SPEC}.bak`)).toBe(1);
    expect(grepStatus('src/index.ts')).toBe(1);
  });

  it('a push to main that only edits physics.json runs the iOS job', () => {
    expect(workflow.on.push.paths).toContain(SPEC);
    expect(workflow.on.push.paths).toContain('apps/ios-native/**');
  });
});
