/**
 * Regression guards for GitHub Actions workflow hardening (Wave 0 / PR 0.3):
 * - blog-approval.yml uses pull_request (never public-repo-restricted pull_request_target)
 *   with top-level permissions, non-cancelling concurrency, and explicit timeout-minutes.
 * - nightly-health.yml has zero duplicate workflow_run entries, restricts workflow_run to
 *   main, declares concurrency, and monitors blog-approval.yml failures.
 * - security-scan.yml drops the stale private-repo CodeQL job and keeps minimal permissions.
 * - Every workflow outside PR 0.1/0.2's disjoint set declares explicit permissions,
 *   concurrency, and bounded timeout-minutes on every job.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const WORKFLOWS_DIR = join(__dirname, '../../../.github/workflows');

/** Disjoint workflows owned by PR 0.1 and PR 0.2 (excluded from PR 0.3's diff). */
const DISJOINT_WORKFLOWS = new Set([
  'staging.yml',
  'staging-cleanup.yml',
  'rollback.yml',
  'deploy-firebase.yml',
]);

interface WorkflowJob {
  if?: string;
  uses?: string;
  permissions?: Record<string, string> | string;
  'timeout-minutes'?: number | string;
}

interface WorkflowTrigger {
  branches?: string[];
  types?: string[];
  workflows?: string[];
}

interface WorkflowDocument {
  name?: string;
  on?: Record<string, WorkflowTrigger | null | undefined>;
  permissions?: Record<string, string> | string;
  concurrency?: { group?: string; 'cancel-in-progress'?: boolean | string } | string;
  jobs?: Record<string, WorkflowJob>;
}

function readWorkflowText(filename: string): string {
  return readFileSync(join(WORKFLOWS_DIR, filename), 'utf8');
}

function parseWorkflow(filename: string): WorkflowDocument {
  return parse(readWorkflowText(filename)) as WorkflowDocument;
}

const TARGET_WORKFLOWS = readdirSync(WORKFLOWS_DIR)
  .filter((file) => /\.ya?ml$/.test(file) && !DISJOINT_WORKFLOWS.has(file))
  .sort();

describe('blog-approval.yml hardening', () => {
  const doc = parseWorkflow('blog-approval.yml');

  it('triggers on pull_request (not pull_request_target) for labeled events on main', () => {
    expect(doc.on).toBeDefined();
    expect(doc.on?.pull_request_target).toBeUndefined();
    expect(doc.on?.pull_request?.branches).toEqual(['main']);
    expect(doc.on?.pull_request?.types).toEqual(['labeled']);
  });

  it('declares top-level least-privilege permissions and non-cancelling concurrency', () => {
    expect(doc.permissions).toEqual({ contents: 'read' });
    expect(typeof doc.concurrency).toBe('object');
    const conc = doc.concurrency as { group?: string; 'cancel-in-progress'?: boolean | string };
    expect(conc.group).toContain('github.event.pull_request.number');
    expect(conc['cancel-in-progress']).toBe(false);
  });

  it('guards the arm job to same-repo blog/draft-* PRs with an explicit timeout', () => {
    const arm = doc.jobs?.arm;
    expect(arm).toBeDefined();
    expect(arm?.['timeout-minutes']).toBe(5);
    expect(arm?.if).toContain("github.event.label.name == 'blog-approved'");
    expect(arm?.if).toContain('github.event.pull_request.head.repo.full_name == github.repository');
    expect(arm?.if).toContain("startsWith(github.event.pull_request.head.ref, 'blog/draft-')");
  });
});

describe('nightly-health.yml hardening', () => {
  const doc = parseWorkflow('nightly-health.yml');

  it('has zero duplicate workflow names in workflow_run and restricts branches to main', () => {
    const workflows = doc.on?.workflow_run?.workflows ?? [];
    expect(workflows.length).toBeGreaterThan(5);
    expect(new Set(workflows).size).toBe(workflows.length);
    expect(doc.on?.workflow_run?.branches).toEqual(['main']);
  });

  it('declares concurrency and monitors blog-approval.yml on schedule', () => {
    expect(doc.concurrency).toBeDefined();
    const conc = doc.concurrency as { group?: string; 'cancel-in-progress'?: boolean | string };
    expect(conc.group).toBeTruthy();
    expect(conc['cancel-in-progress']).toBe(false);
    expect(doc.on?.schedule).toBeDefined();

    const blogCheck = doc.jobs?.['report-blog-approval'];
    expect(blogCheck).toBeDefined();
    expect(blogCheck?.['timeout-minutes']).toBe(5);
  });
});

describe('security-scan.yml cleanup', () => {
  const text = readWorkflowText('security-scan.yml');
  const doc = parseWorkflow('security-scan.yml');

  it('keeps dependency-audit with minimal permissions and drops the stale private-repo CodeQL job', () => {
    expect(doc.permissions).toEqual({ contents: 'read' });
    expect(doc.jobs?.['dependency-audit']).toBeDefined();
    expect(doc.jobs?.codeql).toBeUndefined();
    expect(text).not.toMatch(/repo is private/i);
  });
});

describe('workflow-wide permissions, concurrency, and timeout-minutes hygiene', () => {
  it('covers all non-disjoint workflows in .github/workflows', () => {
    expect(TARGET_WORKFLOWS.length).toBeGreaterThanOrEqual(50);
  });

  it.each(TARGET_WORKFLOWS)('%s declares least-privilege permissions', (file) => {
    const doc = parseWorkflow(file);
    const jobs = Object.values(doc.jobs ?? {});
    const hasTopPermissions = doc.permissions !== undefined;
    const allJobsHavePermissions =
      jobs.length > 0 && jobs.every((job) => job.permissions !== undefined);

    expect(
      hasTopPermissions || allJobsHavePermissions,
      `${file} must define top-level permissions or permissions on every job`
    ).toBe(true);
    expect(doc.permissions).not.toBe('write-all');
    for (const job of jobs) {
      expect(job.permissions).not.toBe('write-all');
    }
  });

  it.each(TARGET_WORKFLOWS)('%s declares top-level concurrency', (file) => {
    const doc = parseWorkflow(file);
    expect(doc.concurrency, `${file} must define top-level concurrency`).toBeDefined();
  });

  it.each(TARGET_WORKFLOWS)('%s sets bounded timeout-minutes on every job', (file) => {
    const doc = parseWorkflow(file);
    const jobs = Object.entries(doc.jobs ?? {});
    expect(jobs.length).toBeGreaterThan(0);
    for (const [jobId, job] of jobs) {
      if (job.uses) continue;
      expect(
        typeof job['timeout-minutes'],
        `${file}#${jobId} must set numeric timeout-minutes`
      ).toBe('number');
      const timeout = job['timeout-minutes'] as number;
      expect(timeout).toBeGreaterThan(0);
      expect(timeout).toBeLessThanOrEqual(180);
    }
  });
});
