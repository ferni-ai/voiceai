/**
 * The daily audit watch must list every high and critical advisory (package, severity, fixed-in),
 * keep exactly one open issue, and go red, never "clean", on output that isn't an audit report.
 * Every package and advisory below is invented.
 */
import { readdirSync, readFileSync } from 'fs';
import { join, resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
  checkExitAgrees,
  type Deps,
  type Gh,
  highAdvisories,
  issueBody,
  LABEL,
  run,
  severityCounts,
  syncIssue,
  TITLE,
} from '../audit-watch.js';

const advisory = (
  name: string,
  severity: string,
  ghsa: string,
  patched: string,
  versions: string[]
) => ({
  module_name: name,
  severity,
  patched_versions: patched,
  github_advisory_id: ghsa,
  url: `https://github.com/advisories/${ghsa}`,
  findings: versions.map((version) => ({ version, paths: [`.>${name}`] })),
});

const HIGH_ADVISORIES = {
  '900001': advisory('quillfeather', 'high', 'GHSA-aaaa-0001-test', '>=2.4.1', ['2.4.0']),
  '900002': advisory('brassknob', 'critical', 'GHSA-aaaa-0002-test', '>=0.9.3', [
    '0.9.1',
    '0.9.2',
    '0.9.1',
  ]),
  '900005': advisory('quillfeather', 'high', 'GHSA-aaaa-0001-test', '>=2.4.1', ['2.4.0']),
};

/**
 * Shaped like `pnpm audit --audit-level=high --json`, the command the watch runs: `advisories`
 * holds high and critical only, while metadata still counts every severity.
 */
const REPORT = JSON.stringify({
  actions: [],
  advisories: HIGH_ADVISORIES,
  muted: [],
  metadata: { vulnerabilities: { info: 0, low: 4, moderate: 17, high: 1, critical: 1 } },
});

/** A full report (`pnpm audit --json`, no level), as a saved file given to --from may be. */
const FULL_REPORT = JSON.stringify({
  actions: [],
  advisories: {
    ...HIGH_ADVISORIES,
    '900003': advisory('moss-lantern', 'moderate', 'GHSA-aaaa-0003-test', '>=1.1.0', ['1.0.0']),
    '900004': advisory('tin-whistle', 'low', 'GHSA-aaaa-0004-test', '>=3.0.0', ['2.9.9']),
  },
  muted: [],
  metadata: { vulnerabilities: { info: 0, low: 1, moderate: 1, high: 1, critical: 1 } },
});

/** A gh that answers `issue list` with `open` and records every call. */
function fakeGh(open: Array<{ number: number; title: string }>): { gh: Gh; calls: string[][] } {
  const calls: string[][] = [];
  const gh: Gh = (args) => {
    calls.push(args);
    return args[0] === 'issue' && args[1] === 'list' ? JSON.stringify(open) : '';
  };
  return { gh, calls };
}
const writes = (calls: string[][]) => calls.filter((c) => c[1] !== 'list');

describe('highAdvisories', () => {
  it('keeps high and critical only, critical first, one row per advisory', () => {
    const rows = highAdvisories(FULL_REPORT);
    expect(rows.map((r) => [r.pkg, r.severity, r.fixedIn])).toEqual([
      ['brassknob', 'critical', '>=0.9.3'],
      ['quillfeather', 'high', '>=2.4.1'],
    ]);
    expect(rows[0]?.installed).toEqual(['0.9.1', '0.9.2']);
  });

  it('is empty for a clean report', () => {
    expect(
      highAdvisories(JSON.stringify({ advisories: {}, metadata: { vulnerabilities: {} } }))
    ).toEqual([]);
  });

  it.each([
    ['empty output', ''],
    ['not JSON', 'ERR_PNPM_AUDIT_BAD_RESPONSE'],
    ['a registry error object', JSON.stringify({ error: { code: 'ERR_PNPM_AUDIT_BAD_RESPONSE' } })],
    ['advisories without metadata', JSON.stringify({ advisories: {} })],
  ])('throws on %s instead of calling it clean', (_, text) => {
    expect(() => highAdvisories(text)).toThrow(/did not run/);
  });
});

describe('checkExitAgrees', () => {
  it('accepts a clean exit with nothing listed, and a failing exit with advisories', () => {
    expect(() => checkExitAgrees(0, 0)).not.toThrow();
    expect(() => checkExitAgrees(1, 2)).not.toThrow();
  });
  it.each([
    [1, 0],
    [0, 2],
    [null, 0],
  ])('throws when pnpm audit exited %s with %s listed', (status, found) => {
    expect(() => checkExitAgrees(status, found)).toThrow(/exited/);
  });
});

