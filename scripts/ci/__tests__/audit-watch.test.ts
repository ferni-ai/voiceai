/**
 * The daily audit watch must list every high and critical advisory (package, severity, fixed-in),
 * keep exactly one open issue, and go red, never "clean", on output that isn't an audit report.
 * Every package and advisory below is invented.
 */
import { describe, expect, it } from 'vitest';
import {
  checkExitAgrees,
  type Gh,
  highAdvisories,
  issueBody,
  LABEL,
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

const REPORT = JSON.stringify({
  actions: [],
  advisories: {
    '900001': advisory('quillfeather', 'high', 'GHSA-aaaa-0001-test', '>=2.4.1', ['2.4.0']),
    '900002': advisory('brassknob', 'critical', 'GHSA-aaaa-0002-test', '>=0.9.3', [
      '0.9.1',
      '0.9.2',
      '0.9.1',
    ]),
    '900003': advisory('moss-lantern', 'moderate', 'GHSA-aaaa-0003-test', '>=1.1.0', ['1.0.0']),
    '900004': advisory('tin-whistle', 'low', 'GHSA-aaaa-0004-test', '>=3.0.0', ['2.9.9']),
    '900005': advisory('quillfeather', 'high', 'GHSA-aaaa-0001-test', '>=2.4.1', ['2.4.0']),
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
    const rows = highAdvisories(REPORT);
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
    const body = issueBody(highAdvisories(REPORT), 'https://example.test/run/1', '2030-01-02');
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
