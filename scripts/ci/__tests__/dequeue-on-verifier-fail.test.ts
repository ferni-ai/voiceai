import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

/**
 * dequeue-on-verifier-fail.yml holds a write token on a comment trigger, so pin what keeps
 * that safe: it runs only main's evaluator, never the PR's code, and only acts on a PR
 * that main's evaluator says is no longer verified.
 */
type Step = { uses?: string; with?: Record<string, unknown>; run?: string; if?: string; id?: string };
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

  it("dequeues only when main's enforced evaluator says the head is not verified", () => {
    const verdict = steps.find((s) => s.id === 'verdict');
    expect(verdict?.run).toContain('node --experimental-strip-types scripts/ci/lead-verified.ts');
    const dequeue = steps.find((s) => s.run?.includes('dequeuePullRequest'));
    expect(dequeue?.if).toBe("steps.verdict.outputs.verified == 'false'");
  });
});