describe('issueBody', () => {
  it('has one table row per advisory with package, severity, fixed-in and installed', () => {
    const body = issueBody(highAdvisories(FULL_REPORT), 'https://example.test/run/1', '2030-01-02');
    expect(body).toContain('found 2 high or critical advisories on 2030-01-02');
    expect(body).toContain(
      '| brassknob | critical | >=0.9.3 | [GHSA-aaaa-0002-test](https://github.com/advisories/GHSA-aaaa-0002-test) | 0.9.1, 0.9.2 |'
    );
    expect(body).toContain('| quillfeather | high | >=2.4.1 |');
    expect(body).not.toContain('moss-lantern');
  });

  it('escapes a pipe and drops a newline so a range cannot break the table', () => {
    const [row] = highAdvisories(
      JSON.stringify({
        advisories: {
          '1': advisory('reedpipe', 'high', 'GHSA-aaaa-0005-test', '>=1.2.3 <2.0.0 || >=2.1.0\n', [
            '1.2.0',
          ]),
        },
        metadata: { vulnerabilities: {} },
      })
    );
    const line =
      issueBody(row ? [row] : [], '', '2030-01-02')
        .split('\n')
        .find((l) => l.startsWith('| reedpipe')) ?? '';
    expect(line).toContain('>=1.2.3 <2.0.0 \\|\\| >=2.1.0 |');
    expect(line.split(/(?<!\\)\|/).length).toBe(7); // 5 cells between 6 unescaped pipes
  });
});

describe('syncIssue keeps one open issue', () => {
  it('opens one, labelled security, when none is open', () => {
    const { gh, calls } = fakeGh([]);
    expect(syncIssue(gh, 'body')).toBe('opened a new issue');
    expect(writes(calls)).toEqual([
      ['issue', 'create', '--title', TITLE, '--label', LABEL, '--body-file', expect.any(String)],
    ]);
  });

  it('updates the open one instead of opening a second', () => {
    const { gh, calls } = fakeGh([{ number: 41, title: TITLE }]);
    expect(syncIssue(gh, 'body')).toBe('updated #41');
    expect(writes(calls)).toEqual([['issue', 'edit', '41', '--body-file', expect.any(String)]]);
  });

  it('updates the oldest when two are already open, and opens none', () => {
    const { gh, calls } = fakeGh([
      { number: 52, title: TITLE },
      { number: 47, title: TITLE },
    ]);
    expect(syncIssue(gh, 'body')).toBe('updated #47');
    expect(writes(calls).map((c) => c[1])).toEqual(['edit']);
  });

  it('ignores other security issues with a different title', () => {
    const { gh, calls } = fakeGh([{ number: 12, title: 'Harden the upload endpoint' }]);
    syncIssue(gh, 'body');
    expect(writes(calls).map((c) => c[1])).toEqual(['create']);
  });

  it('closes the open one once the audit is clean, and writes nothing when none is open', () => {
    const open = fakeGh([{ number: 41, title: TITLE }]);
    expect(syncIssue(open.gh, null)).toBe('clean, closed #41');
    expect(writes(open.calls)).toEqual([
      ['issue', 'close', '41', '--comment', 'The daily audit is clean.'],
    ]);
    const none = fakeGh([]);
    expect(syncIssue(none.gh, null)).toBe('clean, no open issue');
    expect(writes(none.calls)).toEqual([]);
  });

  it('lists open issues with the security label', () => {
    const { gh, calls } = fakeGh([]);
    syncIssue(gh, null);
    expect(calls[0]).toEqual(expect.arrayContaining(['list', '--state', 'open', '--label', LABEL]));
  });
});

describe('severityCounts', () => {
  it('counts each high or critical advisory once, and nothing else', () => {
    expect(severityCounts(REPORT)).toEqual({ critical: 1, high: 1 });
  });

  it('throws on a registry error object instead of counting zero', () => {
    const text = JSON.stringify({ error: { code: 'ERR_PNPM_AUDIT_BAD_RESPONSE' } });
    expect(() => severityCounts(text)).toThrow(/did not run/);
  });
});

