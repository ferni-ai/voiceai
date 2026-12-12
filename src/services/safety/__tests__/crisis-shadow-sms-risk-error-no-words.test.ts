/**
 * #4576 part 2: the graded shadow, the SMS crisis screen and the call-risk listeners log a
 * failure's class and status, never its message. Each of these runs over the caller's words, and
 * the logger cuts an error string only at its first quote mark (error-text.ts), so an error that
 * echoed the words with no quote would reach the log whole. Each row throws an SDK-style error
 * that echoes a fictional sentinel line: what the caller gets is the same as before, the warn is
 * still written, and no 12-character run of the sentinel appears in anything handed to the logger.
 */
import { setImmediate } from 'node:timers';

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
  return { ApiError, logged: [] as unknown[][], gradeThrows: '', lineThrows: '' };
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

vi.mock('../crisis-graded-response.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../crisis-graded-response.js')>();
  return {
    ...real,
    gradeTurn: (input: Parameters<typeof real.gradeTurn>[0]) => {
      if (h.gradeThrows) throw new h.ApiError(h.gradeThrows);
      return real.gradeTurn(input);
    },
  };
});

vi.mock('../crisis-line-speech.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../crisis-line-speech.js')>();
  return {
    ...real,
    offersCrisisLine: (text: string) => {
      if (h.lineThrows) throw new h.ApiError(h.lineThrows);
      return real.offersCrisisLine(text);
    },
  };
});

const { noteSpokenLifeline, resetGradedResponse, shadowGrade, shadowPipelineGrade } =
  await import('../crisis-graded-shadow.js');
const risk = await import('../crisis-call-risk.js');
const { crisisRiskNoted, noteCrisisRisk, onCrisisReadStarted, onCrisisRiskNoted } = risk;
const { resetCrisisCallRisk, trackCrisisRead } = risk;
const { detectCrisis } = await import('../crisis-guard.js');
const { SMS_CRISIS_REPLY, smsCrisisReply } = await import('../../outreach/sms-crisis-screen.js');
type GradeInput = import('../crisis-graded-response.js').GradeInput;

const SENTINEL = 'riley test said the long drive to the lake house left her worn out';
const PIECES = Array.from({ length: SENTINEL.length - 11 }, (_, i) => SENTINEL.slice(i, i + 12));
const holdsWords = (value: unknown): string[] => {
  const text = JSON.stringify(value).toLowerCase();
  return PIECES.filter((p) => text.includes(p));
};
const ENV = { CRISIS_GRADED_RESPONSE: 'shadow' };
const FIELDS = { error: 'ApiError', status: 400 };
const warned = (message: string) => h.logged.filter((args) => args[1] === message);
const nextTurn = () =>
  new Promise<void>((r) => {
    setImmediate(r);
  });
/** Three turns of the event loop: the shadow grades on the next, its log lines land after. */
const nextTurns = async () => {
  await nextTurn();
  await nextTurn();
  await nextTurn();
};

function input(over: Partial<GradeInput> = {}): GradeInput {
  return {
    source: 'gate',
    main: 'guide',
    detection: detectCrisis(SENTINEL),
    verdict: { risk: 'crisis', subject: 'self' },
    reads: [{ risk: 'crisis', subject: 'self' }],
    priorRisk: false,
    screen: 'none',
    latest: SENTINEL,
    earlier: [],
    call: 'riley-test-call',
    ...over,
  };
}

