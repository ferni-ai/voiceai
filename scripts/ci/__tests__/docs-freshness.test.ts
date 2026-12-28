/**
 * CI Doc-Freshness & Agent-Instruction Integrity Gate.
 *
 * Mechanically enforces:
 *   1. Zero broken relative file links in root/index docs and agent instruction files.
 *   2. Zero forbidden stale instructions in agent instruction files (.claude/, .cursor/, AGENTS.md, CLAUDE.md).
 *   3. docs/decisions/register.md remains linked from AGENTS.md, README.md, and docs/README.md.
 *   4. CLAUDE.md size ratchet: no CLAUDE.md over 500 lines, and slimmed CLAUDE.md files stay <= 150 lines.
 *   5. SCRIPTS.md stays free of `npm run` and retired script names (`token-server`, `build:electron`).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateScriptsDoc } from '../../docs/generate-scripts-doc.js';

const REPO_ROOT = resolve(__dirname, '..', '..', '..');
const read = (relPath: string): string => readFileSync(join(REPO_ROOT, relPath), 'utf8');

const LOCAL_CLAUDE_FILE = /^\.claude\/(?:.*\.local\.[^/]+|launch\.json)$/;

/**
 * Tracked files plus untracked ones git does not ignore (matches held-sets-stay-off-repo.test.ts),
 * using lstatSync so symlinks, worktrees, and local files under .claude/ are skipped.
 */
function walkFiles(relDir: string, predicate: (relPath: string) => boolean): string[] {
  const args = ['ls-files', '-z', '--cached', '--others', '--exclude-standard'];
  if (relDir) args.push('--', relDir);
  return execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 1 << 24 })
    .split('\0')
    .filter((relPath) => {
      if (!relPath || LOCAL_CLAUDE_FILE.test(relPath) || !predicate(relPath)) return false;
      try {
        return lstatSync(join(REPO_ROOT, relPath)).isFile();
      } catch {
        return false;
      }
    })
    .sort();
}

/** Extract relative file targets from markdown links `[label](target)` outside fenced code blocks. */
export function extractRelativeMarkdownLinks(markdown: string): string[] {
  const links: string[] = [];
  const lines = markdown.split('\n');
  let inFence = false;
  const linkRe = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    for (const match of line.matchAll(linkRe)) {
      const raw = match[1];
      if (
        !raw ||
        raw.startsWith('#') ||
        /^(?:https?:|mailto:|tel:|data:)/i.test(raw) ||
        /[<>{}*$]/.test(raw)
      ) {
        continue;
      }
      const cleanPath = raw.split('#')[0]?.split('?')[0] ?? '';
      if (cleanPath) links.push(cleanPath);
    }
  }
  return links;
}

/** Check relative markdown links in a file and return any broken targets. */
export function findBrokenRelativeLinks(relFilePath: string, content: string): string[] {
  const fileDir = dirname(join(REPO_ROOT, relFilePath));
  const broken: string[] = [];
  for (const target of extractRelativeMarkdownLinks(content)) {
    const resolved = resolve(fileDir, target);
    if (!existsSync(resolved)) {
      broken.push(`${relFilePath} -> ${target}`);
    }
  }
  return broken;
}

/** Check backticked repo-relative doc references (`docs/foo.md`) in agent instructions. */
export function findBrokenDocReferences(relFilePath: string, content: string): string[] {
  const broken: string[] = [];
  const lines = content.split('\n');
  let inFence = false;
  const docPathRe = /`((?:docs|\.claude|\.cursor)\/[A-Za-z0-9._/-]+\.(?:md|mdc|json))`/g;

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    for (const match of line.matchAll(docPathRe)) {
      const target = match[1];
      if (!target || /YYYY|<|>|\*/.test(target)) continue;
      if (!existsSync(join(REPO_ROOT, target))) {
        broken.push(`${relFilePath} -> \`${target}\``);
      }
    }
  }
  return broken;
}

