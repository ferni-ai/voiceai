/**
 * PR doctor: why is a pull request red, and what is the one next step?
 *
 * On 2026-12-22, 222 of 325 open PRs had a red check, and most of that red wasn't the
 * PR's code: 102 were red only on process checks (no verifier PASS yet, a lane
 * approval, GitHub's Copilot reviewer erroring), 27 had branched while main was red
 * (~83 commits behind) and only needed main merged in, 22 needed a generated or
 * registry file refreshed, and 16 showed red because their run was cancelled. About 25
 * looked like real failures. Agents re-ran CI on all of them alike, on runners the
 * merge queue was waiting for. This names the cause per PR, from GitHub's API and the
 * local clone only, so it costs no runner.
 *
 * A failing test or file is OUTDATED when the PR doesn't touch it and main changed it
 * since the PR's merge base, or (with --all) when it fails the same way on 3+ PRs that
 * don't touch it. It is REAL when the PR touches it, or nothing else explains it.
 *
 * Usage: node --experimental-strip-types scripts/ci/pr-doctor.ts <pr>... | --all [--json]
 * Needs gh (GH_TOKEN) and a clone with origin/main fetched.
 */
import { execFileSync } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';
import { gh, pages } from './lead-verified.ts';

export type Verdict =
  | 'GREEN'
  | 'PENDING'
  | 'CONFLICT'
  | 'AWAITING_VERIFY'
  | 'AWAITING_APPROVAL'
  | 'RERUN'
  | 'OUTDATED'
  | 'REGENERATE'
  | 'REAL_FAILURE';

/** Worst first: the first verdict a PR earns is the one reported. */
const ORDER: Verdict[] = [
  'CONFLICT',
  'REAL_FAILURE',
  'REGENERATE',
  'OUTDATED',
  'RERUN',
  'AWAITING_APPROVAL',
  'AWAITING_VERIFY',
  'PENDING',
  'GREEN',
];

const NEXT: Record<Verdict, string> = {
  GREEN: 'nothing',
  PENDING: 'wait for the running checks',
  CONFLICT: 'merge main into the branch and resolve the conflicts',
  AWAITING_VERIFY: 'request an independent verifier PASS on the head',
  AWAITING_APPROVAL: "get the lane's approval (see Autonomy Lanes)",
  RERUN: 're-run the cancelled checks once runners are free',
  OUTDATED: 'update the branch from main (PUT pulls/<n>/update-branch); no code change',
  REGENERATE: 'run the regenerate command below and push',
  REAL_FAILURE: 'fix the code: the named failure is in what this PR changed',
};

/** Checks that judge the process, not the code. Copilot's reviewer is GitHub's bot. */
const PROCESS: Record<string, Verdict | null> = {
  'Lead Verified': 'AWAITING_VERIFY',
  'Autonomy Lanes': 'AWAITING_APPROVAL',
  'PR Flow': null,
  'copilot-pull-request-reviewer': null,
  // Advisory jobs (Possible duplicates, AI Automation Suite): never block a merge.
  duplicates: null,
  comment: null,
  '🤖 AI Code Review': null,
};

/** Drift a command fixes. */
export const REGENERATE: Record<string, string> = {
  'scripts/ci/__tests__/crisis-symbols.test.ts':
    'node --experimental-strip-types scripts/ci/crisis-symbols.ts --write',
};

