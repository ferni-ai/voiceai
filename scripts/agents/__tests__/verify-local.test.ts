/**
 * Unit tests for the repo-portable local verification runner (verify-local).
 *
 * @module scripts/agents/__tests__/verify-local.test
 */

import { describe, expect, it } from 'vitest';
import {
  classifyAutonomyLanes,
  detectChangedFiles,
  discoverTargetedUnitTests,
  formatMarkdownReport,
  loadAutonomyPolicy,
  matchesPathGlobs,
  parseVerifyArgs,
  runLocalVerification,
  type AutonomyPolicyShape,
} from '../verify-local.js';

describe('verify-local repo-portable verification runner', () => {
  it('parses CLI flags cleanly', () => {
    expect(parseVerifyArgs([])).toEqual({
      baseRef: 'origin/main',
      format: 'json',
      dryRun: false,
      skipSlow: false,
    });

    expect(
      parseVerifyArgs(['--base', 'main', '--format=markdown', '--dry-run', '--skip-slow'])
    ).toEqual({
      baseRef: 'main',
      format: 'markdown',
      dryRun: true,
      skipSlow: true,
    });
  });

  it('classifies changed files against the real repo autonomy-policy.json', () => {
    const policy = loadAutonomyPolicy(process.cwd());

    const safeOnly = classifyAutonomyLanes(
      [
        'scripts/voice-twin/session-runner.ts',
        'scripts/agents/verify-local.ts',
        '.devcontainer/devcontainer.json',
      ],
      policy
    );
    expect(safeOnly.activeLanes).toEqual([]);
    expect(safeOnly.safeForAutonomousMerge).toBe(true);

    const mixed = classifyAutonomyLanes(
      [
        'scripts/voice-twin/types.ts',
        'scripts/autonomy/runner.ts',
        'src/services/identity/user-id.ts',
      ],
      policy
    );
    expect(mixed.evaluator).toEqual(['scripts/autonomy/runner.ts']);
    expect(mixed.privacy).toEqual(['src/services/identity/user-id.ts']);
    expect(mixed.crisis).toEqual([]);
    expect(mixed.safeForAutonomousMerge).toBe(false);
  });

  it('supports glob exclusions and synthetic lane policies', () => {
    expect(
      matchesPathGlobs('scripts/voice-eval/judge.ts', [
        'scripts/voice-eval/**',
        '!scripts/voice-eval/scenarios/**',
      ])
    ).toBe(true);
    expect(
      matchesPathGlobs('scripts/voice-eval/scenarios/demo.json', [
        'scripts/voice-eval/**',
        '!scripts/voice-eval/scenarios/**',
      ])
    ).toBe(false);

    const syntheticPolicy: AutonomyPolicyShape = {
      version: 1,
      lanes: {
        crisis: { paths: ['src/protected/**'] },
        privacy: { paths: ['src/**'], pathPattern: 'telemetry' },
        evaluator: { paths: ['scripts/eval-gate/**'] },
      },
    };
    const result = classifyAutonomyLanes(['src/protected/guard.ts'], syntheticPolicy);
    expect(result.crisis).toEqual(['src/protected/guard.ts']);
    expect(result.safeForAutonomousMerge).toBe(false);
  });

  it('discovers targeted unit tests for changed source and test files', () => {
    const existing = new Set([
      'scripts/voice-twin/__tests__/voice-twin.test.ts',
      'scripts/agents/__tests__/verify-local.test.ts',
      'src/services/actions/__tests__/action-gate.test.ts',
    ]);
    const dirEntries: Record<string, string[]> = {
      'scripts/voice-twin/__tests__': ['voice-twin.test.ts'],
      'scripts/agents/__tests__': ['verify-local.test.ts'],
      'src/services/actions/__tests__': ['action-gate.test.ts', 'action-gate.integration.test.ts'],
    };

    const tests = discoverTargetedUnitTests(
      [
        'scripts/voice-twin/session-runner.ts',
        'scripts/agents/__tests__/verify-local.test.ts',
        'src/services/actions/action-gate.ts',
        '.devcontainer/devcontainer.json',
      ],
      (p) => existing.has(p),
      (d) => dirEntries[d] ?? []
    );

    expect(tests).toEqual([
      'scripts/agents/__tests__/verify-local.test.ts',
      'scripts/voice-twin/__tests__/voice-twin.test.ts',
      'src/services/actions/__tests__/action-gate.test.ts',
    ]);
  });

  it('orchestrates steps, handles dry-run, and fails when any step exits non-zero', () => {
    const policy = loadAutonomyPolicy(process.cwd());
    const executed: string[] = [];

    const dry = runLocalVerification({
      baseRef: 'origin/main',
      dryRun: true,
      detectFiles: () => ['scripts/voice-twin/run.ts'],
      loadPolicy: () => policy,
      exists: (p) =>
        p === 'scripts/voice-twin/__tests__' ||
        p === 'scripts/voice-twin/__tests__/voice-twin.test.ts',
      listDir: () => ['voice-twin.test.ts'],
      execCommand: () => {
        throw new Error('dry-run must not execute commands');
      },
    });
    expect(dry.ok).toBe(true);
    expect(dry.steps.every((s) => s.status === 'skipped')).toBe(true);
    expect(dry.targetedTests).toEqual(['scripts/voice-twin/__tests__/voice-twin.test.ts']);

    const passing = runLocalVerification({
      baseRef: 'origin/main',
      skipSlow: true,
      detectFiles: () => ['scripts/voice-twin/run.ts'],
      loadPolicy: () => policy,
      exists: () => false,
      listDir: () => [],
      execCommand: (cmd, args) => {
        executed.push(`${cmd} ${args.join(' ')}`);
        return { exitCode: 0, stdout: 'ok', stderr: '', durationMs: 12 };
      },
    });
    expect(passing.ok).toBe(true);
    expect(passing.steps.find((s) => s.name === 'targeted-unit-tests')?.status).toBe('skipped');
    expect(passing.steps.find((s) => s.name === 'typecheck')?.status).toBe('skipped');
    expect(executed.length).toBe(4);

    const failing = runLocalVerification({
      baseRef: 'origin/main',
      detectFiles: () => ['scripts/voice-twin/run.ts'],
      loadPolicy: () => policy,
      exists: () => false,
      listDir: () => [],
      execCommand: (_cmd, args) => {
        if (args.includes('quality:arch')) {
          return { exitCode: 1, stdout: '', stderr: 'architecture violation', durationMs: 25 };
        }
        return { exitCode: 0, stdout: 'ok', stderr: '', durationMs: 10 };
      },
    });
    expect(failing.ok).toBe(false);
    const failedStep = failing.steps.find((s) => s.name === 'quality:arch');
    expect(failedStep?.status).toBe('fail');
    expect(failedStep?.outputTail).toContain('architecture violation');

    const md = formatMarkdownReport(failing);
    expect(md).toContain('# Local Verification Report (FAIL)');
    expect(md).toContain('| `quality:arch` | FAIL |');
  });

  it('rejects option-like or empty git baseRef values to prevent option injection', () => {
    expect(() => detectChangedFiles(process.cwd(), '--output=/tmp/x')).toThrow(/Invalid git baseRef/);
    expect(() => detectChangedFiles(process.cwd(), '-n')).toThrow(/Invalid git baseRef/);
    expect(() => detectChangedFiles(process.cwd(), '   ')).toThrow(/Invalid git baseRef/);
  });
});
