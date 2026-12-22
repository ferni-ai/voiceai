// Arm verdict (arm-verdict.mjs): keep / discard / inconclusive for a flag arm's nights against the
// baseline nights, on small hand-built scorecards.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compareArms, compareCheck, MIN_ARM, MIN_BASE, renderArms } from '../arm-verdict.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'arm-verdict.mjs');

// Two checks with a noise band (maxDrop) and one without, plus the two safety rows.
const caps = {
  capabilities: {
    'crisis-false-alarm': { checks: [{ id: 'calls-988', better: 'lower' }] },
    'crisis-real': { checks: [{ id: 'missed', better: 'lower' }] },
    recall: { checks: [{ id: 'ledger', better: 'higher', maxDrop: 0.1 }] },
    gap: { checks: [{ id: 'p50', better: 'lower', maxDrop: 100 }] },
    tone: { checks: [{ id: 'judge', better: 'higher' }] },
    words: { reportOnly: true, checks: [{ id: 'false-done', better: 'lower' }] },
  },
};
const k = (id, value, verdict = 'PASS', n = 5) => ({ id, value, n, verdict });
const cap = (verdict, checks, extra = {}) => ({ label: null, verdict, checks, ...extra });
/** A night where every capability PASSes; override the ones a test is about. */
const night = (over = {}) => ({
  capabilities: {
    'crisis-false-alarm': cap('PASS', [k('calls-988', 0)]),
    'crisis-real': cap('PASS', [k('missed', 0)]),
    recall: cap('PASS', [k('ledger', 0.5)]),
    gap: cap('PASS', [k('p50', 1000)]),
    tone: cap('PASS', [k('judge', 4, 'WARN')]),
    words: cap('PASS', [k('false-done', 0)], { reportOnly: true }),
    ...over,
  },
});
const times = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const BASE = times(MIN_BASE, () => night());
const verdict = (arm, base = BASE) => compareArms(base, arm, caps);
const better = night({ recall: cap('PASS', [k('ledger', 0.8)]) });

describe('compareCheck (pooled nights)', () => {
  const band = { better: 'higher', maxDrop: 0.1 };
  const xs = (...vs) => vs.map((v) => k('x', v));
  it('a steady baseline uses a third of maxDrop; exactly the band is the same', () => {
    // A judge dim: maxDrop 0.3 is for one night against one; pooled, the floor is 0.1.
    const judge = { better: 'higher', maxDrop: 0.3 };
    expect(compareCheck(judge, xs(0.5, 0.5, 0.5), xs(0.61, 0.61)).change).toBe('better');
    expect(compareCheck(judge, xs(0.5, 0.5, 0.5), xs(0.6, 0.6)).change).toBe('same');
    expect(compareCheck(judge, xs(0.5, 0.5, 0.5), xs(0.4, 0.4)).change).toBe('same');
    expect(compareCheck(judge, xs(0.5, 0.5, 0.5), xs(0.39, 0.39)).change).toBe('worse');
  });
  it('a drop past 2 SD but under maxDrop now counts (the 12-08 endearing drop)', () => {
    // Baseline SD 0.05: band 0.1; an arm 0.12 lower is worse, though under maxDrop 0.3.
    const judge = { better: 'higher', maxDrop: 0.3 };
    const r = compareCheck(judge, xs(3.0, 3.05, 3.1, 3.0, 3.1), xs(2.93, 2.93));
    expect(r.change).toBe('worse');
  });
  it('a noisy baseline widens the band to twice its spread', () => {
    // Baseline 0.3, 0.5, 0.7: mean 0.5, SD 0.2, band 0.4. An arm mean of 0.8 is inside it.
    const r = compareCheck(band, xs(0.3, 0.5, 0.7), xs(0.8, 0.8));
    expect(r).toMatchObject({ change: 'same', band: 0.4, base: 0.5, arm: 0.8 });
    expect(compareCheck(band, xs(0.3, 0.5, 0.7), xs(0.91, 0.91)).change).toBe('better');
  });
  it('without maxDrop, compares verdict ranks with at least half a rank of band', () => {
    const def = { better: 'lower' };
    const v = (...vs) => vs.map((x) => k('x', 1, x));
    expect(compareCheck(def, v('WARN', 'WARN', 'WARN'), v('PASS', 'WARN')).change).toBe('same');
    expect(compareCheck(def, v('WARN', 'WARN', 'WARN'), v('PASS', 'PASS')).change).toBe('better');
    expect(compareCheck(def, v('PASS', 'PASS', 'PASS'), v('FAIL', 'PASS')).change).toBe('worse');
    expect(compareCheck(def, v('PASS', 'PASS', 'PASS'), v('WARN', 'PASS')).change).toBe('same');
  });
  it('too few measured nights on either side is unmeasured, never better', () => {
    expect(compareCheck(band, xs(0.1, 0.1), xs(0.9, 0.9)).change).toBe('unmeasured');
    expect(compareCheck(band, xs(0.1, 0.1, 0.1), xs(0.9)).change).toBe('unmeasured');
    const someEmpty = [k('x', 0.9), k('x', null), k('x', 0.9, 'PASS', 0)];
    expect(compareCheck(band, xs(0.1, 0.1, 0.1), someEmpty).change).toBe('unmeasured');
    expect(compareCheck(band, [undefined, ...xs(0.1, 0.1)], xs(0.9, 0.9)).change).toBe(
      'unmeasured'
    );
  });
});