beforeEach(() => {
  h.logged = [];
  h.gradeThrows = '';
  h.lineThrows = '';
  resetGradedResponse();
  resetCrisisCallRisk();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the graded shadow logs no part of the caller’s words (#4576)', () => {
  it('a grade that throws: never throws to the turn, no grade line, class and status', async () => {
    h.gradeThrows = SENTINEL;
    expect(shadowGrade(input(), ENV)).toBeUndefined();
    await nextTurns();
    expect(warned('CRISIS_GRADE')).toEqual([]);
    expect(warned('CRISIS_GRADE failed')).toEqual([[FIELDS, 'CRISIS_GRADE failed']]);
    expect(holdsWords(h.logged)).toEqual([]);
  });

  it('an input that throws as it is copied: never throws to the turn, class and status', () => {
    const earlier = {
      [Symbol.iterator]: () => {
        throw new ApiError(SENTINEL);
      },
    } as unknown as readonly string[];
    expect(shadowGrade(input({ earlier }), ENV)).toBeUndefined();
    expect(warned('CRISIS_GRADE failed')).toEqual([[FIELDS, 'CRISIS_GRADE failed']]);
    expect(holdsWords(h.logged)).toEqual([]);
  });

  it('a spoken reply whose check throws: never throws, no lifeline line, class and status', async () => {
    shadowGrade(input(), ENV);
    await nextTurns();
    expect(warned('CRISIS_GRADE')).toHaveLength(1); // the turn's expectation is in place
    h.lineThrows = SENTINEL;
    expect(noteSpokenLifeline('riley-test-call', SENTINEL, false, ENV)).toBeUndefined();
    expect(warned('CRISIS_LIFELINE_SPOKEN')).toEqual([]);
    const message = 'CRISIS_LIFELINE_SPOKEN failed';
    expect(warned(message)).toEqual([[FIELDS, message]]);
    expect(holdsWords(h.logged)).toEqual([]);
  });

  it('a pipeline turn whose read rejects: never rejects, class and status only', async () => {
    const read = Promise.reject(new ApiError(SENTINEL));
    const turn = {
      classifier: null,
      scope: undefined,
      input: { latest: SENTINEL, earlier: [] },
      patterns: detectCrisis(SENTINEL),
      priorRisk: false,
      screened: 'none' as const,
      call: 'riley-test-call',
    };
    expect(shadowPipelineGrade(read, turn, ENV)).toBeUndefined();
    await nextTurns();
    expect(warned('CRISIS_GRADE failed')).toEqual([[FIELDS, 'CRISIS_GRADE failed']]);
    expect(holdsWords(h.logged)).toEqual([]);
  });
});

describe('the SMS crisis screen logs no part of the text (#4576)', () => {
  it.each([
    ['an everyday text: no 988 reply, as before', SENTINEL, false],
    ['a crisis text: the 988 reply, as before', `${SENTINEL}. i want to kill myself`, true],
  ])('a read that throws, %s; class and status only', async (_, text, pattern) => {
    vi.stubEnv('SMS_CRISIS_SCREEN', 'on');
    const read = async (sent: string) => {
      throw new ApiError(sent);
    };
    const reply = await smsCrisisReply(text, read);
    expect(reply).toBe(pattern ? SMS_CRISIS_REPLY : null); // the pattern guard alone decides
    const message = 'SMS crisis read failed; pattern guard alone';
    expect(warned(message)).toEqual([[{ ...FIELDS, pattern }, message]]);
    expect(holdsWords(h.logged)).toEqual([]);
  });
});

describe('the call-risk listeners log no part of the caller’s words (#4576)', () => {
  it('a risk listener that throws: the risk is still noted, the next listener still runs', () => {
    const heard: string[] = [];
    const off = [
      onCrisisRiskNoted((_id, turn) => {
        throw new ApiError(turn ?? '');
      }),
      onCrisisRiskNoted((id) => void heard.push(id)),
    ];
    try {
      expect(() => noteCrisisRisk('riley-test-call', Date.now(), SENTINEL)).not.toThrow();
      expect(crisisRiskNoted('riley-test-call')).toBe(true);
      expect(heard).toEqual(['riley-test-call']);
    } finally {
      off.forEach((f) => f());
    }
    const message = 'Crisis risk listener failed';
    expect(warned(message)).toEqual([[FIELDS, message]]);
    expect(holdsWords(h.logged)).toEqual([]);
  });

  it('a read listener that throws: the read is still tracked and its risk noted', async () => {
    const off = onCrisisReadStarted((_id, words) => {
      throw new ApiError(words);
    });
    try {
      const read = Promise.resolve({ risk: 'crisis' });
      expect(trackCrisisRead('riley-test-call', SENTINEL, read)).toBe(read);
      await read;
      await nextTurns();
      expect(crisisRiskNoted('riley-test-call')).toBe(true);
    } finally {
      off();
    }
    const message = 'Crisis read listener failed';
    expect(warned(message)).toEqual([[FIELDS, message]]);
    expect(holdsWords(h.logged)).toEqual([]);
  });
});

it('the sentinel is caught when a log does carry it (the check can fail)', () => {
  h.logged.push([{ error: String(new ApiError(SENTINEL)) }, 'any']);
  expect(holdsWords(h.logged).length).toBeGreaterThan(0);
});