/** What one failing job's log says failed: test files, type-error files, audit advisories. */
export function signatures(log: string): string[] {
  const out = new Set<string>();
  for (const m of log.matchAll(/FAIL\s+(\S+\.(?:test|spec)\.[cm]?[jt]s)/g)) out.add(m[1]!);
  for (const m of log.matchAll(/✘\s+\d+\s+\[[^\]]+\]\s+›\s+(\S+\.spec\.ts)/g)) out.add(m[1]!);
  for (const m of log.matchAll(/^(?:##\[error\])?([\w@./-]+\.[cm]?tsx?)\(\d+,\d+\): error TS\d+/gm))
    out.add(m[1]!);
  for (const m of log.matchAll(/GHSA-[\w-]+/g)) out.add(`audit:${m[0]}`);
  if (/❌ \d+ regression\(s\)/.test(log)) out.add('ratchet:regression');
  // ESLint: a file path line, then "  12:3  error ..." lines under it.
  let file = '';
  for (const line of log.split('\n')) {
    const path = /^\/home\/runner\/work\/[^/]+\/[^/]+\/(\S+\.[cm]?[jt]sx?)$/.exec(line)?.[1];
    if (path) file = path;
    else if (file && /^\s+\d+:\d+\s+error\s/.test(line)) out.add(file);
  }
  return [...out];
}

export interface Failure {
  check: string;
  cancelled: boolean;
  signatures: string[];
  /** Repo files the assertion messages name (a guard test lists the files it caught). */
  named: string[];
  /** The log's own one-line reason (a ratchet's "❌ ..." line), when it names no file. */
  hint?: string;
}

/** The first ratchet "❌" line, or the first error that isn't the generic exit line. */
export function hint(log: string): string | undefined {
  const lines = log.split('\n').map((l) => l.trim());
  const line =
    lines.find((l) => l.startsWith('❌')) ??
    lines.find((l) => l.startsWith('##[error]') && !l.includes('Process completed with exit code'));
  return line?.replace(/^##\[error\]/, '').slice(0, 160);
}

/** Repo paths named inside the log's assertion blocks. */
export function namedPaths(log: string): string[] {
  const out = new Set<string>();
  for (const block of log
    .split(/(?=AssertionError)/)
    .filter((b) => b.startsWith('AssertionError'))) {
    const body = block.split('⎯⎯⎯')[0]!;
    for (const m of body.matchAll(
      /(?:src|apps|scripts|packages|tests|e2e|design-system)\/[\w@./-]+\.\w+/g
    ))
      out.add(m[0]);
  }
  return [...out];
}

export interface Facts {
  mergeableState: string;
  pending: number;
  failures: Failure[];
  /** Files the PR changes. */
  touched: Set<string>;
  /** Files main changed since the PR's merge base. */
  mainChanged: Set<string>;
  /** Commits main has that the PR's branch lacks. */
  behindBy: number;
}

/** Behind by this many commits, a failure outside the PR's files is first blamed on the old base. */
export const STALE_BEHIND = 20;

export interface Diagnosis {
  verdict: Verdict;
  why: string[];
  next: string;
  command?: string;
}

/** One signature's verdict and reason. */
export function judge(
  sig: string,
  f: Facts,
  systemic: Set<string>,
  named: string[] = []
): { verdict: Verdict; why: string } {
  if (REGENERATE[sig]) return { verdict: 'REGENERATE', why: `${sig}: generated file drifted` };
  if (sig.startsWith('audit:')) {
    return f.mainChanged.has('pnpm-lock.yaml') && !f.touched.has('pnpm-lock.yaml')
      ? { verdict: 'OUTDATED', why: `${sig}: main's lockfile changed since the merge base` }
      : { verdict: 'REAL_FAILURE', why: `${sig}: advisory in this branch's dependencies` };
  }
  if (sig === 'ratchet:regression')
    return { verdict: 'REAL_FAILURE', why: 'quality ratchet regression' };
  if (f.touched.has(sig)) return { verdict: 'REAL_FAILURE', why: `${sig}: changed by this PR` };
  const mine = named.filter((p) => p !== sig && f.touched.has(p));
  if (mine.length > 0)
    return { verdict: 'REAL_FAILURE', why: `${sig}: names ${mine.join(', ')}, changed by this PR` };
  if (f.mainChanged.has(sig))
    return { verdict: 'OUTDATED', why: `${sig}: changed on main since the merge base` };
  if (systemic.has(sig))
    return { verdict: 'OUTDATED', why: `${sig}: fails the same way on 3+ other PRs` };
  if (f.behindBy >= STALE_BEHIND) {
    return {
      verdict: 'OUTDATED',
      why: `${sig}: not in this PR's files, and the branch is ${f.behindBy} commits behind main`,
    };
  }
  return { verdict: 'REAL_FAILURE', why: `${sig}: fails only here` };
}

/** The PR's verdict: its worst failure decides. */
export function diagnose(f: Facts, systemic = new Set<string>()): Diagnosis {
  const found: Array<{ verdict: Verdict; why: string }> = [];
  if (f.mergeableState === 'dirty')
    found.push({ verdict: 'CONFLICT', why: 'merge conflict with main' });
  // A summary job ("Unit Tests", "Menu E2E") names no cause of its own: when a job it
  // summarises names one, that job speaks for it.
  const named = f.failures.some((x) => !(x.check in PROCESS) && x.signatures.length > 0);
  for (const fail of f.failures) {
    if (named && !fail.cancelled && !(fail.check in PROCESS) && fail.signatures.length === 0)
      continue;
    if (fail.check in PROCESS) {
      const v = PROCESS[fail.check];
      if (v) found.push({ verdict: v, why: fail.check });
    } else if (fail.cancelled) {
      found.push({ verdict: 'RERUN', why: `${fail.check} was cancelled` });
    } else if (fail.signatures.length === 0) {
      found.push({
        verdict: 'REAL_FAILURE',
        why: `${fail.check}: ${fail.hint ?? 'no known cause in the log'}`,
      });
    } else {
      found.push(...fail.signatures.map((s) => judge(s, f, systemic, fail.named)));
    }
  }
  if (found.length === 0) found.push({ verdict: f.pending > 0 ? 'PENDING' : 'GREEN', why: '' });
  const verdict = ORDER.find((v) => found.some((x) => x.verdict === v))!;
  const all = [...new Set(found.filter((x) => x.verdict === verdict && x.why).map((x) => x.why))];
  const why = all.length > 3 ? [...all.slice(0, 3), `+${all.length - 3} more`] : all;
  const command =
    verdict === 'REGENERATE'
      ? found.map((x) => REGENERATE[x.why.split(':')[0]!]).find(Boolean)
      : undefined;
  return { verdict, why, next: NEXT[verdict], ...(command ? { command } : {}) };
}

/** Signatures that fail on `min`+ PRs which don't touch them. */
export function systemicSignatures(all: Facts[], min = 3): Set<string> {
  const count = new Map<string, number>();
  for (const f of all) {
    const sigs = new Set(f.failures.flatMap((x) => x.signatures).filter((s) => !f.touched.has(s)));
    for (const s of sigs) count.set(s, (count.get(s) ?? 0) + 1);
  }
  return new Set([...count].filter(([, n]) => n >= min).map(([s]) => s));
}

// ---------------------------------------------------------------- I/O (no runner used)

interface CheckRun {
  name: string;
  status: string;
  conclusion: string | null;
  completed_at: string | null;
  details_url: string | null;
  app: { slug: string } | null;
}

const repo = process.env.GITHUB_REPOSITORY ?? 'ferni-ai/voiceai';
const text = (args: string[]): string =>
  execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const git = (args: string[]): string =>
  execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });

function jobLog(url: string): string {
  const job = /\/job\/(\d+)/.exec(url)?.[1];
  if (!job) return '';
  try {
    // Each line starts with a timestamp; drop it so line-anchored patterns match.
    const raw = text(['api', `repos/${repo}/actions/jobs/${job}/logs`]);
    return stripVTControlCharacters(raw).replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/gm, '');
  } catch {
    return ''; // logs expire after 90 days; the check is then judged on its name alone
  }
}