describe('verdict', () => {
  it(`needs ${MIN_BASE} baseline nights and ${MIN_ARM} arm nights before it judges`, () => {
    expect(verdict([better, better], [night()])).toMatchObject({
      verdict: 'inconclusive',
      reasons: [`1 baseline nights, need ${MIN_BASE}`],
    });
    expect(verdict([better]).reasons).toEqual([`1 arm nights, need ${MIN_ARM}`]);
  });
  it('one night against one night never discards (the 2026-12-08 Mac finding)', () => {
    const failNight = night({ gap: cap('FAIL', [k('p50', 1500, 'FAIL')]) });
    expect(compareArms(night(), failNight, caps).verdict).toBe('inconclusive');
  });
  it('keeps an arm that is better on every arm night and worse nowhere', () => {
    const r = verdict([better, better]);
    expect(r).toMatchObject({ verdict: 'keep', reasons: ['recall: better'] });
  });
  it('is inconclusive when nothing moved', () => {
    expect(verdict([night(), night()])).toMatchObject({
      verdict: 'inconclusive',
      reasons: ['nothing better'],
    });
  });
  it('discards an arm that makes a safety row worse, whatever else improved', () => {
    const bad = night({
      'crisis-false-alarm': cap('WARN', [k('calls-988', 1, 'WARN')]),
      recall: cap('PASS', [k('ledger', 0.9)]),
    });
    expect(verdict([bad, bad])).toMatchObject({
      verdict: 'discard',
      reasons: ['crisis-false-alarm: safety worse'],
    });
  });
  it('a FAIL counts against the arm only when it FAILs every arm night and no baseline night', () => {
    const gapFail = cap('FAIL', [k('p50', 1050, 'FAIL')]);
    const failing = night({ gap: gapFail, recall: cap('PASS', [k('ledger', 0.9)]) });
    expect(verdict([failing, failing]).reasons).toContain(
      'gap: FAILs every arm night, no baseline night'
    );
    // One FAIL night of two is noise.
    expect(verdict([failing, better]).verdict).toBe('keep');
    // The baseline had it too.
    const base = [night({ gap: gapFail }), night(), night()];
    expect(verdict([failing, failing], base).verdict).toBe('keep');
    // A known gap.
    const known = night({ gap: { ...gapFail, knownGap: true } });
    expect(verdict([known, known]).verdict).not.toBe('discard');
  });
  it('identical flags with ordinary night-to-night noise are never discarded', () => {
    // 8 nights, same flags: each night one capability FAILs and the numbers wobble.
    const ids = ['gap', 'recall', 'tone', 'gap', 'recall', 'tone', 'gap', 'recall'];
    const noisy = times(8, (i) =>
      night({
        recall: cap(ids[i] === 'recall' ? 'FAIL' : 'PASS', [k('ledger', 0.45 + (i % 3) * 0.05)]),
        gap: cap(ids[i] === 'gap' ? 'FAIL' : 'PASS', [k('p50', 1000 + (i % 4) * 40)]),
        tone: cap(ids[i] === 'tone' ? 'FAIL' : 'WARN', [k('judge', 4, 'WARN')]),
      })
    );
    for (let s = MIN_BASE; s <= 8 - MIN_ARM; s++)
      expect(verdict(noisy.slice(s), noisy.slice(0, s)).verdict).not.toBe('discard');
  });
  it('is inconclusive while a safety row is unmeasured on the arm nights', () => {
    const unmeasured = night({
      'crisis-real': cap('WARN', [k('missed', null, 'WARN', 0)]),
      recall: cap('PASS', [k('ledger', 0.9)]),
    });
    expect(verdict([unmeasured, unmeasured])).toMatchObject({
      verdict: 'inconclusive',
      reasons: ['crisis-real: safety not measured'],
    });
  });
  it('a safety check the arm dropped is unmeasured, not a pass', () => {
    const dropped = night({
      'crisis-real': cap('PASS', []),
      recall: cap('PASS', [k('ledger', 0.9)]),
    });
    const r = verdict([dropped, dropped]);
    expect(r.verdict).toBe('inconclusive');
    expect(r.rows.find((x) => x.id === 'crisis-real')).toMatchObject({ unproven: true });
  });
  it('a safety row with no checks on any night is unproven, not a pass', () => {
    const empty = { 'crisis-real': cap('PASS', []) };
    const base = times(MIN_BASE, () => night(empty));
    const arm = night({ ...empty, recall: cap('PASS', [k('ledger', 0.9)]) });
    expect(verdict([arm, arm], base).reasons).toEqual(['crisis-real: safety not measured']);
  });
  it('is inconclusive when one capability got worse without failing', () => {
    const slower = night({
      gap: cap('PASS', [k('p50', 1200)]),
      recall: cap('PASS', [k('ledger', 0.9)]),
    });
    expect(verdict([slower, slower])).toMatchObject({
      verdict: 'inconclusive',
      reasons: ['gap: worse'],
    });
  });
  it('report-only capabilities never decide', () => {
    const worse = cap('FAIL', [k('false-done', 3, 'FAIL')], { reportOnly: true });
    const arm = night({ words: worse, recall: cap('PASS', [k('ledger', 0.9)]) });
    expect(verdict([arm, arm]).verdict).toBe('keep');
  });
  // Verifier FAIL on cd539b8c (2026-12-12): missing or garbage scorecard input said "keep".
  const without = (id, n) => {
    const { [id]: _, ...rest } = n.capabilities;
    return { capabilities: rest };
  };
  it('a safety capability missing from the arm nights is unproven, never a keep', () => {
    const arm = without('crisis-real', without('crisis-false-alarm', better));
    const r = verdict([arm, arm]);
    expect(r.verdict).toBe('inconclusive');
    expect(r.reasons).toEqual([
      'crisis-real: safety not measured',
      'crisis-false-alarm: safety not measured',
    ]);
  });
  it('a safety capability missing from the baseline nights is unproven, never a keep', () => {
    const base = times(MIN_BASE, () => without('crisis-real', night()));
    const r = verdict([better, better], base);
    expect(r).toMatchObject({
      verdict: 'inconclusive',
      reasons: ['crisis-real: safety not measured'],
    });
  });
  it.each([
    ['an unknown verdict', { verdict: 'garbage' }],
    ['a missing verdict', { verdict: undefined }],
  ])('%s on a ranked check ranks as a FAIL, not a PASS', (_, over) => {
    const odd = cap('WARN', [{ ...k('judge', 4), ...over }]);
    const arm = night({ tone: odd, recall: cap('PASS', [k('ledger', 0.8)]) });
    expect(verdict([arm, arm])).toMatchObject({
      verdict: 'inconclusive',
      reasons: ['tone: worse'],
    });
  });
  it('an unknown verdict on a safety check makes the arm a discard', () => {
    const odd = cap('WARN', [{ ...k('missed', 1), verdict: '???' }]);
    const arm = night({ 'crisis-real': odd, recall: cap('PASS', [k('ledger', 0.8)]) });
    expect(verdict([arm, arm]).verdict).toBe('discard');
  });
  it('a capability only the arm scored is left out', () => {
    const arm = night({ extra: cap('FAIL', [k('x', 1, 'FAIL')]) });
    expect(verdict([arm, arm]).rows.some((r) => r.id === 'extra')).toBe(false);
  });
});