/** Deps around a canned audit: records gh calls and the files written. */
function fakeDeps(
  stdout: string,
  status: number | null
): Deps & {
  calls: string[][];
  files: Map<string, string>;
  logs: string[];
} {
  const { gh, calls } = fakeGh([]);
  const files = new Map<string, string>();
  const logs: string[] = [];
  return {
    audit: () => ({ status, stdout }),
    gh,
    readFile: () => stdout,
    writeFile: (path, text) => files.set(path, text),
    log: (line) => logs.push(line),
    calls,
    files,
    logs,
  };
}

/**
 * What pnpm 10 printed against a refused port and an endpoint answering HTTP 500, measured on
 * main's manifests (2026-12-09). With --ignore-registry-errors both exited 0 with plain text.
 */
const REGISTRY_DOWN: Array<[string, string, number]> = [
  [
    'refused',
    '{\n  "error": {\n    "code": "ECONNREFUSED",\n    "message": "request to http://127.0.0.1:9/-/npm/v1/security/audits failed, reason: connect ECONNREFUSED 127.0.0.1:9"\n  }\n}\n',
    1,
  ],
  [
    'answering HTTP 500',
    '{\n  "error": {\n    "code": "ERR_PNPM_AUDIT_BAD_RESPONSE",\n    "message": "The audit endpoint (at http://127.0.0.1:48765/-/npm/v1/security/audits) responded with 500: boom"\n  }\n}\n',
    1,
  ],
  [
    'refused (old --ignore-registry-errors)',
    'request to http://127.0.0.1:9/-/npm/v1/security/audits failed, reason: connect ECONNREFUSED 127.0.0.1:9\n',
    0,
  ],
  [
    'answering HTTP 500 (old --ignore-registry-errors)',
    'The audit endpoint (at http://127.0.0.1:48765/-/npm/v1/security/audits) responded with 500: boom\n',
    0,
  ],
];

describe('run --gate (Security Scan on every PR, #4658)', () => {
  it.each(REGISTRY_DOWN)('goes red, naming the cause, when the registry is %s', (_, out, rc) => {
    const deps = fakeDeps(out, rc);
    expect(() => run(['--gate'], deps)).toThrow(
      /^dependency audit did not run: .*(ECONNREFUSED|responded with 500)/
    );
    expect(deps.calls).toEqual([]);
  });

  it('goes red on high and critical advisories, naming each, and touches no issue', () => {
    const deps = fakeDeps(REPORT, 1);
    expect(() => run(['--gate'], deps)).toThrow(
      /found 2 high or critical: brassknob critical .*; quillfeather high /
    );
    expect(deps.calls).toEqual([]);
  });

  it('passes a clean audit', () => {
    const deps = fakeDeps(JSON.stringify({ advisories: {}, metadata: { vulnerabilities: {} } }), 0);
    run(['--gate'], deps);
    expect(deps.logs).toEqual(['Dependency audit: no high or critical advisories.']);
    expect(deps.calls).toEqual([]);
  });
});

describe('run --summary-json (the Slack alert in security-scan.yml reads this)', () => {
  it('writes the critical and high counts and touches no issue', () => {
    const deps = fakeDeps(REPORT, 1);
    run(['--summary-json', '/out/summary.json'], deps);
    expect(JSON.parse(deps.files.get('/out/summary.json') ?? 'null')).toEqual({
      critical: 1,
      high: 1,
    });
    expect(deps.calls).toEqual([]);
  });

  it('publishes no moderate, low or info value, though the report metadata counts them', () => {
    const deps = fakeDeps(REPORT, 1);
    run(['--summary-json', '/out/summary.json'], deps);
    const published = deps.files.get('/out/summary.json') ?? '';
    expect(Object.keys(JSON.parse(published))).toEqual(['critical', 'high']);
    expect([published, ...deps.logs].join('\n')).not.toMatch(/moderate|\blow\b|info/);
    expect(deps.logs).toEqual(['High-or-above audit: {"critical":1,"high":1}']);
  });

  it('goes red and writes nothing when the audit did not run', () => {
    const deps = fakeDeps(JSON.stringify({ error: { code: 'ERR_PNPM_AUDIT_BAD_RESPONSE' } }), 1);
    expect(() => run(['--summary-json', '/out/summary.json'], deps)).toThrow(/did not run/);
    expect(deps.files.size).toBe(0);
  });

  it('goes red when the exit code disagrees with the report', () => {
    const deps = fakeDeps(REPORT, 0);
    expect(() => run(['--summary-json', '/out/summary.json'], deps)).toThrow(/exited 0/);
    expect(deps.files.size).toBe(0);
  });

  it('refuses the flag without a path instead of falling back to syncing the issue', () => {
    const deps = fakeDeps(REPORT, 1);
    expect(() => run(['--summary-json'], deps)).toThrow(/needs a file path/);
    expect(deps.calls).toEqual([]);
  });

  it('without the flag, syncs the issue (the daily watch)', () => {
    const deps = fakeDeps(REPORT, 1);
    run([], deps);
    expect(writes(deps.calls).map((c) => c.slice(0, 2))).toEqual([['issue', 'create']]);
    expect(deps.files.size).toBe(0);
  });
});

