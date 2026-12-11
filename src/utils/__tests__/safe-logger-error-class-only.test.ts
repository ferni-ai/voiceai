/**
 * With LOG_ERROR_CLASS_ONLY=true the safe logger writes no text from an error (#4949): a
 * message with no quote in it passes today's cut whole, so "no contact named <a person>"
 * reached the log. Through the REAL safe logger to the stderr sink, a fictional name in a
 * message, a cause, an AggregateError and a frame-like message line never appears; the
 * class, code, status, frames and the message's length do. Text comes back only on a local
 * run that opts in, and with the flag off the logs are today's.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.unmock('../safe-logger.js'); // the real logger and its sink, not setup.ts's stub
import { createLogger, getLogger } from '../safe-logger.js';
import { errorTextAllowed, redactErrorField, redactErrorValue } from '../error-text.js';

const NAME = /odalys|fenwick/i;
const SAID = 'no contact named Odalys Fenwick';

function capture(): () => string {
  const out: string[] = [];
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
    out.push(String(chunk));
    return true;
  });
  return () => out.join('');
}

function classOnly(): void {
  vi.stubEnv('LOG_ERROR_CLASS_ONLY', 'true');
  vi.stubEnv('LOG_ERROR_TEXT_LOCAL', '');
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('when an error may keep its text', () => {
  const flag = { LOG_ERROR_CLASS_ONLY: 'true' };
  const optIn = { ...flag, LOG_ERROR_TEXT_LOCAL: 'true' };
  it.each([
    ['the flag off: today', {}, true],
    ['the flag set to a word it does not know: off, today', { LOG_ERROR_CLASS_ONLY: 'yes' }, true],
    ['an opt-in it does not know: class only', { ...flag, LOG_ERROR_TEXT_LOCAL: 'yes' }, false],
    ['the flag on, every other signal absent', flag, false],
    ['a local URL without the opt-in', { ...flag, LIVEKIT_URL: 'ws://localhost:7880' }, false],
    ['the opt-in on a deployed agent', { ...optIn, LIVEKIT_URL: 'wss://x.livekit.cloud' }, false],
    ['the opt-in with an unreadable URL', { ...optIn, LIVEKIT_URL: 'not a url' }, false],
    ['the opt-in with no URL: counts as deployed', optIn, false],
    ['the opt-in with an empty URL: counts as deployed', { ...optIn, LIVEKIT_URL: '' }, false],
    ['the opt-in on localhost', { ...optIn, LIVEKIT_URL: 'ws://localhost:7880' }, true],
    ['the opt-in on 127.0.0.1', { ...optIn, LIVEKIT_URL: 'ws://127.0.0.1:7880' }, true],
    ['the opt-in on [::1]', { ...optIn, LIVEKIT_URL: 'ws://[::1]:7880' }, true],
  ])('%s', (_label, env, allowed) => {
    expect(errorTextAllowed(env)).toBe(allowed);
  });

  it('an env whose LIVEKIT_URL getter throws: counts as deployed', () => {
    const env = Object.defineProperty({ ...optIn }, 'LIVEKIT_URL', {
      enumerable: true,
      get: () => {
        throw new Error('unreadable');
      },
    });
    expect(errorTextAllowed(env)).toBe(false);
  });

  it('reads the live env on every call, so the flag needs no restart', () => {
    const error = new Error(SAID);
    expect(redactErrorValue(error)).toMatchObject({ message: SAID });
    classOnly();
    expect(redactErrorValue(error)).not.toHaveProperty('message');
    vi.stubEnv('LOG_ERROR_TEXT_LOCAL', 'true');
    vi.stubEnv('LIVEKIT_URL', 'ws://localhost:7880');
    expect(redactErrorValue(error)).toMatchObject({ message: SAID });
  });
});

describe('the real safe logger, class only', () => {
  function logEverywhere(make: () => unknown): string {
    const all = capture();
    const child = createLogger({ module: 'class-only-test' }).child({ op: 'lookup' });
    for (const log of [createLogger({ module: 'class-only-test' }), child, getLogger()]) {
      log.error({ error: make() }, 'lookup failed');
      log.warn({ err: make() }, 'lookup failed');
      log.info({ result: { failure: make() } }, 'lookup failed');
    }
    return all();
  }

  it('the control: with the flag off a quote-free message reaches the log whole', () => {
    expect(logEverywhere(() => new Error(SAID))).toMatch(NAME);
  });

  it('an Error naming a person: no line carries the name; class, frames and length stay', () => {
    classOnly();
    const out = logEverywhere(() => new TypeError(SAID));
    expect(out.split('\n').filter((l) => l.includes('lookup failed'))).toHaveLength(9);
    expect(out).not.toMatch(NAME);
    expect(out).toContain('"name":"TypeError"');
    expect(out).toContain(`"msgLen":${SAID.length}`);
    expect(out).toMatch(/"stack":"\s+at /);
  });

  it('a cause chain with the name two deep', () => {
    classOnly();
    const make = () =>
      new Error('lookup failed', {
        cause: new Error('store failed', { cause: new RangeError(SAID) }),
      });
    const out = logEverywhere(make);
    expect(out).not.toMatch(NAME);
    expect(out).toContain('"name":"RangeError"');
  });

  it('an AggregateError with the name in its second error', () => {
    classOnly();
    const make = () => new AggregateError([new Error('one'), new Error(SAID)], 'all failed');
    const out = logEverywhere(make);
    expect(out).not.toMatch(NAME);
    expect(out).toContain('"name":"AggregateError"');
  });

  it('a message line that looks like a stack frame', () => {
    classOnly();
    const out = logEverywhere(() => new Error(`lookup failed\n    at Odalys Fenwick (home)`));
    expect(out).not.toMatch(NAME);
    expect(out).toMatch(/"stack":"\s+at /);
  });
});

describe('the real safe logger, an Error logged first: log.error(err, msg)', () => {
  // own fields ride along with an Error: a lookup error that keeps the name it looked for
  const make = () => Object.assign(new TypeError('lookup failed'), { wanted: SAID });
  function logFirst(): string {
    const all = capture();
    const child = createLogger({ module: 'class-only-test' }).child({ op: 'lookup' });
    for (const log of [createLogger({ module: 'class-only-test' }), child, getLogger()]) {
      log.error(make(), 'lookup failed');
    }
    return all();
  }

  it('the control: with the flag off its own field reaches the log, as today', () => {
    expect(logFirst()).toMatch(NAME);
  });

  it('with the flag on no line carries the name, and the class stays', () => {
    classOnly();
    const out = logFirst();
    expect(out.split('\n').filter((l) => l.includes('lookup failed'))).toHaveLength(3);
    expect(out).not.toMatch(NAME);
    expect(out).toContain('"name":"TypeError"');
  });
});

describe('what a class-only error field keeps', () => {
  it('the name only when it is identifier-shaped', () => {
    const named = (name: string) => Object.assign(new Error('x'), { name });
    expect(redactErrorField(named('TypeError'))).toMatchObject({ name: 'TypeError' });
    expect(redactErrorField(named('firebase.FirebaseError'))).toMatchObject({
      name: 'firebase.FirebaseError',
    });
    expect(redactErrorField(named('Odalys Fenwick'))).toMatchObject({ name: 'Error' });
    expect(redactErrorField(named('x'.repeat(61)))).toMatchObject({ name: 'Error' });
  });

  it.each([
    ['ECONNRESET', true],
    ['ERR_INVALID_ARG_TYPE', true],
    [404, true],
    ['A'.repeat(40), true],
    ['A'.repeat(41), false],
    ['permission-denied', false],
    ['contact Odalys Fenwick', false],
    [Number.NaN, false],
  ])('the code %s kept: %s', (code, kept) => {
    const out = redactErrorField(Object.assign(new Error('x'), { code })) as object;
    if (kept) expect(out).toHaveProperty('code', code);
    else expect(out).not.toHaveProperty('code');
  });

  it('a numeric status, never a string one', () => {
    expect(redactErrorField(Object.assign(new Error('x'), { status: 503 }))).toMatchObject({
      status: 503,
    });
    expect(redactErrorField(Object.assign(new Error('x'), { status: SAID }))).not.toHaveProperty(
      'status'
    );
  });

  it.each([
    ['TypeError', 'TypeError'],
    ['DOMException', 'DOMException'],
    ['object', 'object'],
    ['ECONNREFUSED', 'ECONNREFUSED'],
    ['Odalys', '[6 chars]'],
    [SAID, `[${SAID.length} chars]`],
  ])('a string under an error key, %s', (text, logged) => {
    expect(redactErrorField(text)).toBe(logged);
  });

  it('a cause chain stops three deep, and an AggregateError keeps five errors', () => {
    let chain: Error = new Error('root');
    for (let i = 0; i < 5; i += 1) chain = new Error(`level ${i}`, { cause: chain });
    const out = redactErrorField(chain) as { cause?: { cause?: { cause?: { cause?: unknown } } } };
    expect(out.cause?.cause?.cause).toBeDefined();
    expect(out.cause?.cause?.cause?.cause).toBeUndefined();
    const many = new AggregateError(
      Array.from({ length: 8 }, () => new Error('x')),
      'all'
    );
    expect((redactErrorField(many) as { errors: unknown[] }).errors).toHaveLength(5);
  });

  it('applied twice it gives the same field (processBindings, then the pino serializer)', () => {
    const error = Object.assign(new TypeError(SAID), { code: 'ENOENT', status: 404 });
    const once = redactErrorField(error);
    expect(redactErrorField(once)).toEqual(once);
    expect(JSON.stringify(once)).not.toMatch(NAME);
  });
});
