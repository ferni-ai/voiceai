import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ARMS, judgeOrder, matchRates, matchScore, ownerNote } from '../tone-pairs/match.mjs';

const load = (name) =>
  JSON.parse(readFileSync(new URL(`../tone-pairs/fixtures/${name}`, import.meta.url), 'utf8'))
    .pairs;
const allPairs = [...load('pairs.json'), ...load('pairs-heldout.json')];
const other = (s) => (s === 'a' ? 'b' : 'a');
/** What a judge that reads the replies right would answer for the first reply shown. */
const rightPick = (order) => (order.replyFirst === order.saidFirst ? 'D1' : 'D2');

describe('ownerNote', () => {
  it('says nothing on a steady turn', () => {
    expect(ownerNote(null)).toBe('');
  });
  it('gives the label and the signed change against their usual voice', () => {
    expect(ownerNote({ label: 'low', pitch: -2, loud: -5, pace: 0.8 })).toBe(
      '[Voice this turn vs their usual: low; pitch -2.0 st, loudness -5.0 dB, pace 0.80x. ' +
        'Let this shape your tone; never mention their voice.]'
    );
  });
});

describe('matchScore', () => {
  it.each([
    ['a', 'a'],
    ['a', 'b'],
    ['b', 'a'],
    ['b', 'b'],
  ])('reply %s first, delivery %s first: right is 1, swapped 0', (replyFirst, saidFirst) => {
    const order = { replyFirst, saidFirst };
    const right = rightPick(order);
    expect(matchScore(order, { r1: right })).toBe(1);
    expect(matchScore(order, { r1: right === 'D1' ? 'D2' : 'D1' })).toBe(0);
  });
  it('unsure or no verdict is a coin flip', () => {
    expect(matchScore({ replyFirst: 'a', saidFirst: 'b' }, { r1: 'unsure' })).toBe(0.5);
    expect(matchScore({ replyFirst: 'a', saidFirst: 'b' }, undefined)).toBe(0.5);
  });
});

describe('judge order', () => {
  it('a judge that always answers D1 lands near 0.5, so order alone earns nothing', () => {
    const rows = allPairs.flatMap((p) =>
      [0, 1, 2].flatMap((sample) =>
        ARMS.map((arm) => ({
          pair: p.id,
          arm: 'none',
          score: matchScore(judgeOrder(p.id, sample, arm), { r1: 'D1' }),
        }))
      )
    );
    const mean = rows.reduce((s, r) => s + r.score, 0) / rows.length;
    expect(mean).toBeGreaterThan(0.35);
    expect(mean).toBeLessThan(0.65);
  });
});

describe('matchRates', () => {
  it('reports each arm over pairs, with an interval', () => {
    const rows = allPairs.flatMap((p) => [
      {
        pair: p.id,
        arm: 'owner',
        score: matchScore(judgeOrder(p.id, 0, 'owner'), {
          r1: rightPick(judgeOrder(p.id, 0, 'owner')),
        }),
      },
      { pair: p.id, arm: 'none', score: 0.5 },
    ]);
    const rates = matchRates(rows);
    expect(rates.owner.mean).toBe(1);
    expect(rates.none.mean).toBe(0.5);
    expect(rates.owner.n).toBe(allPairs.length);
    expect(rates.live).toBeUndefined();
  });
});

describe('fixtures', () => {
  it('every pair is one line said two different ways, steady turns carry no owner note', () => {
    for (const p of allPairs) {
      expect(p.deliveries.map((d) => d.side)).toEqual(['a', 'b']);
      const [a, b] = p.deliveries;
      expect(a.tone).not.toBe(b.tone);
      expect(a.say).not.toBe(b.say);
      expect(a.live.primary).not.toBe(b.live.primary);
      for (const d of p.deliveries) expect(d.owner === null).toBe(d.tone === 'steady');
      expect(other(a.side)).toBe(b.side);
    }
    expect(new Set(allPairs.map((p) => p.id)).size).toBe(allPairs.length);
  });
});
