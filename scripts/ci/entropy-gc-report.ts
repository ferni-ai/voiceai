#!/usr/bin/env npx tsx
/**
 * Weekly Entropy-GC Scoreboard & Report Generator (FA-5).
 *
 * Reads the repository's committed debt baselines and produces:
 *  - Structured JSON health metrics (`--json` or `--json-out <file>`)
 *  - A weekly Markdown garbage-collection dashboard highlighting overdue items,
 *    the top 5 highest-leverage burn-down targets, and exact remediation commands
 *    suitable for `$GITHUB_STEP_SUMMARY` or automated GC agent prompts.
 *
 * Usage:
 *   npx tsx scripts/ci/entropy-gc-report.ts
 *   node --experimental-strip-types scripts/ci/entropy-gc-report.ts --json
 *   node --experimental-strip-types scripts/ci/entropy-gc-report.ts --json-out report.json
 *
 * @module ci/entropy-gc-report
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface OverdueKnipItem {
  path: string;
  dueDate: string;
  daysOverdue: number;
  note: string;
}

export interface BurnDownTarget {
  rank: number;
  category: string;
  target: string;
  metric: string;
  rationale: string;
  fixCommand: string;
}

export interface EntropyReport {
  generatedAt: string;
  asOfDate: string;
  baselines: {
    ratchet: {
      oversizedFiles: number;
      totalOversizedLoc: number;
      largestFiles: Array<{ path: string; lines: number }>;
      brandCritical: number;
      brandWarnings: number;
      brandLintErrors: number;
    };
    architecture: {
      totalViolations: number;
      byRule: Record<string, number>;
    };
    actionGateBypass: {
      totalBypasses: number;
      affectedFiles: number;
    };
    cliTypecheck: {
      errors: number;
    };
    knip: {
      ignoredEntries: number;
      overdueCount: number;
      overdueItems: OverdueKnipItem[];
    };
    format: {
      unformattedFiles: number;
    };
    lintCoverage: {
      affectedFiles: number;
      totalSuppressed: number;
    };
    kernelDuplicates: {
      totalDeclarations: number;
      byType: Record<string, number>;
    };
  };
  burnDownTargets: BurnDownTarget[];
}

const PATHS = {
  ratchet: 'apps/cli/src/commands/quality/ratchet-baseline.json',
  architecture: 'apps/cli/src/commands/quality/architecture-baseline.generated.json',
  actionGateBypass: 'apps/cli/src/commands/quality/action-gate-bypass-baseline.json',
  cliTypecheck: 'apps/cli/tsc-error-baseline.json',
  knip: 'knip.json',
  format: 'apps/cli/src/commands/quality/format-baseline.generated.json',
  lintCoverage: 'apps/cli/src/commands/quality/lint-coverage-baseline.json',
  kernelDuplicates: 'apps/cli/src/commands/quality/kernel-duplicates-baseline.json',
} as const;

function readJson<T>(root: string, relPath: string, fallback: T): T {
  const full = join(root, relPath);
  if (!existsSync(full)) return fallback;
  return JSON.parse(readFileSync(full, 'utf8')) as T;
}

function daysBetweenUtc(earlierYmd: string, laterYmd: string): number {
  const a = Date.parse(`${earlierYmd}T00:00:00Z`);
  const b = Date.parse(`${laterYmd}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.floor((b - a) / 86_400_000);
}

/**
 * Parses `ignoreIssues` in JSONC `knip.json`, associating each comment block's
 * `YYYY-MM-DD` deadline with the entries beneath it until the next comment block.
 */
export function parseKnipIgnoreIssues(
  text: string,
  asOfDate: string
): { ignoredEntries: number; overdueItems: OverdueKnipItem[] } {
  const lines = text.split('\n');
  let inIgnore = false;
  let ignoredEntries = 0;
  let currentNote: string[] = [];
  let currentDue: string | null = null;
  let sawEntrySinceComment = false;
  const overdueItems: OverdueKnipItem[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!inIgnore) {
      if (/^"ignoreIssues"\s*:\s*\{/.test(line)) inIgnore = true;
      continue;
    }
    if (line.startsWith('}')) break;

    if (line.startsWith('//')) {
      if (sawEntrySinceComment) {
        currentNote = [];
        currentDue = null;
        sawEntrySinceComment = false;
      }
      const comment = line.replace(/^\/\/\s*/, '');
      currentNote.push(comment);
      const dateMatch = comment.match(/\b(\d{4}-\d{2}-\d{2})\b/);
      if (dateMatch) currentDue = dateMatch[1];
      continue;
    }

    const entryMatch = line.match(/^"([^"]+)"\s*:\s*\[/);
    if (entryMatch) {
      ignoredEntries++;
      sawEntrySinceComment = true;
      if (currentDue && currentDue < asOfDate) {
        overdueItems.push({
          path: entryMatch[1],
          dueDate: currentDue,
          daysOverdue: daysBetweenUtc(currentDue, asOfDate),
          note: currentNote.join(' ').slice(0, 140),
        });
      }
    }
  }

  return { ignoredEntries, overdueItems };
}

