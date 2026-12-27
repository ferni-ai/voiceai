/**
 * One open GitHub issue per title under a label, for scheduled jobs that report a standing problem
 * (the dependency audit watch, scripts/ci/audit-watch.ts; flag expiry per owner,
 * scripts/flags/expiry.ts). Each run updates that issue in place and closes it once the problem is
 * gone, instead of opening a new issue every run.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Runs gh and returns stdout; throws on a non-zero exit. */
export type Gh = (args: string[]) => string;
export const runGh: Gh = (args) =>
  execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

export interface OpenIssue {
  number: number;
  title: string;
}

/** The open issues with `label`: a plain list (no search index), so back-to-back runs see each other's. */
export function openIssues(gh: Gh, label: string): OpenIssue[] {
  return JSON.parse(
    gh([
      'issue',
      'list',
      '--state',
      'open',
      '--label',
      label,
      '--limit',
      '200',
      '--json',
      'number,title',
    ])
  ) as OpenIssue[];
}

/**
 * Updates the oldest open issue titled `title` with `body`, or creates it with `label` when none is
 * open, so a second one is never opened. With `body` null, closes that issue with `closeComment`.
 * Returns what it did.
 */
export function keepOneIssue(
  gh: Gh,
  open: readonly OpenIssue[],
  issue: { label: string; title: string; body: string | null; closeComment: string }
): string {
  const existing = open
    .filter((i) => i.title === issue.title)
    .sort((a, b) => a.number - b.number)[0];
  if (issue.body === null) {
    if (existing === undefined) return 'no open issue';
    gh(['issue', 'close', String(existing.number), '--comment', issue.closeComment]);
    return `closed #${existing.number}`;
  }
  const file = join(mkdtempSync(join(tmpdir(), 'labelled-issue-')), 'body.md');
  writeFileSync(file, issue.body);
  if (existing !== undefined) {
    gh(['issue', 'edit', String(existing.number), '--body-file', file]);
    return `updated #${existing.number}`;
  }
  gh(['issue', 'create', '--title', issue.title, '--label', issue.label, '--body-file', file]);
  return 'opened a new issue';
}
