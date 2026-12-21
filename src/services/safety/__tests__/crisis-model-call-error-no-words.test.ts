/**
 * #4576 part 1: the crisis model-call catches log the error's class and status, never its
 * message. The caller's words are in the request, and a model or SDK error can echo the request
 * back; the logger cuts an error string only at its first quote mark (error-text.ts), so an echo
 * with no quote would reach the log whole. Each row throws an error that echoes a fictional
 * sentinel request (the classifier's as JSON, the adjudicator's as bare text): the decision is the
 * same as before, the warn is still written, and no 12-character run of the sentinel appears in
 * anything handed to the logger.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ logged: [] as unknown[][] }));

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

const { classifyCrisis } = await import('../crisis-classifier.js');
const { adjudicatedCheckin, shadowAdjudication } = await import('../crisis-adjudicator.js');

const SENTINEL = 'riley test said the long drive to the lake house left her worn out';
const PIECES = Array.from({ length: SENTINEL.length - 11 }, (_, i) => SENTINEL.slice(i, i + 12));
const holdsWords = (value: unknown): string[] => {
  const text = JSON.stringify(value).toLowerCase();
  return PIECES.filter((p) => text.includes(p));
};

/** An SDK-style error: a class name, a numeric status, and a message that echoes the request. */
class ApiError extends Error {
  readonly status = 400;
  constructor(request: string) {
    super(`400 Bad Request: invalid content in request ${request}`);
    this.name = 'ApiError';
  }
}

const settle = () =>
  new Promise<void>((r) => {
    setTimeout(r, 0);
  });

beforeEach(() => {
  h.logged = [];
});

describe('the crisis model-call catches log no part of the caller’s words (#4576)', () => {
  it.each([
    ['an SDK error echoing the request', (req: string) => new ApiError(req), 'ApiError', 400],
    ['a bare string echoing the request', (req: string) => req, 'string', undefined],
  ])(
    'classifier, %s: no verdict (the pattern guard alone, as before), class and status only',
    async (_, thrown, error, status) => {
      const generate = async (_prompt: string, request: string): Promise<string> => {
        throw thrown(request);
      };
      const verdict = await classifyCrisis({ latest: SENTINEL, earlier: [] }, generate);
      expect(verdict).toBeNull();
      const message = 'Crisis classifier failed; using pattern guard alone';
      expect(h.logged.find((args) => args[1] === message)).toEqual([{ error, status }, message]);
      expect(holdsWords(h.logged)).toEqual([]);
    }
  );

  it.each(['live', 'shadow'] as const)(
    'adjudicator run that fails (%s): no check-in (escalates as before), class and status only',
    async (mode) => {
      const result = Promise.reject(new ApiError(SENTINEL));
      expect(await adjudicatedCheckin({ mode, result })).toBe(false);
      await settle();
      const message = 'CRISIS_ADJUDICATOR run failed, escalating as before';
      expect(h.logged.find((args) => args[1] === message)).toEqual([
        { mode, error: 'ApiError', status: 400 },
        message,
      ]);
      expect(holdsWords(h.logged)).toEqual([]);
    }
  );

  it('adjudicator shadow whose reads fail: never rejects, class and status only', async () => {
    const reads = Promise.reject(new ApiError(SENTINEL));
    const lines = [{ speaker: 'caller' as const, text: SENTINEL }];
    const options = { pattern: 'none', source: 'gate' } as const;
    expect(() => shadowAdjudication(reads, lines, options)).not.toThrow();
    await settle();
    const message = 'CRISIS_ADJUDICATOR shadow failed';
    expect(h.logged.find((args) => args[1] === message)).toEqual([
      { source: 'gate', error: 'ApiError', status: 400 },
      message,
    ]);
    expect(holdsWords(h.logged)).toEqual([]);
  });

  it('the sentinel is caught when a log does carry it (the check can fail)', () => {
    h.logged.push([{ error: String(new ApiError(SENTINEL)) }, 'any']);
    expect(holdsWords(h.logged).length).toBeGreaterThan(0);
  });
});
