import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  collectEntropyReport,
  formatMarkdownReport,
  parseKnipIgnoreIssues,
} from '../entropy-gc-report.js';

let tempDir: string | undefined;

function createFixtureRepo(files: Record<string, string>): string {
  tempDir = mkdtempSync(join(tmpdir(), 'entropy-gc-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = join(tempDir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, 'utf8');
  }
  return tempDir;
}

afterEach(() => {
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true });
    tempDir = undefined;
  }
});

describe('entropy-gc-report', () => {
  it('parses knip.json JSONC deadlines and flags overdue ignoreIssues entries', () => {
    const knip = `{
  "ignoreIssues": {
    // Legacy block due by 2026-11-19 at the latest.
    "src/a.ts": ["files"],
    "src/b.ts": ["exports"],
    // Future block due by 2027-03-01.
    "src/c.ts": ["types"],
    // Undated staged block.
    "src/d.ts": ["exports"]
  }
}`;
    const parsed = parseKnipIgnoreIssues(knip, '2026-12-14');
    expect(parsed.ignoredEntries).toBe(4);
    expect(parsed.overdueItems).toHaveLength(2);
    expect(parsed.overdueItems[0]).toMatchObject({
      path: 'src/a.ts',
      dueDate: '2026-11-19',
      daysOverdue: 25,
    });
    expect(parsed.overdueItems[1]?.path).toBe('src/b.ts');
  });

  it('aggregates all 8 baselines, ranks top 5 burn-down targets, and formats markdown', () => {
    const root = createFixtureRepo({
      'apps/cli/src/commands/quality/ratchet-baseline.json': JSON.stringify({
        oversized: { 'src/huge.ts': 1800, 'src/medium.ts': 620 },
        brandCritical: 0,
        brandWarnings: 4,
        lint: { 'no-console': 12, 'no-hardcoded-colors': 3 },
      }),
      'apps/cli/src/commands/quality/architecture-baseline.generated.json': JSON.stringify({
        upward: ['src/a.ts -> src/b.ts'],
        'orchestration-internal': ['src/x.ts -> src/y.ts', 'src/x.ts -> src/z.ts'],
        vendor: ['src/m.ts -> firebase-admin'],
        cycle: [],
      }),
      'apps/cli/src/commands/quality/action-gate-bypass-baseline.json': JSON.stringify({
        totalBypasses: 14,
        files: { 'src/a.ts': ['pkg:twilio'], 'src/b.ts': ['pkg:twilio'] },
      }),
      'apps/cli/tsc-error-baseline.json': JSON.stringify({ errors: 7 }),
      'knip.json': `{
        "ignoreIssues": {
          // Remove by 2026-10-01.
          "src/stale.ts": ["files"]
        }
      }`,
      'apps/cli/src/commands/quality/format-baseline.generated.json': JSON.stringify([
        'src/one.ts',
        'src/two.ts',
        'src/three.ts',
      ]),
      'apps/cli/src/commands/quality/lint-coverage-baseline.json': JSON.stringify({
        'scripts/a.ts': 3,
        'scripts/b.ts': 2,
      }),
      'apps/cli/src/commands/quality/kernel-duplicates-baseline.json': JSON.stringify({
        PersonaId: ['src/p1.ts', 'src/p2.ts'],
        RelationshipStage: ['src/r1.ts'],
      }),
    });

    const report = collectEntropyReport(root, '2026-12-14');
    expect(report.asOfDate).toBe('2026-12-14');
    expect(report.baselines.ratchet).toMatchObject({
      oversizedFiles: 2,
      totalOversizedLoc: 2420,
      brandWarnings: 4,
      brandLintErrors: 15,
    });
    expect(report.baselines.ratchet.largestFiles[0]).toEqual({ path: 'src/huge.ts', lines: 1800 });
    expect(report.baselines.architecture.totalViolations).toBe(4);
    expect(report.baselines.actionGateBypass).toEqual({ totalBypasses: 14, affectedFiles: 2 });
    expect(report.baselines.cliTypecheck.errors).toBe(7);
    expect(report.baselines.knip.overdueCount).toBe(1);
    expect(report.baselines.format.unformattedFiles).toBe(3);
    expect(report.baselines.lintCoverage).toEqual({ affectedFiles: 2, totalSuppressed: 5 });
    expect(report.baselines.kernelDuplicates.totalDeclarations).toBe(3);

    expect(report.burnDownTargets).toHaveLength(5);
    expect(report.burnDownTargets[0]?.category).toBe('Overdue Knip Waivers');
    expect(report.burnDownTargets[1]?.target).toBe('src/huge.ts');

    const md = formatMarkdownReport(report);
    expect(md).toContain('## Weekly Entropy-GC Scoreboard (2026-12-14)');
    expect(md).toContain('### Top 5 Highest-Impact Burn-Down Targets');
    expect(md).toContain('`src/huge.ts`');
    expect(md).toContain('### Overdue Knip Waivers (1)');
    expect(md).toContain('`src/stale.ts`');
  });

  it('handles missing baselines gracefully with zeroed metrics', () => {
    const root = createFixtureRepo({});
    const report = collectEntropyReport(root, '2026-12-14');
    expect(report.baselines.ratchet.oversizedFiles).toBe(0);
    expect(report.baselines.architecture.totalViolations).toBe(0);
    expect(report.baselines.knip.overdueCount).toBe(0);
    expect(report.burnDownTargets).toEqual([]);
  });
});
