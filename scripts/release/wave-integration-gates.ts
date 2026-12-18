import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';

import { classify, diffInputs, loadPolicy, type Lane } from '../ci/autonomy-lanes.ts';

import { runGitCommand } from './wave-ephemeral-worktree.ts';
import {
  runFlagsDumpGate,
  scanDuplicateFlagKeys,
  type DuplicateFlagFinding,
} from './wave-flag-gate.ts';
import type { AutonomyRollup, GateExecutionContext, GateResult } from './wave-integration-types.ts';

export { scanDuplicateFlagKeys, type DuplicateFlagFinding };

const CMD_MAX_BUFFER = 64 * 1024 * 1024;
const MAX_OUTPUT_CHARS = 4000;

interface CommandResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

function runCommand(cmd: string, args: readonly string[], cwd: string): CommandResult {
  const res = spawnSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: CMD_MAX_BUFFER,
  });
  return {
    status: res.status ?? 128,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? (res.error ? res.error.message : ''),
  };
}

function trimOutput(stdout: string, stderr: string): string {
  const combined = [stderr.trim(), stdout.trim()].filter((s) => s.length > 0).join('\n');
  return combined.length <= MAX_OUTPUT_CHARS
    ? combined
    : `${combined.slice(0, MAX_OUTPUT_CHARS)}\n...[truncated]`;
}

function readPackageScripts(dir: string): Readonly<Record<string, string>> {
  const pkgPath = join(dir, 'package.json');
  if (!existsSync(pkgPath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
      scripts?: Record<string, string>;
    };
    return parsed.scripts ?? {};
  } catch {
    return {};
  }
}

