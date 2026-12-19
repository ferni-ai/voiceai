/**
 * Daily dependency audit watch (.github/workflows/audit-watch.yml).
 *
 * An advisory published against a dependency we already ship turns the audit check red on every
 * PR at once, and Dependabot here runs weekly, so it can sit red for days (#4647, 2026-12-03).
 * This keeps ONE open issue, labelled security, that lists the high and critical advisories on
 * main, updates it in place on each run, and closes it once the audit is clean. It never edits
 * dependencies and never merges anything.
 *
 *   node --experimental-strip-types scripts/ci/audit-watch.ts
 *       runs `pnpm audit --audit-level=high --json` here and syncs the issue (the daily job)
 *   node --experimental-strip-types scripts/ci/audit-watch.ts --dry-run --from <audit.json>
 *       prints the issue body it would write for a saved report; touches nothing
 *   node --experimental-strip-types scripts/ci/audit-watch.ts --gate
 *       Security Scan on every PR (ci.yml): red on any high or critical advisory, and red, naming
 *       pnpm's reason, when the audit did not run (a registry outage: re-run once it's back)
 *   node --experimental-strip-types scripts/ci/audit-watch.ts --summary-json <file>
 *       writes the critical and high counts to <file> and touches no issue: Security Scan's
 *       Slack alert reads it, so the webhook secret stays in that workflow and this one has none
 *
 * Output that is not an audit report (a registry error, an empty file), or an exit code that
 * disagrees with what the report lists, is an error, never "clean": a watch that can't read
 * the audit must go red.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const LABEL = 'security';
export const TITLE = 'Dependency audit: high or critical advisories on main';
const SEVERITIES = ['critical', 'high'] as const;
type Severity = (typeof SEVERITIES)[number];

export interface Advisory {
  pkg: string;
  severity: Severity;
  fixedIn: string;
  id: string;
  url: string;
  installed: string[];
}

interface RawAdvisory {
  module_name?: string;
  severity?: string;
  patched_versions?: string;
  github_advisory_id?: string;
  url?: string;
  findings?: Array<{ version?: string }>;
}

/** The error for output that isn't an audit report, with pnpm's own reason where it gave one. */
const didNotRun = (cause: string): Error =>
  new Error(`dependency audit did not run: ${cause.replace(/\s+/g, ' ').trim().slice(0, 300)}`);

/** Every advisory in a `pnpm audit --json` report, one per advisory id; throws on anything else. */
function readReport(text: string): Map<string, RawAdvisory> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    const said = text.trim().split('\n')[0];
    throw didNotRun(said ? `pnpm audit printed no report (${said})` : 'pnpm audit printed nothing');
  }
  const report = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as {
    advisories?: Record<string, RawAdvisory> | null;
    metadata?: { vulnerabilities?: object };
    error?: { code?: string; message?: string };
  };
  // What pnpm prints for a refused connection or an HTTP error from the audit endpoint.
  if (report.error !== undefined)
    throw didNotRun([report.error.code, report.error.message].filter(Boolean).join(': '));
  if (
    typeof report.advisories !== 'object' ||
    report.advisories === null ||
    report.metadata?.vulnerabilities === undefined
  )
    throw didNotRun('the output has no advisories or metadata');
  const byId = new Map<string, RawAdvisory>();
  for (const [key, a] of Object.entries(report.advisories))
    byId.set(a.github_advisory_id || key, a);
  return byId;
}

/** The high and critical advisories in a `pnpm audit --json` report, critical first. */
export function highAdvisories(text: string): Advisory[] {
  const found: Advisory[] = [];
  for (const [id, a] of readReport(text)) {
    const severity = a.severity as Severity;
    if (!SEVERITIES.includes(severity)) continue;
    found.push({
      pkg: a.module_name ?? '(unknown package)',
      severity,
      fixedIn: a.patched_versions || 'no fixed version',
      id,
      url: a.url ?? '',
      installed: [...new Set((a.findings ?? []).map((f) => f.version ?? '?'))].sort(),
    });
  }
  return found.sort(
    (x, y) =>
      SEVERITIES.indexOf(x.severity) - SEVERITIES.indexOf(y.severity) ||
      x.pkg.localeCompare(y.pkg) ||
      x.id.localeCompare(y.id)
  );
}

/**
 * Critical and high only. The audit runs at --audit-level=high, which leaves moderate and lower
 * out of `advisories` (metadata still counts them), so a 0 for those would be false.
 */
export interface Counts {
  critical: number;
  high: number;
}

/** How many high-or-above advisories the report lists, each advisory counted once. */
export function severityCounts(text: string): Counts {
  const counts: Counts = { critical: 0, high: 0 };
  for (const a of readReport(text).values()) {
    const s = a.severity as keyof Counts;
    if (Object.hasOwn(counts, s)) counts[s] += 1;
  }
  return counts;
}

