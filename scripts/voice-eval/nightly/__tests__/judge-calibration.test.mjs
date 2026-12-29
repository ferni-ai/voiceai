// The judge's scores against blind human scores, per dimension. Made-up calls and scores.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  calibrate,
  parseLabels,
  renderCalibration,
  sampleRows,
  TRUST,
} from '../judge-calibration.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'judge-calibration.mjs');
const MODEL = 'gemini-flash-lite';

/** n calls where the judge scores `judge(i)` and people `human(i)` on one dimension. */
function world(n, judge, human, dim = 'empathy', model = MODEL) {
  const verdicts = new Map();
  const labels = [];
  for (let i = 0; i < n; i++) {
    verdicts.set(`n1/c${i}`, { model, scores: { [dim]: judge(i) } });
    labels.push({ night: 'n1', call: `c${i}`, dim, score: human(i) });
  }
  return { labels, read: (night, call) => verdicts.get(`${night}/${call}`) ?? null };
}
const spread = (i) => 1 + (i % 5);

describe('calibrate', () => {
  it('trusts a dimension where people and the judge agree on enough calls', () => {
    const { labels, read } = world(TRUST.minN, spread, spread);
    expect(calibrate(labels, read)[MODEL].empathy).toMatchObject({
      n: TRUST.minN,
      exact: 1,
      adjacent: 1,
      spearman: 1,
      bias: 0,
      trusted: true,
    });
  });

  it('does not trust a judge that ranks calls like people but scores them two points higher', () => {
    const human = (i) => 1 + (i % 3);
    const { labels, read } = world(TRUST.minN, (i) => human(i) + 2, human);
    const d = calibrate(labels, read)[MODEL].empathy;
    expect(d).toMatchObject({ spearman: 1, adjacent: 0, bias: 2, trusted: false });
  });

  it('does not trust a judge whose ranking runs against the people, even within a point', () => {
    const { labels, read } = world(
      TRUST.minN,
      (i) => 3 - (i % 2),
      (i) => 2 + (i % 2)
    );
    const d = calibrate(labels, read)[MODEL].empathy;
    expect(d.adjacent).toBe(1);
    expect(d.spearman).toBe(-1);
    expect(d.trusted).toBe(false);
  });

  it('needs enough labelled calls before it trusts anything', () => {
    const { labels, read } = world(TRUST.minN - 1, spread, spread);
    expect(calibrate(labels, read)[MODEL].empathy.trusted).toBe(false);
  });

  it('keeps each judge model apart and skips labels with no verdict', () => {
    const a = world(3, spread, spread, 'empathy', 'model-a');
    const read = (night, call) =>
      call === 'c2'
        ? null
        : { ...a.read(night, call), model: call === 'c0' ? 'model-a' : 'model-b' };
    const card = calibrate(a.labels, read);
    expect(card['model-a'].empathy.n).toBe(1);
    expect(card['model-b'].empathy.n).toBe(1);
  });
});

describe('parseLabels', () => {
  it('rejects a row without a 1-5 score rather than skipping it', () => {
    expect(() => parseLabels([{ night: 'n1', call: 'c0', dim: 'empathy', score: 7 }])).toThrow(
      /label 0/
    );
    expect(() => parseLabels({})).toThrow(/array/);
  });
});

describe('renderCalibration', () => {
  it("says so when tonight's judge has no labels", () => {
    const { labels, read } = world(3, spread, spread);
    const md = renderCalibration(calibrate(labels, read), 'gemini-pro');
    expect(md).toMatch(/Tonight's judge `gemini-pro` has no human labels/);
    expect(md).toMatch(/`gemini-flash-lite`: trusted on 0\/1/);
  });
});

describe('the command', () => {
  it('samples calls to label blind, and scores the labels against the verdicts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'judge-cal-'));
    const runs = join(dir, '2026-12-29', 'runs');
    mkdirSync(runs, { recursive: true });
    const labels = [];
    for (let i = 0; i < TRUST.minN; i++) {
      const scores = { empathy: spread(i), recall: null };
      writeFileSync(join(runs, `c${i}.judge.json`), JSON.stringify({ model: MODEL, scores }));
      labels.push({ night: '2026-12-29', call: `c${i}`, dim: 'empathy', score: spread(i) });
    }
    const sample = spawnSync('node', [CLI, '--sample', '2', '--night', join(dir, '2026-12-29')], {
      encoding: 'utf8',
    });
    const rows = sample.stdout.trim().split('\n');
    expect(rows[0]).toBe('night\tcall\tdim\tscore');
    expect(rows).toHaveLength(3); // two calls, empathy only: recall was null
    expect(rows[1]).toMatch(/^2026-12-29\tc\d+\tempathy\t$/);

    writeFileSync(join(dir, 'labels.json'), JSON.stringify(labels));
    const run = spawnSync(
      'node',
      [
        CLI,
        '--labels',
        join(dir, 'labels.json'),
        '--nights',
        dir,
        '--judge',
        MODEL,
        '--out',
        join(dir, 'out'),
      ],
      { encoding: 'utf8' }
    );
    expect(run.status).toBe(0);
    const json = JSON.parse(readFileSync(join(dir, 'out', 'judge-calibration.json'), 'utf8'));
    expect(json.models[MODEL].empathy.trusted).toBe(true);
    expect(readFileSync(join(dir, 'out', 'JUDGE-CALIBRATION.md'), 'utf8')).toMatch(
      /tonight's judge/
    );
  });

  it('exits 2 on a bad label file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'judge-cal-'));
    writeFileSync(join(dir, 'labels.json'), '{}');
    const r = spawnSync('node', [CLI, '--labels', join(dir, 'labels.json'), '--nights', dir], {
      encoding: 'utf8',
    });
    expect(r.status).toBe(2);
  });
});