function findBin(binName: string, worktreeDir: string, sourceRepoDir: string): string {
  const candidates = [
    join(worktreeDir, 'node_modules', '.bin', binName),
    join(sourceRepoDir, 'node_modules', '.bin', binName),
    join(process.cwd(), 'node_modules', '.bin', binName),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return binName;
}

function runTypecheckGate(
  ctx: GateExecutionContext,
  scripts: Readonly<Record<string, string>>
): GateResult {
  const started = Date.now();
  if (scripts.typecheck) {
    const res = runCommand('pnpm', ['run', 'typecheck'], ctx.worktreeDir);
    return {
      gate: 'typecheck',
      status: res.status === 0 ? 'passed' : 'failed',
      durationMs: Date.now() - started,
      summary:
        res.status === 0 ? 'pnpm typecheck passed' : `pnpm typecheck failed (exit ${res.status})`,
      ...(res.status !== 0 ? { output: trimOutput(res.stdout, res.stderr) } : {}),
    };
  }

  const tsconfigPath = join(ctx.worktreeDir, 'tsconfig.json');
  if (!existsSync(tsconfigPath)) {
    return {
      gate: 'typecheck',
      status: 'skipped',
      durationMs: Date.now() - started,
      summary: 'No typecheck script or tsconfig.json present',
    };
  }

  const tscBin = findBin('tsc', ctx.worktreeDir, ctx.sourceRepoDir);
  const res = runCommand(tscBin, ['--noEmit', '-p', tsconfigPath], ctx.worktreeDir);
  return {
    gate: 'typecheck',
    status: res.status === 0 ? 'passed' : 'failed',
    durationMs: Date.now() - started,
    summary: res.status === 0 ? 'tsc --noEmit passed' : `tsc --noEmit failed (exit ${res.status})`,
    ...(res.status !== 0 ? { output: trimOutput(res.stdout, res.stderr) } : {}),
  };
}

function runQualityArchGate(
  ctx: GateExecutionContext,
  scripts: Readonly<Record<string, string>>
): GateResult {
  const started = Date.now();
  if (!scripts['quality:arch']) {
    return {
      gate: 'quality-arch',
      status: 'skipped',
      durationMs: Date.now() - started,
      summary: 'No quality:arch script present',
    };
  }

  const res = runCommand('pnpm', ['run', 'quality:arch'], ctx.worktreeDir);
  return {
    gate: 'quality-arch',
    status: res.status === 0 ? 'passed' : 'failed',
    durationMs: Date.now() - started,
    summary:
      res.status === 0
        ? 'pnpm quality:arch passed'
        : `pnpm quality:arch failed (exit ${res.status})`,
    ...(res.status !== 0 ? { output: trimOutput(res.stdout, res.stderr) } : {}),
  };
}

function runFirestoreIndexesDriftGate(ctx: GateExecutionContext): GateResult {
  const started = Date.now();
  const scriptPath = join(ctx.worktreeDir, 'scripts', 'ci', 'firestore-indexes-drift.ts');
  const firebaseJsonPath = join(ctx.worktreeDir, 'firebase.json');
  if (!existsSync(scriptPath) || !existsSync(firebaseJsonPath)) {
    return {
      gate: 'firestore-indexes-drift',
      status: 'skipped',
      durationMs: Date.now() - started,
      summary: 'firestore-indexes-drift.ts or firebase.json not present',
    };
  }

  const tsxBin = findBin('tsx', ctx.worktreeDir, ctx.sourceRepoDir);
  const res = runCommand(tsxBin, [scriptPath], ctx.worktreeDir);
  return {
    gate: 'firestore-indexes-drift',
    status: res.status === 0 ? 'passed' : 'failed',
    durationMs: Date.now() - started,
    summary:
      res.status === 0
        ? 'firestore-indexes-drift passed'
        : `firestore-indexes-drift failed (exit ${res.status})`,
    ...(res.status !== 0 ? { output: trimOutput(res.stdout, res.stderr) } : {}),
  };
}

function resolvePolicyPath(ctx: GateExecutionContext): string | null {
  const candidates = [
    ctx.policyPath,
    join(ctx.worktreeDir, 'scripts', 'ci', 'autonomy-policy.json'),
    join(ctx.sourceRepoDir, 'scripts', 'ci', 'autonomy-policy.json'),
  ].filter((p): p is string => Boolean(p));
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function runAutonomyLanesGate(ctx: GateExecutionContext): GateResult {
  const started = Date.now();
  const policyPath = resolvePolicyPath(ctx);
  if (!policyPath) {
    return {
      gate: 'autonomy-lanes',
      status: 'skipped',
      durationMs: Date.now() - started,
      summary: 'autonomy-policy.json not present',
    };
  }

  const policy = loadPolicy(policyPath);
  const diff = diffInputs(
    `${ctx.baseSha}...HEAD`,
    ctx.worktreeDir,
    policy.loopAllowed.screenContent
  );
  const lanes = classify(diff.files, diff.changedLines, 'wave-integration-check', policy, {
    binaryFiles: diff.binaryFiles,
    imports: diff.imports,
  });
  const touchedFiles = [...new Set([...diff.files, ...(diff.binaryFiles ?? [])])].sort();
  const expectedSet = ctx.expectedLanes ? new Set<Lane>(ctx.expectedLanes) : null;
  const unexpectedLanes = expectedSet ? lanes.filter((lane) => !expectedSet.has(lane)) : [];
  const verdictOk = unexpectedLanes.length === 0;
  const reasons =
    unexpectedLanes.length > 0
      ? [`Combined diff entered undeclared autonomy lane(s): ${unexpectedLanes.join(', ')}`]
      : [];

  const autonomyRollup: AutonomyRollup = {
    baseRef: ctx.baseRef,
    baseSha: ctx.baseSha,
    touchedFiles,
    lanes,
    expectedLanes: ctx.expectedLanes ?? null,
    unexpectedLanes,
    verdictOk,
    reasons,
  };

  const laneLabel = lanes.length > 0 ? lanes.join(', ') : 'none';
  return {
    gate: 'autonomy-lanes',
    status: verdictOk ? 'passed' : 'failed',
    durationMs: Date.now() - started,
    summary: verdictOk
      ? `Combined autonomy lanes: [${laneLabel}] (${touchedFiles.length} files)`
      : reasons[0],
    autonomyRollup,
  };
}

function findAffectedUnitTests(worktreeDir: string, baseSha: string): string[] {
  const diffRes = runGitCommand(['diff', '--name-only', `${baseSha}...HEAD`], worktreeDir);
  if (diffRes.status !== 0) return [];
  const changed = diffRes.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const affected = new Set<string>();
  for (const relPath of changed) {
    const full = join(worktreeDir, relPath);
    if (/\.(test|spec)\.(ts|mts|js|mjs)$/.test(relPath) && existsSync(full)) {
      affected.add(relPath);
      continue;
    }
    const ext = extname(relPath);
    if (ext !== '.ts' && ext !== '.mts') continue;
    const stem = basename(relPath, ext);
    const parent = dirname(relPath);
    for (const cand of [
      join(parent, '__tests__', `${stem}.test.ts`),
      join(parent, `${stem}.test.ts`),
    ]) {
      if (existsSync(join(worktreeDir, cand))) affected.add(cand);
    }
  }
  return [...affected].sort();
}

function isExcludedFromUnitConfig(relPath: string): boolean {
  return (
    relPath.startsWith('apps/web/') ||
    relPath.startsWith('apps/cli/') ||
    relPath.endsWith('.integration.test.ts')
  );
}

function runUnitTestsGate(ctx: GateExecutionContext): GateResult {
  const started = Date.now();
  const vitestBin = findBin('vitest', ctx.worktreeDir, ctx.sourceRepoDir);
  const unitConfig = join(ctx.worktreeDir, 'vitest.config.unit.ts');

  if (existsSync(unitConfig)) {
    const res = runCommand(
      vitestBin,
      ['run', '--config', 'vitest.config.unit.ts', '--changed', ctx.baseSha, '--passWithNoTests'],
      ctx.worktreeDir
    );
    if (res.status !== 0) {
      return {
        gate: 'unit-tests',
        status: 'failed',
        durationMs: Date.now() - started,
        summary: `Transitive changed Vitest unit suites failed (exit ${res.status})`,
        details: { mode: 'vitest-changed', baseSha: ctx.baseSha },
        output: trimOutput(res.stdout, res.stderr),
      };
    }

    const extraAffected = findAffectedUnitTests(ctx.worktreeDir, ctx.baseSha).filter(
      isExcludedFromUnitConfig
    );
    if (extraAffected.length > 0) {
      const extraRes = runCommand(vitestBin, ['run', ...extraAffected], ctx.worktreeDir);
      if (extraRes.status !== 0) {
        return {
          gate: 'unit-tests',
          status: 'failed',
          durationMs: Date.now() - started,
          summary: `Extra affected Vitest suites failed (exit ${extraRes.status})`,
          details: {
            mode: 'vitest-changed+extra',
            baseSha: ctx.baseSha,
            extraAffected,
          },
          output: trimOutput(extraRes.stdout, extraRes.stderr),
        };
      }
    }

    return {
      gate: 'unit-tests',
      status: 'passed',
      durationMs: Date.now() - started,
      summary:
        extraAffected.length > 0
          ? `Transitive changed Vitest unit suites + ${extraAffected.length} extra suite(s) passed`
          : 'Transitive changed Vitest unit suites passed',
      details: {
        mode: extraAffected.length > 0 ? 'vitest-changed+extra' : 'vitest-changed',
        baseSha: ctx.baseSha,
        ...(extraAffected.length > 0 ? { extraAffected } : {}),
      },
    };
  }

  const affected = findAffectedUnitTests(ctx.worktreeDir, ctx.baseSha);
  if (affected.length === 0) {
    return {
      gate: 'unit-tests',
      status: 'passed',
      durationMs: Date.now() - started,
      summary: 'No affected Vitest suites for combined diff',
      details: { affectedFiles: [] },
    };
  }

  const res = runCommand(vitestBin, ['run', ...affected], ctx.worktreeDir);
  return {
    gate: 'unit-tests',
    status: res.status === 0 ? 'passed' : 'failed',
    durationMs: Date.now() - started,
    summary:
      res.status === 0
        ? `Affected Vitest suites passed (${affected.length} file(s))`
        : `Affected Vitest suites failed (exit ${res.status})`,
    details: { affectedFiles: affected },
    ...(res.status !== 0 ? { output: trimOutput(res.stdout, res.stderr) } : {}),
  };
}

export function runDefaultGate(ctx: GateExecutionContext): GateResult {
  const scripts = readPackageScripts(ctx.worktreeDir);
  if (ctx.gate === 'typecheck') return runTypecheckGate(ctx, scripts);
  if (ctx.gate === 'quality-arch') return runQualityArchGate(ctx, scripts);
  if (ctx.gate === 'flags-dump') return runFlagsDumpGate(ctx, scripts);
  if (ctx.gate === 'firestore-indexes-drift') return runFirestoreIndexesDriftGate(ctx);
  if (ctx.gate === 'autonomy-lanes') return runAutonomyLanesGate(ctx);
  return runUnitTestsGate(ctx);
}