/** A table cell: registry text must not break the row or inject markup. */
const cell = (s: string): string =>
  s
    .replace(/[\r\n]+/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();

export function issueBody(advisories: Advisory[], runUrl: string, day: string): string {
  const rows = advisories.map((a) => {
    const id = a.url ? `[${cell(a.id)}](${cell(a.url)})` : cell(a.id);
    return `| ${cell(a.pkg)} | ${a.severity} | ${cell(a.fixedIn)} | ${id} | ${cell(a.installed.join(', '))} |`;
  });
  return [
    `\`pnpm audit --audit-level=high\` on main found ${advisories.length} high or critical advisor${advisories.length === 1 ? 'y' : 'ies'} on ${day}${runUrl ? ` ([run](${runUrl}))` : ''}.`,
    '',
    '| Package | Severity | Fixed in | Advisory | Installed |',
    '|---|---|---|---|---|',
    ...rows,
    '',
    'Fix with an in-major bump or a pnpm override in pnpm-workspace.yaml (#4645 shows the pattern); a fix that needs a major bump gets its own issue.',
    '',
    'Updated daily by .github/workflows/audit-watch.yml, and closed by it once the audit is clean.',
  ].join('\n');
}

/** Runs gh and returns stdout; throws on a non-zero exit. */
export type Gh = (args: string[]) => string;
const runGh: Gh = (args) =>
  execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/**
 * Keeps at most one open issue: updates the oldest open one with this label and title, creates
 * one only when none is open, and closes it when there is nothing to list. Returns what it did.
 * A plain list (no search index), so back-to-back runs see each other's issue.
 */
export function syncIssue(gh: Gh, body: string | null): string {
  const open = JSON.parse(
    gh([
      'issue',
      'list',
      '--state',
      'open',
      '--label',
      LABEL,
      '--limit',
      '200',
      '--json',
      'number,title',
    ])
  ) as Array<{ number: number; title: string }>;
  const existing = open.filter((i) => i.title === TITLE).sort((a, b) => a.number - b.number)[0];
  if (body === null) {
    if (existing === undefined) return 'clean, no open issue';
    gh(['issue', 'close', String(existing.number), '--comment', 'The daily audit is clean.']);
    return `clean, closed #${existing.number}`;
  }
  const file = join(tmpdir(), 'audit-watch-body.md');
  writeFileSync(file, body);
  if (existing !== undefined) {
    gh(['issue', 'edit', String(existing.number), '--body-file', file]);
    return `updated #${existing.number}`;
  }
  gh(['issue', 'create', '--title', TITLE, '--label', LABEL, '--body-file', file]);
  return 'opened a new issue';
}

/**
 * `pnpm audit --audit-level=high` exits non-zero exactly when it reports a high or critical
 * advisory. An exit code that disagrees with the parsed report means the report isn't the
 * audit's (a crash, a registry error), so it throws rather than call it clean.
 */
export function checkExitAgrees(status: number | null, found: number): void {
  if ((status === 0) !== (found === 0))
    throw new Error(
      `pnpm audit exited ${status} but its report lists ${found} high or critical advisories`
    );
}

export interface Deps {
  audit: () => { status: number | null; stdout: string };
  gh: Gh;
  readFile: (path: string) => string;
  writeFile: (path: string, text: string) => void;
  log: (line: string) => void;
}

// No --ignore-registry-errors: with it pnpm exits 0 when no audit ran (#4658). Without it a
// registry error exits 1 with an error object, which readReport names.
const runAudit: Deps['audit'] = () => {
  const r = spawnSync('pnpm', ['audit', '--audit-level=high', '--json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error) throw r.error;
  return { status: r.status, stdout: r.stdout };
};

/** The value after `name`, or undefined when absent. A flag given without a value is an error. */
function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const value = args[i + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`${name} needs a file path`);
  return value;
}

/** Summary mode: the counts go to `file` for the Slack alert; no issue is read or written. */
function writeSummary(deps: Deps, file: string, text: string): void {
  const counts = severityCounts(text);
  deps.writeFile(file, `${JSON.stringify(counts)}\n`);
  deps.log(`High-or-above audit: ${JSON.stringify(counts)}`);
}

/** Gate mode: red on any high or critical advisory, each one named; no issue is read or written. */
function gate(advisories: Advisory[], log: Deps['log']): void {
  if (advisories.length === 0) {
    log('Dependency audit: no high or critical advisories.');
    return;
  }
  const each = advisories.map((a) => `${a.pkg} ${a.severity} ${a.id} (fixed in ${a.fixedIn})`);
  throw new Error(
    `dependency audit found ${advisories.length} high or critical: ${each.join('; ')}. Fix it, or list a known one with no fix under auditConfig.ignoreGhsas in pnpm-workspace.yaml, with why.`
  );
}

export function run(args: string[], deps: Deps): void {
  const from = flag(args, '--from');
  const summaryFile = flag(args, '--summary-json');
  let text: string;
  if (from !== undefined) text = deps.readFile(from);
  else {
    const audit = deps.audit();
    text = audit.stdout;
    checkExitAgrees(audit.status, highAdvisories(text).length);
  }
  if (summaryFile !== undefined) {
    writeSummary(deps, summaryFile, text);
    return;
  }
  const advisories = highAdvisories(text);
  if (args.includes('--gate')) {
    gate(advisories, deps.log);
    return;
  }
  const runUrl = process.env.RUN_URL ?? '';
  const day = new Date().toISOString().slice(0, 10);
  const body = advisories.length ? issueBody(advisories, runUrl, day) : null;
  if (args.includes('--dry-run') || from !== undefined) {
    deps.log(body ?? 'clean: no high or critical advisories');
    return;
  }
  deps.log(`Audit watch: ${advisories.length} high or critical; ${syncIssue(deps.gh, body)}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    run(process.argv.slice(2), {
      audit: runAudit,
      gh: runGh,
      readFile: (path) => readFileSync(path, 'utf8'),
      writeFile: (path, text) => writeFileSync(path, text),
      log: (line) => console.log(line),
    });
  } catch (error) {
    // One plain line, as a check annotation in Actions, instead of a stack trace.
    const why = error instanceof Error ? error.message : String(error);
    console.error(process.env.GITHUB_ACTIONS ? `::error title=Dependency audit::${why}` : why);
    process.exit(1);
  }
}
