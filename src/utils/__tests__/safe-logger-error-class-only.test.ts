/**
 * With LOG_ERROR_CLASS_ONLY=true the safe logger writes no text from an error (#4949): a
 * message with no quote in it passes today's cut whole, so "no contact named <a person>"
 * reached the log. Through the REAL safe logger to the stderr sink, a fictional name in a
 * message, a cause, an AggregateError and a frame-like message line never appears; the
 * class, code, status, frames and the message's length do. Text comes back only on a local
 * run that opts in, and with the flag off the logs are today's, but for one declared
 * exception: a thrown value that is neither an object nor a string logs as its type.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.unmock('../safe-logger.js'); // the real logger and its sink, not setup.ts's stub
import { createLogger, getLogger } from '../safe-logger.js';
import { redactErrorValue } from '../error-text.js';
import { flagValueOn } from '../../config/env-flag-value.js';
import { LOG_ERROR_CLASS_ONLY } from '../../config/flags/LOG_ERROR_CLASS_ONLY.js';
import { LOG_ERROR_TEXT_LOCAL } from '../../config/flags/LOG_ERROR_TEXT_LOCAL.js';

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
  vi.unstubAllGlobals();
});

const ENV_KEYS = ['LOG_ERROR_CLASS_ONLY', 'LOG_ERROR_TEXT_LOCAL', 'LIVEKIT_URL'] as const;

/** Whether an error keeps its message under this env, read live as the logger reads it. */
function keepsText(env: Partial<Record<(typeof ENV_KEYS)[number], string>>): boolean {
  for (const key of ENV_KEYS) vi.stubEnv(key, env[key]);
  return 'message' in (redactErrorValue(new Error(SAID)) as object);
}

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
    ['a look-alike of localhost', { ...optIn, LIVEKIT_URL: 'ws://localhost.example.com' }, false],
    ['a look-alike of 127.0.0.1', { ...optIn, LIVEKIT_URL: 'ws://127.0.0.1.example.com' }, false],
  ])('%s', (_label, env, allowed) => {
    expect(keepsText(env)).toBe(allowed);
  });

  it('an env whose LIVEKIT_URL getter throws: counts as deployed', () => {
    const env = Object.defineProperty({ ...optIn }, 'LIVEKIT_URL', {
      enumerable: true,
      get: () => {
        throw new Error('unreadable');
      },
    });
    // process.env takes no getter, so the logger sees a process whose env has one
    vi.stubGlobal('process', Object.assign(Object.create(process), { env }));
    const out = redactErrorValue(new Error(SAID));
    vi.unstubAllGlobals();
    expect(out).not.toHaveProperty('message');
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

  // error-text.ts writes the two defaults in (a utils module may not import a flag file)
  it('an unset flag reads as its own flag file says', () => {
    expect(keepsText({})).toBe(!flagValueOn(undefined, LOG_ERROR_CLASS_ONLY.default));
    const local = { LOG_ERROR_CLASS_ONLY: 'true', LIVEKIT_URL: 'ws://localhost:7880' };
    expect(keepsText(local)).toBe(flagValueOn(undefined, LOG_ERROR_TEXT_LOCAL.default));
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

describe('the real safe logger, a first argument that is not plain bindings', () => {
  // pino spreads an array first argument into the line as "0", "1", ...: an Error inside one
  // would bring its own fields along unless the class-only transform reaches it
  const make = () => Object.assign(new TypeError('store refused'), { wanted: SAID });
  function logFirst(first: () => unknown): string[] {
    const all = capture();
    const child = createLogger({ module: 'class-only-test' }).child({ op: 'lookup' });
    for (const log of [createLogger({ module: 'class-only-test' }), child, getLogger()]) {
      log.error(first(), 'lookup failed');
    }
    return all()
      .split('\n')
      .filter((l) => l.includes('lookup failed'));
  }

  it.each([['off'], ['on']])('null first, flag %s: the line is written with its msg', (flag) => {
    if (flag === 'on') classOnly();
    const lines = logFirst(() => null);
    expect(lines).toHaveLength(3);
    for (const line of lines) expect(JSON.parse(line)).toMatchObject({ msg: 'lookup failed' });
  });

  it.each([['off'], ['on']])('an array of numbers, flag %s: keys "0" and "1" stay', (flag) => {
    if (flag === 'on') classOnly();
    const lines = logFirst(() => [7, 9]);
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      expect(JSON.parse(line)).toMatchObject({ 0: 7, 1: 9, msg: 'lookup failed' });
    }
  });

  it('flag on, [error] first: only the class-only shape; no own field, name or message', () => {
    classOnly();
    const lines = logFirst(() => [make()]);
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      const field = (JSON.parse(line) as Record<string, Record<string, unknown>>)['0'];
      expect(field).toMatchObject({ name: 'TypeError', msgLen: 'store refused'.length });
      expect(field).not.toHaveProperty('wanted');
      expect(line).not.toMatch(NAME);
      expect(line).not.toContain('store refused');
    }
  });

  it("flag off, [error] first: the line is main's, its own field as pino writes it", () => {
    const lines = logFirst(() => [make()]);
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      expect(line).toContain(`"0":{"wanted":"${SAID}"}`);
      expect(line).not.toContain('store refused');
    }
  });
});

describe('what a class-only error field keeps', () => {
  beforeEach(classOnly);
  const redactErrorField = (value: unknown) => redactErrorValue(value);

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
    ['[12 chars]', '[12 chars]'],
  ])('a string under an error key, %s', (text, logged) => {
    expect(redactErrorField(text)).toBe(logged);
    expect(redactErrorField(redactErrorField(text))).toBe(logged); // a second pass keeps it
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

describe('a thrown value that is neither an object nor a string logs as its type', () => {
  const PHONE = 5551234567;
  function logThrown(value: unknown): string {
    const all = capture();
    const log = createLogger({ module: 'class-only-test' });
    log.error({ err: value }, 'lookup failed');
    log.warn({ error: value }, 'lookup failed');
    return all();
  }

  it.each([
    ['the flag off', () => undefined],
    ['class only', classOnly],
  ])('a phone-shaped number, %s', (_label, setUp) => {
    setUp();
    const out = logThrown(PHONE);
    expect(out.split('\n').filter((l) => l.includes('lookup failed'))).toHaveLength(2);
    expect(out).not.toContain(String(PHONE));
    expect(out).toContain('"err":"number"');
    expect(redactErrorValue(redactErrorValue(PHONE))).toBe('number'); // a second pass keeps it
  });

  it.each([
    [true, 'boolean'],
    [BigInt(PHONE), 'bigint'],
    [Symbol('Odalys'), 'symbol'],
    [null, null],
    [undefined, undefined],
  ])('%s, the flag off', (value, logged) => {
    expect(redactErrorValue(value)).toBe(logged);
  });

  it('the exception stays narrow: a thrown string, the flag off, is cut as today', () => {
    const quoted = 'lookup failed for "Odalys Fenwick"';
    expect(redactErrorValue(quoted)).toBe('lookup failed for …[redacted]');
    expect(logThrown(SAID)).toMatch(NAME); // a quote-free string passes the cut whole, as today
  });
});