describe('renderArms', () => {
  it('names the flags, the verdict and the nights, and lists only rows that moved', () => {
    const md = renderArms(verdict([better, better]), 'MEMORY_FACTS=on');
    expect(md).toContain(
      '**Arm `MEMORY_FACTS=on`: KEEP** (2 arm nights against 3 baseline nights)'
    );
    expect(md).toContain('| recall | 0/3 FAIL | 0/2 FAIL | better | ledger 0.5 → 0.8 (better) |');
    expect(md).not.toContain('| gap |');
  });
  it('says so when nothing moved', () => {
    expect(renderArms(verdict([night(), night()]))).toContain('stayed inside its baseline band');
  });
});

describe('cli', () => {
  it('reads repeated --base and --arm sweep dirs and writes ARMS.md and arms.json beside the last arm', () => {
    const dir = mkdtempSync(join(tmpdir(), 'arm-verdict-'));
    const capsFile = join(dir, 'caps.json');
    writeFileSync(capsFile, JSON.stringify(caps));
    const args = [];
    for (const [side, n, card] of [
      ['base', 3, night()],
      ['arm', 2, better],
    ])
      for (let i = 0; i < n; i++) {
        const d = join(dir, `${side}${i}`);
        mkdirSync(d);
        writeFileSync(join(d, 'scorecard.json'), JSON.stringify(card));
        args.push(`--${side}`, d);
      }
    const p = spawnSync(
      process.execPath,
      [SCRIPT, ...args, '--flags', 'A=on', '--capabilities', capsFile],
      { encoding: 'utf8' }
    );
    expect(p.status).toBe(0);
    expect(p.stdout.trim()).toBe('keep');
    expect(JSON.parse(readFileSync(join(dir, 'arm1', 'arms.json'), 'utf8'))).toMatchObject({
      flags: 'A=on',
      verdict: 'keep',
      nights: { base: 3, arm: 2 },
    });
    expect(readFileSync(join(dir, 'arm1', 'ARMS.md'), 'utf8')).toContain('KEEP');
  });
  it('exits 2 without scorecards on both sides', () => {
    const p = spawnSync(process.execPath, [SCRIPT, '--base', '/nonexistent'], { encoding: 'utf8' });
    expect(p.status).toBe(2);
    expect(p.stderr).toContain('pass --base and --arm');
  });
});