export function rankBurnDownTargets(baselines: EntropyReport['baselines']): BurnDownTarget[] {
  const candidates: Array<Omit<BurnDownTarget, 'rank'> & { score: number }> = [];

  if (baselines.knip.overdueCount > 0) {
    const oldest = baselines.knip.overdueItems.reduce(
      (best, cur) => (cur.daysOverdue > best.daysOverdue ? cur : best),
      baselines.knip.overdueItems[0]
    );
    candidates.push({
      score: 10_000 + baselines.knip.overdueCount * 100 + oldest.daysOverdue,
      category: 'Overdue Knip Waivers',
      target: `knip.json (${baselines.knip.overdueCount} overdue entries, oldest due ${oldest.dueDate})`,
      metric: `${baselines.knip.overdueCount} overdue / ${baselines.knip.ignoredEntries} ignored`,
      rationale: `Dead-code waivers past their removal deadline (${oldest.daysOverdue}d overdue) hide unused modules and exports.`,
      fixCommand: 'pnpm quality:knip',
    });
  }

  const topGod = baselines.ratchet.largestFiles[0];
  if (topGod) {
    candidates.push({
      score: 5_000 + topGod.lines,
      category: 'Oversized God File',
      target: topGod.path,
      metric: `${topGod.lines} LOC (${baselines.ratchet.oversizedFiles} files > 500 LOC, ${baselines.ratchet.totalOversizedLoc} total LOC)`,
      rationale:
        'Decomposing the largest file under 500 LOC reduces review friction and agent context bloat.',
      fixCommand: 'npx tsx apps/cli/src/commands/quality/ratchet.ts --update',
    });
  }

  if (baselines.actionGateBypass.totalBypasses > 0) {
    candidates.push({
      score: 4_500 + baselines.actionGateBypass.totalBypasses * 20,
      category: 'ActionGate Bypasses',
      target: 'apps/cli/src/commands/quality/action-gate-bypass-baseline.json',
      metric: `${baselines.actionGateBypass.totalBypasses} bypasses across ${baselines.actionGateBypass.affectedFiles} files`,
      rationale:
        'Routing direct outbound sends/writes through ActionGate shrinks security and consent surface.',
      fixCommand: 'pnpm quality:arch',
    });
  }

  const topArchRule = Object.entries(baselines.architecture.byRule).sort((a, b) => b[1] - a[1])[0];
  if (topArchRule && topArchRule[1] > 0) {
    candidates.push({
      score: 4_000 + topArchRule[1],
      category: 'Architecture Boundary Debt',
      target: `rule '${topArchRule[0]}'`,
      metric: `${topArchRule[1]} edges (${baselines.architecture.totalViolations} total baseline edges)`,
      rationale: 'Tightening the highest-volume layer violation shrinks cross-context coupling.',
      fixCommand: 'pnpm quality:arch --update',
    });
  }

  if (baselines.cliTypecheck.errors > 0) {
    candidates.push({
      score: 3_500 + baselines.cliTypecheck.errors * 10,
      category: 'CLI Typecheck Debt',
      target: 'apps/cli/tsc-error-baseline.json',
      metric: `${baselines.cliTypecheck.errors} TS errors`,
      rationale:
        'Eliminating remaining apps/cli typecheck errors enables strict zero-error CLI gating.',
      fixCommand: 'node scripts/ci/cli-typecheck-ratchet.mjs --update',
    });
  }

  if (baselines.kernelDuplicates.totalDeclarations > 0) {
    const topDup = Object.entries(baselines.kernelDuplicates.byType).sort((a, b) => b[1] - a[1])[0];
    candidates.push({
      score: 3_000 + baselines.kernelDuplicates.totalDeclarations * 50,
      category: 'Kernel Type Duplicates',
      target: topDup ? `duplicate type '${topDup[0]}'` : 'kernel-duplicates-baseline.json',
      metric: `${baselines.kernelDuplicates.totalDeclarations} declarations across shared kernel types`,
      rationale:
        'Consolidating duplicate shared-kernel types prevents silent schema drift across layers.',
      fixCommand: 'pnpm quality:arch',
    });
  }

  if (baselines.format.unformattedFiles > 0) {
    candidates.push({
      score: 2_000 + baselines.format.unformattedFiles,
      category: 'Formatting Baseline Debt',
      target: 'apps/cli/src/commands/quality/format-baseline.generated.json',
      metric: `${baselines.format.unformattedFiles} baselined files`,
      rationale: 'Burning down unformatted files eliminates diff noise during refactors.',
      fixCommand: 'pnpm quality:format',
    });
  }

  if (baselines.lintCoverage.totalSuppressed > 0) {
    candidates.push({
      score: 1_500 + baselines.lintCoverage.totalSuppressed,
      category: 'Lint Coverage Debt',
      target: 'apps/cli/src/commands/quality/lint-coverage-baseline.json',
      metric: `${baselines.lintCoverage.totalSuppressed} suppressed issues across ${baselines.lintCoverage.affectedFiles} files`,
      rationale:
        'Resolving suppressed lint errors restores static safety checks across scripts and CLI.',
      fixCommand: 'npx tsx apps/cli/src/commands/quality/lint-coverage-ratchet.ts',
    });
  }

  return candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map(({ score: _score, ...item }, idx) => ({ rank: idx + 1, ...item }));
}

