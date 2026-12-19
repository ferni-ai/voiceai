#!/usr/bin/env npx tsx
/**
 * Repo-Portable Local Verification Runner for Autonomous Agents.
 * Usage: npx tsx scripts/agents/verify-local.ts [--base origin/main] [--format json|markdown] [--dry-run] [--skip-slow]
 * @module scripts/agents/verify-local
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';

export type AutonomyLane = 'crisis' | 'privacy' | 'evaluator';
export type VerifyStepStatus = 'pass' | 'fail' | 'skipped';

export interface AutonomyPolicyShape {
  readonly version: number;
  readonly lanes: {
    readonly crisis: { readonly paths: readonly string[] };
    readonly privacy: { readonly paths: readonly string[]; readonly pathPattern: string };
    readonly evaluator: { readonly paths: readonly string[] };
  };
}
export interface LaneClassification {
  readonly crisis: readonly string[];
  readonly privacy: readonly string[];
  readonly evaluator: readonly string[];
  readonly activeLanes: readonly AutonomyLane[];
  readonly safeForAutonomousMerge: boolean;
}
export interface VerifyStepResult {
  readonly name: string;
  readonly command: string;
  readonly status: VerifyStepStatus;
  readonly durationMs: number;
  readonly exitCode: number | null;
  readonly summary: string;
  readonly outputTail?: string;
}
export interface VerifyLocalReport {
  readonly ok: boolean;
  readonly baseRef: string;
  readonly dryRun: boolean;
  readonly changedFiles: readonly string[];
  readonly lanes: LaneClassification;
  readonly targetedTests: readonly string[];
  readonly steps: readonly VerifyStepResult[];
  readonly totalDurationMs: number;
}
export interface VerifyCliOptions { readonly baseRef: string; readonly format: 'json' | 'markdown'; readonly dryRun: boolean; readonly skipSlow: boolean }
export interface CommandOutcome { readonly exitCode: number; readonly stdout: string; readonly stderr: string; readonly durationMs: number }
export interface VerifyLocalDependencies {
  readonly cwd?: string;
  readonly baseRef?: string;
  readonly dryRun?: boolean;
  readonly skipSlow?: boolean;
  readonly detectFiles?: (cwd: string, baseRef: string) => readonly string[];
  readonly loadPolicy?: (cwd: string) => AutonomyPolicyShape;
  readonly exists?: (relPath: string) => boolean;
  readonly listDir?: (relDir: string) => readonly string[];
  readonly execCommand?: (cmd: string, args: readonly string[], cwd: string) => CommandOutcome;
}

export function parseVerifyArgs(argv: readonly string[]): VerifyCliOptions {
  let baseRef = 'origin/main';
  let format: 'json' | 'markdown' = 'json';
  let dryRun = false;
  let skipSlow = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (arg === '--dry-run') dryRun = true;
    else if (arg === '--skip-slow') skipSlow = true;
    else if (arg.startsWith('--base=')) baseRef = arg.slice(7) || baseRef;
    else if (arg === '--base' && argv[i + 1]) baseRef = argv[++i] ?? baseRef;
    else if (arg === '--format=markdown') format = 'markdown';
    else if (arg === '--format=json') format = 'json';
    else if (arg === '--format' && argv[i + 1]) { const n = argv[++i]; if (n === 'markdown' || n === 'json') format = n; }
  }
  return { baseRef, format, dryRun, skipSlow };
}

export const globToRegExp = (glob: string): RegExp =>
  new RegExp(
    `^${glob
      .split(/(\*\*\/|\*\*|\*|\?)/)
      .map((p) => (p === '**/' ? '(.*/)?' : p === '**' ? '.*' : p === '*' ? '[^/]*' : p === '?' ? '[^/]' : p.replace(/[.+^${}()|[\]\\]/g, '\\$&')))
      .join('')}$`
  );

export function matchesPathGlobs(filePath: string, globs: readonly string[]): boolean {
  const norm = filePath.replace(/\\/g, '/');
  if (globs.some((g) => g.startsWith('!') && globToRegExp(g.slice(1)).test(norm))) return false;
  return globs.some((g) => !g.startsWith('!') && globToRegExp(g).test(norm));
}

export function classifyAutonomyLanes(changedFiles: readonly string[], policy: AutonomyPolicyShape): LaneClassification {
  const privacyRe = new RegExp(policy.lanes.privacy.pathPattern, 'i');
  const crisis = changedFiles.filter((f) => matchesPathGlobs(f, policy.lanes.crisis.paths));
  const privacy = changedFiles.filter((f) => matchesPathGlobs(f, policy.lanes.privacy.paths) && privacyRe.test(f));
  const evaluator = changedFiles.filter((f) => matchesPathGlobs(f, policy.lanes.evaluator.paths));
  const activeLanes: AutonomyLane[] = [
    ...(crisis.length > 0 ? (['crisis'] as const) : []),
    ...(privacy.length > 0 ? (['privacy'] as const) : []),
    ...(evaluator.length > 0 ? (['evaluator'] as const) : []),
  ];
  return { crisis, privacy, evaluator, activeLanes, safeForAutonomousMerge: crisis.length === 0 && evaluator.length === 0 };
}

const UNIT_TEST_RE = /^(?:src\/.*\/__tests__\/.*\.test\.ts|scripts\/.*\/__tests__\/.*\.test\.(?:ts|mjs)|scripts\/.*\.test\.mjs|src\/tests\/voice-eval\/.*\.test\.ts|tests\/synthetic\/.*\.test\.ts)$/;
const isUnitTest = (p: string): boolean => UNIT_TEST_RE.test(p) && !/\.(?:integration|emulator)\.test\.(?:ts|mjs)$/.test(p);

export function discoverTargetedUnitTests(changedFiles: readonly string[], exists: (relPath: string) => boolean, listDir: (relDir: string) => readonly string[]): string[] {
  const found = new Set<string>();
  for (const raw of changedFiles) {
    const file = raw.replace(/\\/g, '/');
    if (isUnitTest(file) && exists(file)) { found.add(file); continue; }
    if (!/\.(?:ts|tsx|mjs)$/.test(file) || (!file.startsWith('src/') && !file.startsWith('scripts/'))) continue;
    const testDir = posix.join(dirname(file).replace(/\\/g, '/'), '__tests__');
    const stem = basename(file).replace(/\.(?:ts|tsx|mjs)$/, '');
    for (const ext of ['.test.ts', '.test.mjs']) {
      const direct = posix.join(testDir, `${stem}${ext}`);
      if (isUnitTest(direct) && exists(direct)) found.add(direct);
    }
    for (const entry of listDir(testDir)) {
      const cand = posix.join(testDir, entry);
      if (isUnitTest(cand) && exists(cand)) found.add(cand);
    }
  }
  return [...found].sort();
}

export function detectChangedFiles(cwd: string, baseRef: string): string[] {
  if (!baseRef.trim() || baseRef.startsWith('-')) {
    throw new Error(`Invalid git baseRef (must not be empty or start with '-'): ${baseRef}`);
  }
  const files = new Set<string>();
  for (const args of [['diff', '--name-only', `${baseRef}...HEAD`], ['diff', '--cached', '--name-only'], ['diff', '--name-only'], ['ls-files', '--others', '--exclude-standard']]) {
    const out = execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    for (const line of out.split('\n')) if (line.trim()) files.add(line.trim());
  }
  return [...files].sort();
}

export const loadAutonomyPolicy = (cwd: string): AutonomyPolicyShape =>
  JSON.parse(readFileSync(join(cwd, 'scripts', 'ci', 'autonomy-policy.json'), 'utf8')) as AutonomyPolicyShape;

function defaultExec(cmd: string, args: readonly string[], cwd: string): CommandOutcome {
  const t0 = Date.now();
  const res = spawnSync(cmd, [...args], { cwd, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const durationMs = Date.now() - t0;
  return res.error
    ? { exitCode: 1, stdout: res.stdout ?? '', stderr: res.error.message, durationMs }
    : { exitCode: res.status ?? 1, stdout: res.stdout ?? '', stderr: res.stderr ?? '', durationMs };
}

export function runLocalVerification(deps: VerifyLocalDependencies = {}): VerifyLocalReport {
  const t0 = Date.now();
  const cwd = deps.cwd ?? process.cwd();
  const baseRef = deps.baseRef ?? 'origin/main';
  const dryRun = deps.dryRun ?? false;
  const skipSlow = deps.skipSlow ?? false;
  const exists = deps.exists ?? ((p: string) => existsSync(join(cwd, p)));
  const listDir = deps.listDir ?? ((d: string) => (existsSync(join(cwd, d)) ? readdirSync(join(cwd, d)) : []));
  const execCommand = deps.execCommand ?? defaultExec;
  const changedFiles = [...(deps.detectFiles ?? detectChangedFiles)(cwd, baseRef)];
  const lanes = classifyAutonomyLanes(changedFiles, (deps.loadPolicy ?? loadAutonomyPolicy)(cwd));
  const targetedTests = discoverTargetedUnitTests(changedFiles, exists, listDir);

  const plan = [
    { name: 'targeted-unit-tests', cmd: 'pnpm', args: ['exec', 'vitest', 'run', '--config', 'vitest.config.unit.ts', ...targetedTests], skipReason: targetedTests.length === 0 ? 'no matching unit tests for changed files' : undefined },
    { name: 'voice-twin', cmd: 'pnpm', args: ['exec', 'tsx', 'scripts/voice-twin/run.ts', '--trials=3', '--compact'] },
    { name: 'quality:arch', cmd: 'pnpm', args: ['quality:arch'] },
    { name: 'quality:format', cmd: 'pnpm', args: ['quality:format'] },
    { name: 'quality:decisions', cmd: 'pnpm', args: ['quality:decisions'] },
    { name: 'typecheck', cmd: 'pnpm', args: ['typecheck'], skipReason: skipSlow ? 'skipped via --skip-slow' : undefined },
  ];

  const steps: VerifyStepResult[] = plan.map((step) => {
    const command = `${step.cmd} ${step.args.join(' ')}`;
    if (step.skipReason || dryRun) return { name: step.name, command, status: 'skipped', durationMs: 0, exitCode: null, summary: step.skipReason ?? 'dry-run (planned)' };
    const out = execCommand(step.cmd, step.args, cwd);
    const ok = out.exitCode === 0;
    const tail = `${out.stdout}\n${out.stderr}`.trim().split('\n').slice(-12).join('\n').slice(-1200) || undefined;
    return { name: step.name, command, status: ok ? 'pass' : 'fail', durationMs: out.durationMs, exitCode: out.exitCode, summary: ok ? 'passed' : `failed (exit ${out.exitCode})`, outputTail: ok ? undefined : tail };
  });

  return { ok: steps.every((s) => s.status !== 'fail'), baseRef, dryRun, changedFiles, lanes, targetedTests, steps, totalDurationMs: Date.now() - t0 };
}

export function formatMarkdownReport(report: VerifyLocalReport): string {
  const rows = report.steps.map((s) => `| \`${s.name}\` | ${s.status.toUpperCase()} | ${s.durationMs} ms | ${s.summary} |`);
  return [
    `# Local Verification Report (${report.ok ? 'PASS' : 'FAIL'})`, '',
    `- **Base ref:** \`${report.baseRef}\` | **Changed files:** ${report.changedFiles.length} | **Active lanes:** ${report.lanes.activeLanes.join(', ') || 'none'}`,
    `- **Autonomous merge lane check:** ${report.lanes.safeForAutonomousMerge ? 'clear' : 'requires lane approval'} | **Targeted unit tests:** ${report.targetedTests.length} | **Duration:** ${report.totalDurationMs} ms`, '',
    '| Step | Status | Duration | Summary |', '| --- | --- | ---: | --- |', ...rows, '',
  ].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const opts = parseVerifyArgs(process.argv.slice(2));
  const report = runLocalVerification({ baseRef: opts.baseRef, dryRun: opts.dryRun, skipSlow: opts.skipSlow });
  process.stdout.write(opts.format === 'markdown' ? formatMarkdownReport(report) : `${JSON.stringify(report, null, 2)}\n`);
  process.exit(report.ok ? 0 : 1);
}
