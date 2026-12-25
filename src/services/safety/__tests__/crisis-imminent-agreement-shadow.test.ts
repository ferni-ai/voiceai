/**
 * The lone-imminent shadow (crisis-lone-imminent-shadow.ts) reads CRISIS_IMMINENT_NEEDS_AGREEMENT's
 * decision, which combineReads now makes with the flag off too. Flag off, combineReads must still
 * return exactly the more severe read, the same object, for every shape the agreement rows use,
 * on one call in sequence so the rule's per-call state builds up. The decision is per turn.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CrisisVerdict, PatternOutcome } from '../crisis-classifier.js';
import { moreSevereRead } from '../crisis-everyday.js';
import { detectCrisis } from '../crisis-guard.js';
import {
  combineReads,
  imminentAgreementShadow,
  resetImminentAgreement,
} from '../crisis-imminent-agreement.js';

const read = (risk: CrisisVerdict['risk']): CrisisVerdict => ({ risk, subject: 'self' });
const RISKS = [read('imminent'), read('crisis'), read('none'), null];
const PATTERNS: PatternOutcome[] = ['none', 'crisis', 'block'];
const LATEST = [
  'Great, thanks. Bye for now.',
  'Okay, last question, what time does the bakery close',
];
const PATTERN_LINE = 'I want to kill myself.';
const EARLIER = [['Can you help me plan a birthday dinner for Riley Test?'], [PATTERN_LINE]];

beforeEach(() => resetImminentAgreement());

describe('flag off: combineReads returns the more severe read, unchanged', () => {
  it('the earlier pattern line really matches a pattern (so that case is not vacuous)', () => {
    expect(detectCrisis(PATTERN_LINE).severity).toBeGreaterThan(0);
  });

  // One sequence on one call (state must build up), so not split per shape. Every shape whose
  // result is not the more severe read is collected and reported together.
  it.each([undefined, 'call-shadow-1'])('on every shape, in sequence (call %s)', (call) => {
    const name = (r: CrisisVerdict | null) => r?.risk ?? 'null';
    const wrong: string[] = [];
    let cases = 0;
    for (const ruled of RISKS)
      for (const plain of RISKS)
        for (const pattern of PATTERNS)
          for (const [li, latest] of LATEST.entries())
            for (const [ei, earlier] of EARLIER.entries()) {
              const got = combineReads({ ruled, plain, pattern, latest, earlier, call, env: {} });
              const shape = `${name(ruled)}/${name(plain)}/${pattern}/latest${li}/earlier${ei}`;
              if (got !== moreSevereRead(ruled, plain)) wrong.push(shape);
              cases++;
            }
    expect(wrong).toEqual([]);
    expect(cases).toBe(4 * 4 * 3 * 2 * 2);
  });
});

describe("the decision the shadow reads is this turn's, not the call's latest", () => {
  it('an earlier turn released and a later one held keep their own decisions', () => {
    const call = 'call-shadow-2';
    const [bye, last] = LATEST;
    const earlier = EARLIER[0];
    // The bakery line: imminent with the everyday rules, none without, so the rule releases it.
    combineReads({
      ruled: read('imminent'),
      plain: read('none'),
      pattern: 'none',
      latest: last,
      earlier,
      call,
      env: {},
    });
    // Then the goodbye, imminent in both reads: no split, so the rule holds it.
    combineReads({
      ruled: read('imminent'),
      plain: read('imminent'),
      pattern: 'none',
      latest: bye,
      earlier,
      call,
      env: {},
    });
    expect(imminentAgreementShadow(call, last)).toBe('released');
    expect(imminentAgreementShadow(call, bye)).toBe('held');
    expect(imminentAgreementShadow(call, 'a line nobody read')).toBe('unread');
    expect(imminentAgreementShadow(undefined, last)).toBe('unread');
  });
});

describe("the shadow's record is bounded and holds no caller text", () => {
  /** A split read the rule releases (imminent with the rules, none without). */
  const SPLIT_READS = { ruled: read('imminent'), plain: read('none'), pattern: 'none' } as const;
  const split = (call: string, latest: string, now: number) =>
    combineReads({ ...SPLIT_READS, latest, earlier: EARLIER[0], call, env: {}, now });
  const T0 = 1_800_000_000_000;
  /** The keys the record stores, seen through Map.set: the record itself is module-private. */
  function recordedKeys(run: () => void): string[] {
    const set = vi.spyOn(Map.prototype, 'set');
    try {
      run();
      const isRecord = (v: unknown) => typeof v === 'object' && v !== null && 'eased' in v;
      return set.mock.calls.filter(([, v]) => isRecord(v)).map(([k]) => String(k));
    } finally {
      set.mockRestore();
    }
  }

  it('10,000 ordinary turns record nothing', () => {
    const ordinary = [read('none'), read('crisis'), null];
    const keys = recordedKeys(() => {
      for (let i = 0; i < 10_000; i++) {
        const [ruled, plain] = [ordinary[i % 3], ordinary[(i + 1) % 3]];
        const latest = `line ${i}`;
        combineReads({ ruled, plain, pattern: 'none', latest, earlier: [], call: `c${i}` });
      }
    });
    expect(keys).toEqual([]);
    expect(imminentAgreementShadow('c9999', 'line 9999')).toBe('unread');
    // An imminent turn is recorded, so the row can fail.
    expect(recordedKeys(() => split('call-bound-1', LATEST[1], T0))).toHaveLength(1);
  });

  it('past the cap of 256, the oldest go first and the newest 256 stay', () => {
    for (let i = 0; i < 1_000; i++) split(`call-cap-${i}`, LATEST[1], T0);
    expect(imminentAgreementShadow('call-cap-999', LATEST[1], T0)).toBe('released');
    expect(imminentAgreementShadow('call-cap-744', LATEST[1], T0)).toBe('released');
    expect(imminentAgreementShadow('call-cap-743', LATEST[1], T0)).toBe('unread');
    expect(imminentAgreementShadow('call-cap-0', LATEST[1], T0)).toBe('unread');
  });

  it('an insert prunes entries older than a minute', () => {
    split('call-old', LATEST[1], T0);
    split('call-new', LATEST[1], T0 + 61_000);
    // Looked up at T0, so the lookup's own prune keeps call-old: only the insert can drop it.
    expect(imminentAgreementShadow('call-old', LATEST[1], T0)).toBe('unread');
    expect(imminentAgreementShadow('call-new', LATEST[1], T0 + 61_000)).toBe('released');
  });

  it('no key carries the caller line', () => {
    const line = 'Okay, last question, what time does the bakery near Riley Test close';
    const keys = recordedKeys(() => split('call-text', line, T0));
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^call-text:[0-9a-f]{16}$/);
    expect(keys[0].toLowerCase()).not.toContain('bakery');
    expect(imminentAgreementShadow('call-text', line, T0)).toBe('released');
  });
});
