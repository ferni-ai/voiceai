import { execFileSync } from 'child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

/**
 * dequeue-on-verifier-fail.yml holds a write token on a comment trigger, so pin what keeps
 * that safe: it runs only main's evaluator, never the PR's code, and only acts on a PR
 * that main's evaluator says is no longer verified.
 */
type Step = {
  uses?: string;
  with?: Record<string, unknown>;
  run?: string;
  if?: string;
  id?: string;
  env?: Record<string, string>;
};
type Job = { if?: string; permissions?: Record<string, string>; steps?: Step[] };
type Doc = { on?: Record<string, { types?: string[] }>; permissions?: unknown; jobs?: Record<string, Job> };

const doc = parse(
  readFileSync(join(__dirname, '../../../.github/workflows/dequeue-on-verifier-fail.yml'), 'utf8')
) as Doc;
const job = doc.jobs?.dequeue;
const steps = job?.steps ?? [];

describe('dequeue-on-verifier-fail.yml', () => {
  it('runs only on PR comments that may carry a FAIL', () => {
    expect(Object.keys(doc.on ?? {})).toEqual(['issue_comment']);
    expect(job?.if).toContain('github.event.issue.pull_request');
    expect(job?.if).toContain("contains(github.event.comment.body, 'FAIL')");
    expect(job?.if).toContain("vars.DEQUEUE_ON_VERIFIER_FAIL != 'off'");
  });

  it('is read-only at the top and writes only in the one job', () => {
    expect(doc.permissions).toEqual({ contents: 'read' });
    expect(Object.keys(doc.jobs ?? {})).toEqual(['dequeue']);
    expect(job?.permissions).toEqual({ contents: 'write', 'pull-requests': 'write' });
  });

  it("checks out only main's scripts/ci, without credentials", () => {
    const checkouts = steps.filter((s) => s.uses?.startsWith('actions/checkout@'));
    expect(checkouts).toHaveLength(1);
    expect(checkouts[0].with).toMatchObject({
      ref: 'main',
      'persist-credentials': false,
      'sparse-checkout': 'scripts/ci',
    });
  });

  it("dequeues only when main's evaluator names this PR NOT_VERIFIED", () => {
    const verdict = steps.find((s) => s.id === 'verdict');
    expect(verdict?.run).toContain('node --experimental-strip-types scripts/ci/lead-verified.ts');
    // An evaluator ERROR must not dequeue: only an explicit NOT_VERIFIED verdict does.
    expect(verdict?.run).toContain(': NOT_VERIFIED:');
    expect(verdict?.env?.LEAD_VERIFIED_ENFORCE).toBeUndefined();
    const dequeue = steps.find((s) => s.run?.includes('dequeuePullRequest'));
    expect(dequeue?.if).toBe("steps.verdict.outputs.verified == 'false'");
  });

  /** Runs the verdict step's script with `node` stubbed to print `line` and exit `code`. */
  function verdictFor(line: string, code: number): string {
    const dir = mkdtempSync(join(tmpdir(), 'dequeue-verdict-'));
    const node = join(dir, 'node');
    writeFileSync(node, `#!/bin/sh\necho '${line}'\nexit ${code}\n`);
    chmodSync(node, 0o755);
    const out = join(dir, 'out');
    writeFileSync(out, '');
    const run = steps.find((s) => s.id === 'verdict')?.run ?? '';
    execFileSync('bash', ['-e', '-c', run], {
      env: { PATH: `${dir}:${process.env.PATH}`, PR_NUMBER: '5834', GITHUB_OUTPUT: out },
    });
    return readFileSync(out, 'utf8').trim();
  }

  it('dequeues on an explicit NOT_VERIFIED for this PR', () => {
    expect(
      verdictFor('::warning title=Lead verified (report-only)::PR #5834 e12c54c66: NOT_VERIFIED: FAIL at head', 0)
    ).toBe('verified=false');
  });

  it('does not dequeue when the evaluator errors or another PR is named', () => {
    expect(verdictFor('::warning title=x::PR #5834 e12c54c66: ERROR: could not evaluate', 1)).not.toBe(
      'verified=false'
    );
    expect(verdictFor('::warning title=x::PR #58340 e12c54c66: NOT_VERIFIED: other', 0)).not.toBe(
      'verified=false'
    );
    expect(verdictFor('::notice title=x::PR #5834 e12c54c66: VERIFIED: PASS', 0)).not.toBe(
      'verified=false'
    );
  });
});