function facts(n: number): Facts {
  const pr = gh(['api', `repos/${repo}/pulls/${n}`]) as {
    head: { sha: string };
    mergeable_state: string;
  };
  const runs = (
    gh(['api', `repos/${repo}/commits/${pr.head.sha}/check-runs?per_page=100`]) as {
      check_runs: CheckRun[];
    }
  ).check_runs;
  const latest = new Map<string, CheckRun>();
  for (const r of runs) {
    const seen = latest.get(r.name);
    if (!seen || (r.completed_at ?? '9') > (seen.completed_at ?? '9')) latest.set(r.name, r);
  }
  const failures: Failure[] = [];
  let pending = 0;
  for (const r of latest.values()) {
    if (r.status !== 'completed') pending++;
    else if (r.conclusion === 'cancelled')
      failures.push({ check: r.name, cancelled: true, signatures: [], named: [] });
    else if (r.conclusion === 'failure' || r.conclusion === 'timed_out') {
      const log =
        r.name in PROCESS || r.app?.slug !== 'github-actions' ? '' : jobLog(r.details_url ?? '');
      const sigs = signatures(log);
      failures.push({
        check: r.name,
        cancelled: /: cancelled$/m.test(log) && sigs.length === 0,
        signatures: sigs,
        named: namedPaths(log),
        hint: hint(log),
      });
    }
  }
  const cmp = gh(['api', `repos/${repo}/compare/main...${pr.head.sha}`]) as {
    merge_base_commit: { sha: string };
    behind_by: number;
  };
  const base = cmp.merge_base_commit.sha;
  let mainChanged = new Set<string>();
  try {
    // A shallow clone may lack the merge base; GitHub serves a commit by its SHA.
    if (!git(['cat-file', '-t', base]).trim()) throw new Error('missing');
  } catch {
    try {
      git(['fetch', '--quiet', '--depth=1', 'origin', base]);
    } catch {
      // judged without main's changes below
    }
  }
  try {
    mainChanged = new Set(
      git(['diff', '--name-only', base, 'origin/main']).split('\n').filter(Boolean)
    );
  } catch {
    // merge base unreachable: judge without main's changes
  }
  const touched = new Set(
    pages(`repos/${repo}/pulls/${n}/files?per_page=100`).map(
      (f: { filename: string }) => f.filename
    )
  );
  return {
    mergeableState: pr.mergeable_state,
    pending,
    failures,
    touched,
    mainChanged,
    behindBy: cmp.behind_by,
  };
}