const EXPLICIT_PROHIBITION = /\b(?:never|do not|don't|forbid(?:den)?)\b/i;

/** Scan an agent instruction file for forbidden stale instructions. */
export function findForbiddenAgentInstructions(relFilePath: string, content: string): string[] {
  const findings: string[] = [];
  const lines = content.split('\n');

  lines.forEach((line, index) => {
    const loc = `${relFilePath}:${index + 1}`;
    if (/\bnpm run\b/.test(line)) {
      findings.push(`${loc}: forbidden "npm run" (use pnpm)`);
    }
    if (
      (/(?:symlink.*node_modules|node_modules.*symlink)/i.test(line) ||
        /\bln\s+-s\b.*node_modules/.test(line)) &&
      !EXPLICIT_PROHIBITION.test(line)
    ) {
      findings.push(`${loc}: forbidden node_modules symlink instruction`);
    }
    if (/--no-verify/.test(line) && !EXPLICIT_PROHIBITION.test(line)) {
      findings.push(`${loc}: forbidden "--no-verify" instruction`);
    }
    if (/\b(?:pnpm|npm run)\s+token-server\b/.test(line)) {
      findings.push(`${loc}: retired "token-server" command`);
    }
    if (/"skip_gates"\s*:\s*true/.test(line)) {
      findings.push(`${loc}: forbidden "skip_gates": true`);
    }
    if (/\bdiagnose-ci-queue\b/.test(line)) {
      findings.push(`${loc}: reference to nonexistent skill "diagnose-ci-queue"`);
    }
  });

  return findings;
}

/** Check SCRIPTS.md for forbidden npm run or retired script names. */
export function findStaleScriptsDocEntries(content: string): string[] {
  const findings: string[] = [];
  const lines = content.split('\n');
  lines.forEach((line, index) => {
    const loc = `SCRIPTS.md:${index + 1}`;
    if (/\bnpm run\b/.test(line)) {
      findings.push(`${loc}: contains "npm run"`);
    }
    if (/\btoken-server\b/.test(line)) {
      findings.push(`${loc}: contains retired script "token-server"`);
    }
    if (/\bbuild:electron\b/.test(line)) {
      findings.push(`${loc}: contains retired script "build:electron"`);
    }
  });
  return findings;
}

const SLIMMED_CLAUDE_MD_FILES = [
  'src/speech/CLAUDE.md',
  'apps/web/CLAUDE.md',
  'src/tools/CLAUDE.md',
  'src/services/data-layer/CLAUDE.md',
  'apps/cli/CLAUDE.md',
  'src/utils/CLAUDE.md',
  'src/personality/CLAUDE.md',
  'src/intelligence/triggers/CLAUDE.md',
] as const;

const GLOBAL_CLAUDE_MD_MAX_LINES = 500;
const SLIMMED_CLAUDE_MD_MAX_LINES = 150;

describe('CI doc-freshness & agent-instruction integrity gate', () => {
  it('1. zero broken relative links in root docs, docs/README.md, agent instructions, and slimmed CLAUDE.md files', () => {
    const filesToCheck = [
      'README.md',
      'AGENTS.md',
      'CLAUDE.md',
      'SCRIPTS.md',
      'docs/README.md',
      'docs/testing/E2E-DEV-STACK.md',
      'docs/agent/fleet-rules.md',
      ...walkFiles('.claude/skills', (p) => p.endsWith('/SKILL.md')),
      ...walkFiles('.claude/agents', (p) => p.endsWith('.md')),
      ...walkFiles('.cursor/rules', (p) => p.endsWith('.mdc')),
      ...SLIMMED_CLAUDE_MD_FILES,
    ];

    expect(filesToCheck.length).toBeGreaterThanOrEqual(20);

    const broken: string[] = [];
    for (const relPath of filesToCheck) {
      const content = read(relPath);
      broken.push(...findBrokenRelativeLinks(relPath, content));
      broken.push(...findBrokenDocReferences(relPath, content));
    }

    expect(broken).toEqual([]);
  });

  it('1b. link checkers catch synthetic broken markdown links and doc references', () => {
    expect(
      findBrokenRelativeLinks('AGENTS.md', 'See [missing](./does-not-exist-xyz.md) for details.')
    ).toEqual(['AGENTS.md -> ./does-not-exist-xyz.md']);
    expect(
      findBrokenDocReferences('.cursor/rules/sample.mdc', 'Read `docs/audits/MISSING-FILE.md`.')
    ).toEqual(['.cursor/rules/sample.mdc -> `docs/audits/MISSING-FILE.md`']);
  });

  it('2. zero forbidden stale instructions in .claude/, .cursor/, AGENTS.md, and CLAUDE.md', () => {
    const instructionFiles = [
      'AGENTS.md',
      'CLAUDE.md',
      ...walkFiles('.claude', (p) => /\.(?:md|json|sh)$/.test(p)),
      ...walkFiles('.cursor', (p) => /\.(?:mdc|json)$/.test(p)),
    ];

    expect(instructionFiles.length).toBeGreaterThanOrEqual(15);

    const findings: string[] = [];
    for (const relPath of instructionFiles) {
      findings.push(...findForbiddenAgentInstructions(relPath, read(relPath)));
    }
    expect(findings).toEqual([]);

    const daemonConfig = JSON.parse(read('.claude/daemon-config.json')) as {
      skip_gates?: boolean;
    };
    expect(daemonConfig.skip_gates).toBe(false);
  });

  it('2b. forbidden-instruction matcher catches regressions while allowing explicit prohibitions', () => {
    const bad = [
      'Run `npm run dev` to start.',
      'Symlink `node_modules` into the worktree.',
      'Commit quickly with git commit --no-verify.',
      'Start `pnpm token-server` on port 3001.',
      '  "skip_gates": true,',
      'See the `diagnose-ci-queue` skill.',
    ].join('\n');
    expect(findForbiddenAgentInstructions('test.md', bad)).toHaveLength(6);

    const ok = [
      '- **Never skip git hooks** (`--no-verify`, `core.hooksPath`), not even for local commits.',
      'Never symlink another checkout node_modules directory.',
    ].join('\n');
    expect(findForbiddenAgentInstructions('test.md', ok)).toEqual([]);
  });

  it('3. docs/decisions/register.md exists and stays linked from AGENTS.md, README.md, and docs/README.md', () => {
    expect(existsSync(join(REPO_ROOT, 'docs/decisions/register.md'))).toBe(true);
    expect(read('AGENTS.md')).toContain('docs/decisions/register.md');
    expect(read('README.md')).toContain('docs/decisions/register.md');
    expect(read('docs/README.md')).toContain('decisions/register.md');
  });

  it('4. nested CLAUDE.md size ratchet: all <= 500 lines and slimmed 8 files <= 150 lines', () => {
    const allClaudeFiles = walkFiles('', (p) => p === 'CLAUDE.md' || p.endsWith('/CLAUDE.md'));
    expect(allClaudeFiles.length).toBeGreaterThan(20);

    const overGlobalCap: string[] = [];
    for (const relPath of allClaudeFiles) {
      const lineCount = read(relPath).split('\n').length;
      if (lineCount > GLOBAL_CLAUDE_MD_MAX_LINES) {
        overGlobalCap.push(`${relPath} (${lineCount} lines > ${GLOBAL_CLAUDE_MD_MAX_LINES})`);
      }
    }
    expect(overGlobalCap).toEqual([]);

    const overSlimCap: string[] = [];
    for (const relPath of SLIMMED_CLAUDE_MD_FILES) {
      const lineCount = read(relPath).split('\n').length;
      if (lineCount > SLIMMED_CLAUDE_MD_MAX_LINES) {
        overSlimCap.push(`${relPath} (${lineCount} lines > ${SLIMMED_CLAUDE_MD_MAX_LINES})`);
      }
    }
    expect(overSlimCap).toEqual([]);
  });

  it('5. SCRIPTS.md stays free of npm run and retired script names (token-server, build:electron)', () => {
    const scriptsDoc = read('SCRIPTS.md');
    expect(scriptsDoc.length).toBeGreaterThan(500);
    expect(findStaleScriptsDocEntries(scriptsDoc)).toEqual([]);

    // Synthetic regression check
    expect(
      findStaleScriptsDocEntries(
        '| `npm run dev` |\n| `pnpm token-server` |\n| `pnpm build:electron` |'
      )
    ).toHaveLength(3);

    // Generator produces pnpm-only output even when raw script body calls npm run
    const generated = generateScriptsDoc({
      dev: 'tsx src/agent.ts dev',
      quality: 'npm run typecheck && npm run lint',
    });
    expect(generated).toContain('`pnpm dev`');
    expect(generated).toContain('`pnpm quality`');
    expect(findStaleScriptsDocEntries(generated)).toEqual([]);
  });
});
