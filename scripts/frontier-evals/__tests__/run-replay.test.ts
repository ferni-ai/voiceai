import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  parseReplayArgs,
  parseReplayEpisodes,
  parseReplayPolicy,
  replayFromFiles,
} from '../run-replay.js';

const turn = {
  turnIndex: 1,
  expectedToolId: 'getWeatherForecast',
  baselineToolId: null,
  candidateToolId: 'getWeatherForecast',
  candidateConfidence: 0.92,
  candidateActionTier: 'T0_READ_ONLY',
  baselineLatencyMs: 620,
  speculativeLatencySavedMs: 180,
  kvCacheHitRatio: 0.9,
};
const line = (t: Record<string, unknown>): string =>
  JSON.stringify({ episodeId: 'ep-1', turns: [t] });

describe('run-replay arguments', () => {
  it('refuses a trace path that names a held-out set, in any case', () => {
    expect(() =>
      parseReplayArgs(['--traces', 'runs/Held-Out/episodes.jsonl', '--policy', 'policy.json'])
    ).toThrow('refused: runs/Held-Out/episodes.jsonl names a sealed or held-out set');
  });

  it('takes both paths as given when neither is sealed', () => {
    expect(parseReplayArgs(['--policy', 'p.json', '--traces', 'runs/episodes.jsonl'])).toEqual({
      traces: 'runs/episodes.jsonl',
      policy: 'p.json',
    });
  });

  it('has no default path: both flags are required, each with a value', () => {
    expect(() => parseReplayArgs([])).toThrow('usage:');
    expect(() => parseReplayArgs(['--traces', 'runs/episodes.jsonl'])).toThrow('usage:');
    expect(() => parseReplayArgs(['--traces', '--policy', 'p.json'])).toThrow('usage:');
  });
});

describe('run-replay input', () => {
  it('reads one episode per non-blank line', () => {
    const eps = parseReplayEpisodes(`${line(turn)}\n\n${line({ ...turn, turnIndex: 2 })}\n`);
    expect(eps.map((e) => e.turns[0]?.turnIndex)).toEqual([1, 2]);
  });

  it('refuses a misspelt field instead of dropping it, and names the line', () => {
    const { kvCacheHitRatio, ...rest } = turn;
    expect(() => parseReplayEpisodes(line({ ...rest, kvCacheHitRate: kvCacheHitRatio }))).toThrow(
      'line 1: turns[0]: unknown field kvCacheHitRate'
    );
  });

  it('refuses an unknown action tier and a number given as text', () => {
    expect(() => parseReplayEpisodes(line({ ...turn, candidateActionTier: 'T9' }))).toThrow(
      'line 1: turns[0].candidateActionTier must be an action tier'
    );
    expect(() => parseReplayEpisodes(line({ ...turn, baselineLatencyMs: '620' }))).toThrow(
      'line 1: turns[0].baselineLatencyMs must be a finite number'
    );
  });

  it('needs a policyId and refuses a wrongly typed policy field', () => {
    expect(() => parseReplayPolicy('{"minF1Score":0.8}')).toThrow('policyId');
    expect(() => parseReplayPolicy('{"policyId":"p","minF1Score":"0.8"}')).toThrow(
      'policy.minF1Score must be a finite number or unset'
    );
    expect(parseReplayPolicy('{"policyId":" p ","minF1Score":0.9}')).toEqual({
      policyId: 'p',
      minF1Score: 0.9,
    });
  });
});

describe('run-replay files', () => {
  let dir = '';
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('refuses a plain-named link that leads into a held-out set', () => {
    dir = mkdtempSync(join(tmpdir(), 'replay-'));
    mkdirSync(join(dir, 'heldout'));
    const target = join(dir, 'heldout', 'episodes.jsonl');
    writeFileSync(target, `${line(turn)}\n`);
    const link = join(dir, 'plain.jsonl'); // the name says nothing; the real path does
    symlinkSync(target, link);
    expect(() => parseReplayArgs(['--traces', link, '--policy', 'p.json'])).toThrow(
      `refused: ${link} names a sealed or held-out set`
    );
  });

  it('replays the trace file against the policy file', () => {
    dir = mkdtempSync(join(tmpdir(), 'replay-'));
    const traces = join(dir, 'episodes.jsonl');
    const policy = join(dir, 'policy.json');
    writeFileSync(traces, `${line(turn)}\n`);
    writeFileSync(policy, '{"policyId":"candidate-v1"}');
    const report = replayFromFiles({ traces, policy });
    expect(report).toMatchObject({
      policyId: 'candidate-v1',
      turnCount: 1,
      f1Score: 1,
      estimatedLatencySavedMs: 180,
      gateDecision: 'promote',
    });
  });
});