export function collectEntropyReport(
  root = process.cwd(),
  asOfDate = new Date().toISOString().slice(0, 10)
): EntropyReport {
  const ratchet = readJson<{
    oversized?: Record<string, number>;
    brandCritical?: number;
    brandWarnings?: number;
    lint?: Record<string, number>;
  }>(root, PATHS.ratchet, {});
  const oversized = ratchet.oversized ?? {};
  const oversizedEntries = Object.entries(oversized).sort((a, b) => b[1] - a[1]);

  const arch = readJson<Record<string, string[]>>(root, PATHS.architecture, {});
  const byRule: Record<string, number> = {};
  let totalViolations = 0;
  for (const [rule, edges] of Object.entries(arch)) {
    const count = Array.isArray(edges) ? edges.length : 0;
    byRule[rule] = count;
    totalViolations += count;
  }

  const bypass = readJson<{ totalBypasses?: number; files?: Record<string, string[]> }>(
    root,
    PATHS.actionGateBypass,
    {}
  );
  const cliTsc = readJson<{ errors?: number }>(root, PATHS.cliTypecheck, { errors: 0 });
  const knipPath = join(root, PATHS.knip);
  const knipParsed = existsSync(knipPath)
    ? parseKnipIgnoreIssues(readFileSync(knipPath, 'utf8'), asOfDate)
    : { ignoredEntries: 0, overdueItems: [] };
  const formatList = readJson<string[]>(root, PATHS.format, []);
  const lintCov = readJson<Record<string, number>>(root, PATHS.lintCoverage, {});
  const kernelDups = readJson<Record<string, string[]>>(root, PATHS.kernelDuplicates, {});
  const kernelByType = Object.fromEntries(
    Object.entries(kernelDups).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0])
  );

  const baselines: EntropyReport['baselines'] = {
    ratchet: {
      oversizedFiles: oversizedEntries.length,
      totalOversizedLoc: oversizedEntries.reduce((sum, [, n]) => sum + n, 0),
      largestFiles: oversizedEntries.slice(0, 5).map(([path, lines]) => ({ path, lines })),
      brandCritical: ratchet.brandCritical ?? 0,
      brandWarnings: ratchet.brandWarnings ?? 0,
      brandLintErrors: Object.values(ratchet.lint ?? {}).reduce((sum, n) => sum + n, 0),
    },
    architecture: { totalViolations, byRule },
    actionGateBypass: {
      totalBypasses: bypass.totalBypasses ?? 0,
      affectedFiles: Object.keys(bypass.files ?? {}).length,
    },
    cliTypecheck: { errors: cliTsc.errors ?? 0 },
    knip: {
      ignoredEntries: knipParsed.ignoredEntries,
      overdueCount: knipParsed.overdueItems.length,
      overdueItems: knipParsed.overdueItems,
    },
    format: { unformattedFiles: formatList.length },
    lintCoverage: {
      affectedFiles: Object.keys(lintCov).length,
      totalSuppressed: Object.values(lintCov).reduce((sum, n) => sum + n, 0),
    },
    kernelDuplicates: {
      totalDeclarations: Object.values(kernelByType).reduce((sum, n) => sum + n, 0),
      byType: kernelByType,
    },
  };

  return {
    generatedAt: new Date().toISOString(),
    asOfDate,
    baselines,
    burnDownTargets: rankBurnDownTargets(baselines),
  };
}

