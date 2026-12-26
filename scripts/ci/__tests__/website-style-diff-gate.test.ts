/**
 * The website's computed-style diff is report-only, but its job must go red when the comparison
 * didn't happen: no report, no page read, or a built page left unread. Before, all of these
 * passed unless the PR was labelled theme:refactor. A theme:refactor PR must also keep light mode
 * unchanged. The CLI rows run the real script the way website-checks.yml does.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { gateErrors, REFACTOR_LABEL } from '../website-style-diff-gate.mjs';

const ROOT = resolve(__dirname, '../../..');
const SCRIPT = join(ROOT, 'scripts/ci/website-style-diff-gate.mjs');
const WORKFLOW = join(ROOT, '.github/workflows/website-checks.yml');

const mode = (differences: number) => ({ differences, pagesWithDifferences: differences ? 1 : 0 });

/** Shaped like the report.json e2e/website-style-diff-report.ts writes. */
function report(opts: { built?: number; unread?: string[]; light?: number; dark?: number } = {}) {
  const built = opts.built ?? 112;
  const unread = opts.unread ?? [];
  const dark = opts.dark ?? 0;
  return {
    totals: { light: mode(opts.light ?? 0), dark: mode(dark), night: mode(dark) },
    pages: { built, read: built - unread.length, unread },
  };
}

describe('gateErrors', () => {
  it('passes a full read whatever the differences: they are report-only', () => {
    expect(gateErrors(report(), [])).toEqual([]);
    expect(gateErrors(report({ light: 1210, dark: 1209 }), [])).toEqual([]);
  });

  it('fails a missing report, label or not', () => {
    for (const labels of [[], [REFACTOR_LABEL]]) {
      const errors = gateErrors(null, labels);
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatch(/no style-diff report/);
    }
  });

  it('fails an unread page, label or not, and names it', () => {
    for (const labels of [[], ['docs'], [REFACTOR_LABEL]]) {
      const errors = gateErrors(report({ unread: ['/pricing/'] }), labels);
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatch(/1 of 112 built pages were not read: \/pricing\//);
    }
  });

  it('fails a report that read no page', () => {
    expect(gateErrors(report({ built: 0 }), [])).toEqual(['the style-diff report read no pages.']);
  });

  it('fails a report without page counts instead of passing it', () => {
    for (const bad of [{}, { pages: {} }, { pages: { read: 3 } }, { pages: { unread: [] } }, 7]) {
      expect(gateErrors(bad, [])).toHaveLength(1);
    }
  });

  it('passes a theme:refactor PR with no differences', () => {
    expect(gateErrors(report(), [REFACTOR_LABEL])).toEqual([]);
  });

  it('fails a theme:refactor PR that changes light mode, not one that changes only dark', () => {
    const light = gateErrors(report({ light: 4 }), [REFACTOR_LABEL]);
    expect(light).toHaveLength(1);
    expect(light[0]).toMatch(/theme:refactor PR changes light mode: 4 element differences/);
    expect(gateErrors(report({ dark: 28 }), [REFACTOR_LABEL])).toEqual([]);
  });

  it('fails a theme:refactor PR whose report has no light-mode totals', () => {
    const { totals: _totals, ...noTotals } = report();
    expect(gateErrors(noTotals, [REFACTOR_LABEL])).toEqual([
      'theme:refactor PR: the report has no light-mode totals.',
    ]);
    expect(gateErrors(noTotals, [])).toEqual([]);
  });
});

describe('the CLI', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'style-diff-gate-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function runOn(content?: unknown) {
    const path = join(dir, 'report.json');
    if (content !== undefined) {
      writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
    }
    const env: NodeJS.ProcessEnv = { ...process.env };
    delete env.LABELS_URL;
    return spawnSync(process.execPath, [SCRIPT, path], { encoding: 'utf8', env });
  }

  it('exits 0 on a full read with differences', () => {
    const result = runOn(report({ light: 161 }));
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/Every built page was compared \(112\)/);
  });

  it('exits 1 with an annotation when the report is missing', () => {
    const result = runOn();
    expect(result.status).toBe(1);
    expect(result.stdout).toMatch(/^::error::no style-diff report/m);
  });

  it('exits 1 with an annotation on an unread page', () => {
    const result = runOn(report({ unread: ['/about/'] }));
    expect(result.status).toBe(1);
    expect(result.stdout).toMatch(/^::error::1 of 112 built pages were not read/m);
  });

  it('exits non-zero on a report that is not JSON', () => {
    expect(runOn('{"pages": ').status).not.toBe(0);
  });
});

describe('website-checks.yml style-diff job', () => {
  const workflow = parse(readFileSync(WORKFLOW, 'utf8'));
  const job = workflow.jobs['style-diff'];
  interface Step {
    run?: string;
    if?: string;
    'continue-on-error'?: boolean;
  }
  const { steps }: { steps: Step[] } = job;

  it('says report-only in its name', () => {
    expect(job.name).toMatch(/report-only/);
  });

  it('runs the gate on the report after the comparison, on every event', () => {
    const compare = steps.findIndex((s) => s.run?.includes('playwright.style-diff.config.ts'));
    const gate = steps.findIndex((s) => s.run?.includes('scripts/ci/website-style-diff-gate.mjs'));
    expect(compare, 'the comparison step').not.toBe(-1);
    expect(gate).toBeGreaterThan(compare);
    expect(steps[gate].run).toContain('apps/website/ferni-website/style-diff-report/report.json');
    expect(steps[gate].if).toBeUndefined();
    expect(steps[gate]['continue-on-error']).toBeUndefined();
  });

  it("keeps the gate step's exit code (no error-swallowing suffix)", () => {
    const gate = steps.find((s) => s.run?.includes('scripts/ci/website-style-diff-gate.mjs'));
    expect(gate?.run).toBeDefined();
    expect(gate?.run).not.toMatch(/\|\|\s*(true|:)|set\s+\+e|;\s*exit\s+0/);
  });

  it('runs the job on every event and lets it fail', () => {
    expect(job.if, 'a job-level if can skip the gate').toBeUndefined();
    expect(job['continue-on-error']).toBeUndefined();
  });

  it('runs again when the gate script changes', () => {
    expect(workflow.on.pull_request.paths).toContain('scripts/ci/website-style-diff-gate.mjs');
  });
});
