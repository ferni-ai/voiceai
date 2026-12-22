/**
 * Gives main's CI a runner ahead of advisory pull-request work.
 *
 * GitHub hands runners out first come, first served, with no priority. When pull
 * requests fill every runner, a push to main waits behind them, and the app deploy
 * waits on that push run (deploy-firebase.yml, deploy-production.yml). On 2026-12-22
 * main's CI for 00ab541b passed every test by 10:39Z, then its last two small jobs
 * waited 40 min for a runner while 7 "Possible duplicates" runs (advisory, ~30 min
 * each on a cold cache) held runners; cancelling them by hand got it moving.
 *
 * When a job of a push run on main, or of a merge-queue run, has waited longer than
 * YIELD_AFTER_MIN for a runner, this cancels queued and running pull_request runs of
 * the ADVISORY workflows below: not required, never in the queue, and a PR that loses
 * one loses only an advisory comment until its next push. AI Automation Suite is left
 * alone: it posts the PR's AI review, which the operating model promises every PR.
 * Required checks, the merge queue and main are never touched. A job shows as queued
 * only once the jobs it needs have finished (GitHub creates it then), so a waiting
 * queued job means a runner shortage, not an unfinished dependency.
 *
 * Usage: node --experimental-strip-types scripts/ci/yield-advisory-runs.ts [--dry-run]
 * Env: GH_TOKEN, GITHUB_REPOSITORY, YIELD_AFTER_MIN (default 10).
 */
import { execFileSync } from 'node:child_process';

/** Workflows that are advice only: not required, not in the queue, safe to cancel. */
export const ADVISORY = ['Possible duplicates'];

export interface Run {
  id: number;
  name: string;
  event: string;
  head_branch: string;
}

export interface Job {
  status: string;
  created_at: string;
}

/** Does a main or merge-queue run need a runner it has waited too long for? */
export function isProtected(run: Run): boolean {
  return (run.event === 'push' && run.head_branch === 'main') || run.event === 'merge_group';
}

/** The longest any queued job has waited, in minutes (0 when none is queued). */
export function longestWait(jobs: Job[], now: number): number {
  return jobs
    .filter((j) => j.status === 'queued')
    .reduce((most, j) => Math.max(most, (now - Date.parse(j.created_at)) / 60_000), 0);
}

/** The advisory pull_request runs to cancel. */
export function advisoryRuns(runs: Run[]): Run[] {
  return runs.filter((r) => r.event === 'pull_request' && ADVISORY.includes(r.name));
}

function gh(path: string, opts: { method?: string; jq?: string } = {}): unknown {
  const args = ['api', '-X', opts.method ?? 'GET', path];
  if (opts.jq) args.push('--jq', opts.jq);
  const out = execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return out.trim() ? JSON.parse(out) : undefined;
}

/** Queued and running runs, trimmed to the fields used (up to 1,000 per status). */
function activeRuns(repo: string): Run[] {
  const runs: Run[] = [];
  for (const status of ['queued', 'in_progress']) {
    for (let page = 1; page <= 10; page++) {
      const batch = gh(`repos/${repo}/actions/runs?status=${status}&per_page=100&page=${page}`, {
        jq: '[.workflow_runs[] | {id, name, event, head_branch}]',
      }) as Run[];
      runs.push(...batch);
      if (batch.length < 100) break;
    }
  }
  return runs;
}

function main(): void {
  const repo = process.env.GITHUB_REPOSITORY ?? 'ferni-ai/voiceai';
  const after = Number(process.env.YIELD_AFTER_MIN ?? '10');
  if (!Number.isFinite(after) || after < 1)
    throw new Error('YIELD_AFTER_MIN must be a number >= 1');
  const dry = process.argv.includes('--dry-run');

  const runs = activeRuns(repo);
  const now = Date.now();
  const waiting = runs.filter(isProtected).find((run) => {
    const { jobs } = gh(`repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`) as {
      jobs: Job[];
    };
    return longestWait(jobs, now) >= after;
  });
  if (!waiting) {
    console.log(`No main or merge-queue job has waited ${after}+ min for a runner.`);
    return;
  }
  const victims = advisoryRuns(runs);
  console.log(
    `${waiting.name} run ${waiting.id} (${waiting.event} on ${waiting.head_branch}) has waited ${after}+ min; ` +
      `yielding ${victims.length} advisory run(s)${dry ? ' (dry run)' : ''}.`
  );
  let failed = 0;
  for (const run of victims) {
    console.log(`  ${run.name} run ${run.id} on ${run.head_branch}`);
    if (dry) continue;
    try {
      gh(`repos/${repo}/actions/runs/${run.id}/cancel`, { method: 'POST' });
    } catch (err) {
      failed++;
      console.log(`  could not cancel ${run.id} (it may have just finished): ${String(err)}`);
    }
  }
  // One may finish between the listing and the cancel; every one failing means the
  // token lost actions: write, and the sweep must go red rather than look done.
  if (!dry && victims.length > 0 && failed === victims.length) {
    throw new Error(`could not cancel any of ${victims.length} advisory run(s)`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
