import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  exitCodeForDecision,
  loadScorePayloads,
  parseCanaryVerdictArgs,
  runCanaryVerdictCli,
} from '../voice-canary-verdict.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'voice-canary-cli-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  }
});

describe('voice-canary-verdict CLI', () => {
  it('maps decisions to exact CI exit codes (0 promote, 2 hold, 1 rollback)', () => {
    expect(exitCodeForDecision('promote')).toBe(0);
    expect(exitCodeForDecision('hold')).toBe(2);
    expect(exitCodeForDecision('rollback')).toBe(1);
  });

  it('loads real score.json files, exits 0 on promote, and writes --out JSON', () => {
    const dir = makeTempDir();
    const baseFile = join(dir, 'long-day-base.score.json');
    const candFile = join(dir, 'long-day-v29.score.json');
    const outFile = join(dir, 'verdict.json');

    writeFileSync(
      baseFile,
      JSON.stringify({
        replyDelayMs: { p50: 1859, p90: 2150, n: 4 },
        audibleFalseStarts: 0,
        markupInCaptions: 0,
        gate: { passed: 17, total: 17 },
      })
    );
    writeFileSync(
      candFile,
      JSON.stringify({
        replyDelayMs: { p50: 1750, p90: 2010, n: 4 },
        audibleFalseStarts: 0,
        markupInCaptions: 0,
        gate: { passed: 17, total: 17 },
      })
    );

    const parsedArgs = parseCanaryVerdictArgs([
      '--baseline',
      baseFile,
      '--candidate',
      candFile,
      '--out',
      outFile,
    ]);
    expect(parsedArgs.minRuns).toBe(1);
    expect(loadScorePayloads([candFile])[0]?.scenario).toBe('long-day-v29');

    let stdout = '';
    let stderr = '';
    const res = runCanaryVerdictCli(
      ['--baseline', baseFile, '--candidate', candFile, '--out', outFile, '--markdown'],
      { stdout: (s) => (stdout += s), stderr: (s) => (stderr += s) }
    );

    expect(stderr).toBe('');
    expect(res.exitCode).toBe(0);
    expect(res.evaluation?.decision).toBe('promote');
    expect(stdout).toContain('**PROMOTE**');
    const written = JSON.parse(readFileSync(outFile, 'utf8')) as { decision: string };
    expect(written.decision).toBe('promote');
  });

  it('exits 1 on rollback and exits 2 on hold when --min-runs is not met', () => {
    const dir = makeTempDir();
    const baseFile = join(dir, 'base.score.json');
    const badCandFile = join(dir, 'bad.score.json');
    const goodCandFile = join(dir, 'good.score.json');

    writeFileSync(baseFile, JSON.stringify({ replyDelayMs: { p50: 1789, p90: 2050 } }));
    writeFileSync(badCandFile, JSON.stringify({ replyDelayMs: { p50: 2554, p90: 2900 } }));
    writeFileSync(goodCandFile, JSON.stringify({ replyDelayMs: { p50: 1720, p90: 1980 } }));

    let out = '';
    const rollback = runCanaryVerdictCli(
      ['--baseline', baseFile, '--candidate', badCandFile, '--json'],
      { stdout: (s) => (out += s), stderr: () => {} }
    );
    expect(rollback.exitCode).toBe(1);
    expect((JSON.parse(out) as { decision: string }).decision).toBe('rollback');

    let holdOut = '';
    const hold = runCanaryVerdictCli(
      ['--baseline', baseFile, '--candidate', goodCandFile, '--min-runs', '2', '--json'],
      { stdout: (s) => (holdOut += s), stderr: () => {} }
    );
    expect(hold.exitCode).toBe(2);
    expect((JSON.parse(holdOut) as { diagnosticTags: string[] }).diagnosticTags).toContain(
      'insufficient_evidence'
    );
  });
});