/** The workflows this repo runs; `pnpm audit:*` scripts are other tools, not the audit. */
const WORKFLOWS = resolve(__dirname, '../../../.github/workflows');
const AUDIT = /pnpm audit(?![:\w-])|audit-watch\.ts/;
const SWALLOWED = /\|\|\s*(?:true\b|:(?=\s|$)|echo\b)|set \+e|\/\/ 0\b/m;
interface Step {
  name?: string;
  run?: string;
  'continue-on-error'?: unknown;
}
interface Job {
  steps?: Step[];
  'continue-on-error'?: unknown;
}
const workflow = (file: string) =>
  parse(readFileSync(join(WORKFLOWS, file), 'utf8')) as { jobs?: Record<string, Job> };

function auditSteps(): Array<{ where: string; job: Job; step: Step }> {
  const found: Array<{ where: string; job: Job; step: Step }> = [];
  for (const file of readdirSync(WORKFLOWS).filter((f) => /\.ya?ml$/.test(f)))
    for (const [id, job] of Object.entries(workflow(file).jobs ?? {}))
      for (const step of job.steps ?? [])
        if (AUDIT.test(step.run ?? '')) found.push({ where: `${file} ${id}`, job, step });
  return found;
}

describe('no workflow runs the dependency audit fail-open', () => {
  it('finds the audit steps it checks, including Security Scan and Audit watch', () => {
    const where = auditSteps().map((s) => s.where);
    expect(where).toEqual(
      expect.arrayContaining([
        'security-scan.yml dependency-audit',
        'audit-watch.yml watch',
        'ci.yml security',
      ])
    );
  });

  it('no audit step swallows its exit (an or-true, or-echo, errexit off, or continue-on-error)', () => {
    const open = auditSteps()
      .filter(
        ({ job, step }) =>
          SWALLOWED.test(step.run ?? '') ||
          step['continue-on-error'] !== undefined ||
          job['continue-on-error'] !== undefined
      )
      .map(({ where, step }) => `${where}: ${step.name ?? step.run}`);
    expect(open).toEqual([]);
  });

  it('no audit step passes --ignore-registry-errors, and the PR audit is the --gate run', () => {
    const steps = auditSteps();
    expect(steps.filter(({ step }) => /ignore-registry-errors/.test(step.run ?? ''))).toEqual([]);
    const pr = steps.filter(({ where }) => where === 'ci.yml security').map(({ step }) => step.run);
    expect(pr).toEqual(['node --experimental-strip-types scripts/ci/audit-watch.ts --gate']);
  });

  it("Security Scan's alert reads audit-watch.ts's summary and fails on a missing count", () => {
    const steps = workflow('security-scan.yml').jobs?.['dependency-audit']?.steps ?? [];
    const runs = steps.map((s) => s.run ?? '');
    expect(runs.filter((r) => /pnpm audit(?![:\w-])/.test(r))).toEqual([]);
    expect(runs.filter((r) => SWALLOWED.test(r))).toEqual([]);
    expect(runs.some((r) => r.includes('audit-watch.ts --summary-json'))).toBe(true);
    const alert = steps.find((s) => s.run?.includes('SLACK_WEBHOOK_URL'));
    expect(alert?.run).toMatch(/jq -er '\.critical'/);
  });

  it("Security Scan's table shows only critical and high, under a high-or-above heading", () => {
    const steps = workflow('security-scan.yml').jobs?.['dependency-audit']?.steps ?? [];
    const table = steps.find((s) => s.name === 'Summarize')?.run ?? '';
    expect(table).toContain('High-or-above audit');
    expect(table).toContain('keys == ["critical", "high"]');
    expect(table).not.toMatch(/moderate|\blow\b|info/);
  });

  it('Audit watch uses no secrets: the webhook stays in Security Scan', () => {
    expect(readFileSync(join(WORKFLOWS, 'audit-watch.yml'), 'utf8')).not.toMatch(
      /\$\{\{\s*secrets\./
    );
  });
});