export function formatMarkdownReport(report: EntropyReport): string {
  const b = report.baselines;
  const lines: string[] = [
    `## Weekly Entropy-GC Scoreboard (${report.asOfDate})`,
    '',
    '| Debt Dimension | Current Count | Key Breakdown |',
    '|---|---:|---|',
    `| Oversized files (>500 LOC) | ${b.ratchet.oversizedFiles} | ${b.ratchet.totalOversizedLoc.toLocaleString('en-US')} total LOC; ${b.ratchet.brandLintErrors} brand-lint errors |`,
    `| Architecture boundary edges | ${b.architecture.totalViolations} | orchestration-internal: ${b.architecture.byRule['orchestration-internal'] ?? 0}, vendor: ${b.architecture.byRule.vendor ?? 0}, cycle: ${b.architecture.byRule.cycle ?? 0} |`,
    `| ActionGate bypasses | ${b.actionGateBypass.totalBypasses} | ${b.actionGateBypass.affectedFiles} files |`,
    `| CLI TypeScript errors | ${b.cliTypecheck.errors} | apps/cli/tsc-error-baseline.json |`,
    `| Knip waivers (overdue) | ${b.knip.ignoredEntries} (${b.knip.overdueCount} overdue) | knip.json ignoreIssues |`,
    `| Formatting baseline | ${b.format.unformattedFiles} | format-baseline.generated.json |`,
    `| Lint coverage suppressions | ${b.lintCoverage.totalSuppressed} | ${b.lintCoverage.affectedFiles} files |`,
    `| Kernel type duplicates | ${b.kernelDuplicates.totalDeclarations} | ${
      Object.entries(b.kernelDuplicates.byType)
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ') || 'none'
    } |`,
    '',
    '### Top 5 Highest-Impact Burn-Down Targets',
    '',
    '| # | Category | Target | Current Debt | Verify / Update Command |',
    '|---:|---|---|---|---|',
    ...report.burnDownTargets.map(
      (t) => `| ${t.rank} | ${t.category} | \`${t.target}\` | ${t.metric} | \`${t.fixCommand}\` |`
    ),
  ];

  if (b.knip.overdueCount > 0) {
    lines.push('', `### Overdue Knip Waivers (${b.knip.overdueCount})`, '');
    for (const item of b.knip.overdueItems.slice(0, 10)) {
      lines.push(`- \`${item.path}\` — due ${item.dueDate} (${item.daysOverdue}d overdue)`);
    }
    if (b.knip.overdueCount > 10) {
      lines.push(`- … and ${b.knip.overdueCount - 10} more overdue entries in \`knip.json\``);
    }
  }

  return `${lines.join('\n')}\n`;
}

function main(argv = process.argv.slice(2)): void {
  let root = process.cwd();
  let asOfDate = new Date().toISOString().slice(0, 10);
  let emitJson = false;
  let jsonOut: string | null = null;
  let mdOut: string | null = null;
  let writeSummary = true;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') emitJson = true;
    else if (arg === '--no-summary') writeSummary = false;
    else if (arg === '--root' && argv[i + 1]) root = resolve(argv[++i]);
    else if (arg === '--as-of' && argv[i + 1]) asOfDate = argv[++i];
    else if (arg === '--json-out' && argv[i + 1]) jsonOut = resolve(argv[++i]);
    else if (arg === '--markdown-out' && argv[i + 1]) mdOut = resolve(argv[++i]);
  }

  const report = collectEntropyReport(root, asOfDate);
  const md = formatMarkdownReport(report);
  const jsonText = `${JSON.stringify(report, null, 2)}\n`;

  if (jsonOut) {
    mkdirSync(dirname(jsonOut), { recursive: true });
    writeFileSync(jsonOut, jsonText, 'utf8');
  }
  if (mdOut) {
    mkdirSync(dirname(mdOut), { recursive: true });
    writeFileSync(mdOut, md, 'utf8');
  }
  if (writeSummary && process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`, 'utf8');
  }

  process.stdout.write(emitJson ? jsonText : md);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
