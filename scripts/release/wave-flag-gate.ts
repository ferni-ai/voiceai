import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import type { GateExecutionContext, GateResult } from './wave-integration-types.ts';

const CMD_MAX_BUFFER = 64 * 1024 * 1024;
const MAX_OUTPUT_CHARS = 4000;
const MANIFEST_KEY_RE = /^\s+([A-Z][A-Z0-9_]{1,})\s*:\s*\{/gm;
const FLAG_FILE_EXPORT_RE = /^\s*export\s+const\s+([A-Z][A-Z0-9_]{1,})\b/gm;
const FLAG_FILENAME_RE = /^([A-Z][A-Z0-9_]+)\.ts$/;

export interface DuplicateFlagFinding {
  readonly key: string;
  readonly locations: readonly string[];
}

function runPnpm(
  args: readonly string[],
  cwd: string
): { status: number; stdout: string; stderr: string } {
  const res = spawnSync('pnpm', args, { cwd, encoding: 'utf8', maxBuffer: CMD_MAX_BUFFER });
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

function parseJsonPayload(stdout: string): Record<string, unknown> | null {
  const start = stdout.indexOf('{');
  const end = stdout.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) return null;
  try {
    const parsed: unknown = JSON.parse(stdout.slice(start, end + 1));
    return parsed !== null && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function collectManifestFlagKeys(
  worktreeDir: string,
  configDir: string,
  record: (key: string, relPath: string) => void
): void {
  for (const entry of readdirSync(configDir)) {
    if (!/^flag-manifest.*\.ts$/.test(entry) || /\.(test|spec|d)\.ts$/.test(entry)) continue;
    const fullPath = join(configDir, entry);
    const relPath = relative(worktreeDir, fullPath);
    const content = readFileSync(fullPath, 'utf8');
    for (const match of content.matchAll(MANIFEST_KEY_RE)) {
      if (match[1]) record(match[1], relPath);
    }
  }
}

function collectFlagDirKeys(
  worktreeDir: string,
  flagsDir: string,
  record: (key: string, relPath: string) => void
): void {
  if (!existsSync(flagsDir)) return;
  for (const entry of readdirSync(flagsDir)) {
    if (entry === 'index.generated.ts' || /\.(test|spec|d)\.ts$/.test(entry)) continue;
    const fullPath = join(flagsDir, entry);
    const relPath = relative(worktreeDir, fullPath);
    const content = readFileSync(fullPath, 'utf8');
    const keysInFile = new Set<string>();
    const fileMatch = FLAG_FILENAME_RE.exec(entry);
    if (fileMatch?.[1]) keysInFile.add(fileMatch[1]);
    for (const match of content.matchAll(FLAG_FILE_EXPORT_RE)) {
      if (match[1]) keysInFile.add(match[1]);
    }
    for (const key of keysInFile) record(key, relPath);
  }
}

/**
 * Scans `src/config/flag-manifest*.ts` and `src/config/flags/*.ts` for duplicate flag
 * keys declared across files (or twice in the same manifest file), catching silent JS
 * spread overwrites as well as legacy-vs-file collisions.
 */
export function scanDuplicateFlagKeys(worktreeDir: string): readonly DuplicateFlagFinding[] {
  const configDir = join(worktreeDir, 'src', 'config');
  if (!existsSync(configDir)) return [];

  const occurrences = new Map<string, string[]>();
  const record = (key: string, relPath: string): void => {
    const list = occurrences.get(key) ?? [];
    list.push(relPath);
    occurrences.set(key, list);
  };

  collectManifestFlagKeys(worktreeDir, configDir, record);
  collectFlagDirKeys(worktreeDir, join(configDir, 'flags'), record);

  const duplicates: DuplicateFlagFinding[] = [];
  for (const [key, locations] of occurrences.entries()) {
    if (locations.length > 1) {
      duplicates.push({ key, locations: [...locations].sort() });
    }
  }
  return duplicates.sort((a, b) => a.key.localeCompare(b.key));
}

function executeFlagsDumpDeterminism(
  worktreeDir: string,
  scripts: Readonly<Record<string, string>>,
  started: number
): GateResult {
  if (scripts['gen:lists']) {
    const genRes = runPnpm(['run', 'gen:lists'], worktreeDir);
    if (genRes.status !== 0) {
      return {
        gate: 'flags-dump',
        status: 'failed',
        durationMs: Date.now() - started,
        summary: `pnpm gen:lists failed (exit ${genRes.status})`,
        output: trimOutput(genRes.stdout, genRes.stderr),
      };
    }
  }

  const run1 = runPnpm(['run', 'flags:dump'], worktreeDir);
  if (run1.status !== 0) {
    return {
      gate: 'flags-dump',
      status: 'failed',
      durationMs: Date.now() - started,
      summary: `pnpm flags:dump failed (exit ${run1.status})`,
      output: trimOutput(run1.stdout, run1.stderr),
    };
  }

  const run2 = runPnpm(['run', 'flags:dump'], worktreeDir);
  if (run2.status !== 0) {
    return {
      gate: 'flags-dump',
      status: 'failed',
      durationMs: Date.now() - started,
      summary: `pnpm flags:dump determinism rerun failed (exit ${run2.status})`,
      output: trimOutput(run2.stdout, run2.stderr),
    };
  }

  const parsed1 = parseJsonPayload(run1.stdout);
  const parsed2 = parseJsonPayload(run2.stdout);
  if (!parsed1 || !parsed2) {
    return {
      gate: 'flags-dump',
      status: 'failed',
      durationMs: Date.now() - started,
      summary: 'pnpm flags:dump produced non-JSON output',
      output: trimOutput(run1.stdout, run1.stderr),
    };
  }

  const keysSorted = parsed1.keysSorted === true;
  const deterministic = JSON.stringify(parsed1) === JSON.stringify(parsed2);
  if (!keysSorted || !deterministic) {
    return {
      gate: 'flags-dump',
      status: 'failed',
      durationMs: Date.now() - started,
      summary: !keysSorted
        ? 'FLAG_MANIFEST keys are not sorted'
        : 'pnpm flags:dump output is non-deterministic across consecutive runs',
      details: { first: parsed1, second: parsed2 },
    };
  }

  return {
    gate: 'flags-dump',
    status: 'passed',
    durationMs: Date.now() - started,
    summary: `flags:dump verified (${String(parsed1.count)} flags, deterministic, 0 duplicates)`,
    details: parsed1,
  };
}

export function runFlagsDumpGate(
  ctx: GateExecutionContext,
  scripts: Readonly<Record<string, string>>
): GateResult {
  const started = Date.now();
  const duplicates = scanDuplicateFlagKeys(ctx.worktreeDir);
  if (duplicates.length > 0) {
    const detail = duplicates.map((d) => `${d.key} (${d.locations.join(', ')})`).join('; ');
    return {
      gate: 'flags-dump',
      status: 'failed',
      durationMs: Date.now() - started,
      summary: `Duplicate flag key(s) detected: ${detail}`,
      details: { duplicates },
    };
  }

  if (!scripts['flags:dump']) {
    const hasFlagFiles =
      existsSync(join(ctx.worktreeDir, 'src', 'config', 'flags')) ||
      existsSync(join(ctx.worktreeDir, 'src', 'config', 'flag-manifest.ts'));
    return {
      gate: 'flags-dump',
      status: hasFlagFiles ? 'passed' : 'skipped',
      durationMs: Date.now() - started,
      summary: hasFlagFiles
        ? 'Static flag uniqueness scan passed (0 duplicates)'
        : 'No flags:dump script or flag manifest present',
    };
  }

  return executeFlagsDumpDeterminism(ctx.worktreeDir, scripts, started);
}
