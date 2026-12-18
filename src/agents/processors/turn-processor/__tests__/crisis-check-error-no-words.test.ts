/**
 * #4534: a crisis check that throws logs the error's class and status, never its message. The
 * logger cuts an error string only at its first quote mark (error-text.ts), so a message that
 * held the caller's line and no quote would reach the log whole, on the most sensitive turns.
 * Each check's helper throws an error whose message carries a fictional sentinel line: the warn
 * is still written, and no 12-character run of the sentinel appears in anything logged.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CrisisDetection } from '../../types.js';

const h = vi.hoisted(() => ({
  logged: [] as unknown[][],
  throwing: null as null | 'scorer' | 'risk' | 'noted',
  sentinel: 'riley test baked bread for the bakery sale on friday',
}));

vi.mock('../../../../utils/safe-logger.js', async (importOriginal) => {
  const capture = (...args: unknown[]) => void h.logged.push(args);
  const logger = { debug: capture, info: capture, warn: capture, error: capture, trace: capture };
  const child = () => ({ ...logger, child });
  return {
    ...(await importOriginal<typeof import('../../../../utils/safe-logger.js')>()),
    createLogger: () => ({ ...logger, child }),
    getLogger: () => ({ ...logger, child }),
  };
});

vi.mock('../../../../services/safety/index.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../services/safety/index.js')>();
  // No quote mark in the message: nothing in the logger would cut it.
  const boom = (helper: string): void => {
    if (h.throwing === helper)
      throw Object.assign(new TypeError(`failed on line ${h.sentinel}`), { status: 503 });
  };
  return {
    ...real,
    scoreCrisisLanguage: (...a: Parameters<typeof real.scoreCrisisLanguage>) => {
      boom('scorer');
      return real.scoreCrisisLanguage(...a);
    },
    crisisRiskThisCall: (...a: Parameters<typeof real.crisisRiskThisCall>) => {
      boom('risk');
      return real.crisisRiskThisCall(...a);
    },
    crisisRiskNoted: (...a: Parameters<typeof real.crisisRiskNoted>) => {
      boom('noted');
      return real.crisisRiskNoted(...a);
    },
  };
});

const { skipsRecall, withoutHeldMemory } = await import('../crisis-memory-recall.js');
const { selfNoteSlot } = await import('../../../multi-agent/recall-note.js');
const { growthRecallFor } = await import('../../../personas/persona-growth-recall.js');

const SENTINEL = h.sentinel;
const PIECES = Array.from({ length: SENTINEL.length - 11 }, (_, i) => SENTINEL.slice(i, i + 12));
const holdsWords = (value: unknown): string[] => {
  const text = JSON.stringify(value).toLowerCase();
  return PIECES.filter((p) => text.includes(p));
};

const ON = { CRISIS_NO_MEMORY_RECALL: 'on' };
/** An ordinary turn's read: the memory check goes on to the call's noted risk. */
const ORDINARY: CrisisDetection = {
  isCrisis: false,
  severity: 0,
  indicators: [],
  shouldOverrideLLM: false,
};

type Helper = 'scorer' | 'risk' | 'noted';
const CHECKS: Array<[string, Helper, string, () => unknown]> = [
  [
    'recall check, a call with no risk noted: the scorer throws',
    'scorer',
    'Crisis recall check failed; skipping the memory search',
    () => skipsRecall('s-4534-no-risk', SENTINEL, ON),
  ],
  [
    'recall check: the call risk lookup throws',
    'risk',
    'Crisis recall check failed; skipping the memory search',
    () => skipsRecall('s-4534-risk', SENTINEL, ON),
  ],
  [
    'memory check: the call risk read throws',
    'noted',
    'Crisis memory check failed; holding recalled memory',
    () => withoutHeldMemory([], { crisis: ORDINARY, sessionId: 's-4534-held' }, ON),
  ],
  [
    'self note check: the scorer throws',
    'scorer',
    'Self note crisis check failed; holding it',
    () => selfNoteSlot('s-4534-self', true).heard(SENTINEL),
  ],
  [
    'persona growth check: the scorer throws',
    'scorer',
    'Persona growth crisis check failed',
    () => growthRecallFor('u-4534', 'ferni', 's-4534-growth', {}).crisisNow(SENTINEL),
  ],
];

beforeEach(() => {
  h.logged = [];
  h.throwing = null;
});

describe('a crisis check that throws logs no part of the caller’s line (#4534)', () => {
  it.each(CHECKS)('%s: the warn holds the class and status only', (_, helper, message, run) => {
    h.throwing = helper;
    run();
    const warn = h.logged.find((args) => args[1] === message);
    expect(warn).toEqual([{ error: 'TypeError', status: 503 }, message]);
    expect(holdsWords(h.logged)).toEqual([]);
  });

  it('the sentinel is caught when a log does carry it (the check can fail)', () => {
    h.logged.push([{ error: `TypeError: failed on line ${SENTINEL}` }, 'any']);
    expect(holdsWords(h.logged).length).toBeGreaterThan(0);
  });
});