function main(): void {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const numbers = args.includes('--all')
    ? pages(`repos/${repo}/pulls?state=open&per_page=100`).map((p: { number: number }) => p.number)
    : args.filter((a) => /^\d+$/.test(a)).map(Number);
  if (numbers.length === 0) throw new Error('usage: pr-doctor.ts <pr>... | --all [--json]');
  const all = numbers.map((n) => ({ n, f: facts(n) }));
  const systemic = numbers.length > 1 ? systemicSignatures(all.map((x) => x.f)) : new Set<string>();
  const rows = all.map(({ n, f }) => ({ pr: n, ...diagnose(f, systemic) }));
  if (json) {
    process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`);
    return;
  }
  console.log('| PR | Verdict | Why | Next step |\n|---|---|---|---|');
  for (const r of rows) {
    const why = r.why.join('; ').replace(/\|/g, '\\|');
    console.log(
      `| #${r.pr} | ${r.verdict} | ${why} | ${r.command ? `\`${r.command}\`` : r.next} |`
    );
  }
  const tally = new Map<Verdict, number>();
  for (const r of rows) tally.set(r.verdict, (tally.get(r.verdict) ?? 0) + 1);
  console.log(
    `\n${ORDER.filter((v) => tally.has(v))
      .map((v) => `${v} ${tally.get(v)}`)
      .join(', ')}`
  );
}

if (import.meta.url === `file://${process.argv[1]}`) main();
