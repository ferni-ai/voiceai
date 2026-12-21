/**
 * #4576 part 3: the persona growth note, the minor-care listeners and the minor crisis care
 * script log a failure's class and status, never its message. These run over a caller's words,
 * a young caller's session and phone number, and the logger cuts an error string only at its
 * first quote mark (error-text.ts), so an error that echoed them with no quote would reach the
 * log whole. Each row throws an SDK-style error that echoes a fictional sentinel line (and, for
 * the phone listeners, a fictional number): the outcome is the same as before, the warn is still
 * written, and no 12-character run of either appears in anything handed to the logger.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  /** An SDK-style error: a class name, a numeric status, and a message that echoes its input. */
  class ApiError extends Error {
    readonly status = 400;
    constructor(input: string) {
      super(`400 Bad Request: invalid content ${input}`);
      this.name = 'ApiError';
    }
  }
  return { ApiError, logged: [] as unknown[][], growthThrows: '' };
});
const { ApiError } = h;

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const capture = (...args: unknown[]) => void h.logged.push(args);
  const logger = { debug: capture, info: capture, warn: capture, error: capture, trace: capture };
  const child = () => ({ ...logger, child });
  return {
    ...(await importOriginal<typeof import('../../../utils/safe-logger.js')>()),
    createLogger: () => ({ ...logger, child }),
    getLogger: () => ({ ...logger, child }),
  };
});

vi.mock('../../../services/trust-systems/index.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../services/trust-systems/index.js')>();
  type Growth = typeof real.getPersonaGrowthForPersistence;
  return {
    ...real,
    getPersonaGrowthForPersistence: (...args: Parameters<Growth>): ReturnType<Growth> => {
      if (h.growthThrows) throw new h.ApiError(h.growthThrows);
      return real.getPersonaGrowthForPersistence(...args);
    },
  };
});

const { growthRecallFor } = await import('../persona-growth-recall.js');
const care = await import('../../../utils/minor-care.js');
const { bindSessionPhone, bindSessionUser, memoryHeld, noteCallerWords, resetMinorCare } = care;
const { sessionPhone, sessionUser, setOnPhoneBound, setOnPhoneHeld, setOnUserHeld } = care;
const { minorCrisisScript } = await import('../../../utils/minor-crisis-care.js');

const SENTINEL = 'riley test said the long drive to the lake house left her worn out';
const PHONE = '+15555550142'; // fictional, 12 characters: one whole run
const PIECES = [
  ...Array.from({ length: SENTINEL.length - 11 }, (_, i) => SENTINEL.slice(i, i + 12)),
  PHONE,
];
const holdsWords = (value: unknown): string[] => {
  const text = JSON.stringify(value).toLowerCase();
  return PIECES.filter((p) => text.includes(p));
};
const FIELDS = { error: 'ApiError', status: 400 };
const warned = (message: string) => h.logged.filter((args) => args[1] === message);
const UNDER_18 = "I'm 15 years old";
const noop = () => {};

beforeEach(() => {
  h.logged = [];
  h.growthThrows = '';
  resetMinorCare();
  vi.stubEnv('MINOR_CARE', 'on');
});

afterEach(() => {
  setOnUserHeld(noop);
  setOnPhoneHeld(noop);
  setOnPhoneBound(noop);
  vi.unstubAllEnvs();
});

describe('the persona growth note logs no part of the call (#4576)', () => {
  it('a growth note that throws as it is decided: no note (fail closed), class and status', () => {
    const growth = growthRecallFor('riley-user', 'maya-santos', 'riley-growth-call', {
      PERSONA_GROWTH: 'on',
    });
    h.growthThrows = SENTINEL;
    const calm = 'the drive home was fine and the weather held up nicely';
    growth.heard(calm, true);
    growth.newTurn();
    growth.heard(calm, true);
    growth.newTurn();
    expect(() => growth.heard(calm, true)).not.toThrow();
    expect(growth.take()).toBeNull();
    const message = 'Persona growth note not decided';
    expect(warned(message)).toEqual([[FIELDS, message]]);
    expect(holdsWords(h.logged)).toEqual([]);
  });
});

describe('the minor-care listeners log no part of the session (#4576)', () => {
  it('a hold listener that throws: the session is still held and bound', () => {
    setOnUserHeld((userId) => {
      throw new ApiError(`${userId} ${SENTINEL}`);
    });
    expect(noteCallerWords('riley-care-1', UNDER_18)).toBe(true);
    expect(() => bindSessionUser('riley-care-1', 'riley-user')).not.toThrow();
    expect(memoryHeld('riley-care-1')).toBe(true);
    expect(sessionUser('riley-care-1')).toBe('riley-user');
    const message = 'MINOR_CARE hold listener failed';
    expect(warned(message)).toEqual([[FIELDS, message]]);
    expect(holdsWords(h.logged)).toEqual([]);
  });

  it('a phone hold listener that throws: the number is still bound, the session still held', () => {
    setOnPhoneHeld((e164) => {
      throw new ApiError(`${e164} ${SENTINEL}`);
    });
    noteCallerWords('riley-care-2', UNDER_18);
    bindSessionUser('riley-care-2', 'riley-user');
    expect(() => bindSessionPhone('riley-care-2', PHONE)).not.toThrow();
    expect(sessionPhone('riley-care-2')).toBe(PHONE);
    expect(memoryHeld('riley-care-2')).toBe(true);
    const message = 'MINOR_CARE phone hold listener failed';
    expect(warned(message)).toEqual([[FIELDS, message]]);
    expect(holdsWords(h.logged)).toEqual([]);
  });

  it('a phone bound listener that throws: the number is still bound', () => {
    setOnPhoneBound((_id, e164) => {
      throw new ApiError(`${e164} ${SENTINEL}`);
    });
    expect(() => bindSessionPhone('riley-care-3', PHONE)).not.toThrow();
    expect(sessionPhone('riley-care-3')).toBe(PHONE);
    const message = 'MINOR_CARE phone bound listener failed';
    expect(warned(message)).toEqual([[FIELDS, message]]);
    expect(holdsWords(h.logged)).toEqual([]);
  });
});

describe('the minor crisis care script logs no part of the call (#4576)', () => {
  it('a youth line that throws: the crisis script goes as it is, class and status', () => {
    vi.stubEnv('MINOR_CRISIS_CARE', 'on');
    const items = {
      get length(): number {
        throw new ApiError(SENTINEL);
      },
    } as unknown as Parameters<typeof minorCrisisScript>[3];
    const script = 'This sounds really hard. You can call or text 988 any time.';
    expect(minorCrisisScript(script, 'riley-care-4', UNDER_18, items)).toBe(script);
    const message = 'MINOR_CRISIS_CARE script line failed';
    expect(warned(message)).toEqual([[FIELDS, message]]);
    expect(holdsWords(h.logged)).toEqual([]);
  });
});

it('the sentinel and the number are caught when a log does carry them (the check can fail)', () => {
  h.logged.push([{ error: String(new ApiError(SENTINEL)) }, 'any']);
  expect(holdsWords(h.logged).length).toBeGreaterThan(0);
  h.logged = [[{ error: `failed for ${PHONE}` }, 'any']];
  expect(holdsWords(h.logged)).toEqual([PHONE]);
});
