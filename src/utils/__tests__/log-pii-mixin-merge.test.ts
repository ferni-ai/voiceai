/**
 * The pii redaction around pino's mixin merge. agents 1.11 sets a mixin on every SDK logger,
 * and pino merges the record into the mixin's fields before the `log` formatter runs, so the
 * merge is the first read of a record. Drives the real SDK logger (initializeSdkLogger, then
 * log()) and reads the bytes it writes to process.stdout. All text here is invented.
 */
import { log } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { initializeSdkLogger } from '../../agents/gce/sdk-logger-options.js';

const PROD = { NODE_ENV: 'production' }; // no FIRESTORE_DATABASE: counts as prod
const DEV = { NODE_ENV: 'production', FIRESTORE_DATABASE: 'ferni-dev' };

const SAID = 'a lantern swinging over the canal';
const NOTE = 'seven gulls on the harbor wall';
const ID = 'sp_merge_1';

let written: string[] = [];
const realWrite = process.stdout.write;

beforeEach(() => {
  written = [];
  process.stdout.write = ((chunk: string | Uint8Array) => {
    written.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
    return true;
  }) as typeof process.stdout.write;
});

afterEach(() => {
  process.stdout.write = realWrite;
  vi.useRealTimers();
});

function pinoSymbol(logger: object, description: string): symbol {
  const found = Object.getOwnPropertySymbols(logger).find((s) => s.description === description);
  if (!found) throw new Error(`pino has no ${description} symbol: the test cannot reach it`);
  return found;
}

/** Runs `fn` with the logger's merge set back to pino's own (no wrap), then restores it. */
function withPinoMerge(fn: () => void): void {
  const logger = log();
  const key = pinoSymbol(logger, 'pino.mixinMergeStrategy');
  const wrapped: unknown = Reflect.get(logger, key);
  Reflect.set(logger, key, undefined); // pino falls back to Object.assign(mixin, record)
  try {
    fn();
  } finally {
    Reflect.set(logger, key, wrapped);
  }
}

/** A record no pass can read: every enumeration of its keys throws. */
function unreadableRecord(): Record<string, unknown> {
  return new Proxy(
    { 'lk.pii.x': SAID, note: NOTE, speech_id: ID },
    {
      ownKeys() {
        throw new Error('keys unavailable');
      },
    }
  );
}

/** One normal record from one call site, so the mixin's code location is the same each time. */
function logNormal(): void {
  log().info(
    { 'lk.pii.message': SAID, speech_id: ID, nested: { 'lk.pii.args': NOTE, n: 2 } },
    'normal'
  );
}

describe('the 1.11 SDK logger has a mixin, so the merge path is the one exercised', () => {
  it('log() carries a mixin and a merge this module wrapped', () => {
    initializeSdkLogger(PROD);
    const logger = log();
    expect(Reflect.get(logger, pinoSymbol(logger, 'pino.mixin'))).toBeTypeOf('function');
    expect(Reflect.get(logger, pinoSymbol(logger, 'pino.mixinMergeStrategy'))).toBeTypeOf(
      'function'
    );
  });
});

describe('prod: a record that cannot be read at all', () => {
  it('logs only the fixed marker: no field of the record, and none of the mixin', () => {
    initializeSdkLogger(PROD);
    written = [];
    log().info(unreadableRecord(), 'one record');
    const out = written.join('');
    for (const original of [SAID, NOTE, ID, 'lk.pii', 'note', 'speech_id', 'code.']) {
      expect(out).not.toContain(original);
    }
    const r = JSON.parse(out) as Record<string, unknown>;
    expect(r).toMatchObject({ level: 30, msg: 'one record', redaction: 'failed' });
    expect(Object.keys(r).sort()).toEqual(['hostname', 'level', 'msg', 'pid', 'redaction', 'time']);
  });

  it("without the wrap, pino's own merge throws out of the log call (what the wrap prevents)", () => {
    initializeSdkLogger(PROD);
    written = [];
    withPinoMerge(() => {
      expect(() => log().info(unreadableRecord(), 'one record')).toThrow('keys unavailable');
    });
    expect(written.join('')).toBe('');
  });
});

describe('dev: the merge throws as plain pino does', () => {
  it('the same error, wrapped or not, and nothing is written', () => {
    initializeSdkLogger(DEV);
    written = [];
    expect(() => log().info(unreadableRecord(), 'dev record')).toThrow('keys unavailable');
    withPinoMerge(() => {
      expect(() => log().info(unreadableRecord(), 'dev record')).toThrow('keys unavailable');
    });
    expect(written.join('')).toBe('');
  });
});

describe('a record that reads cleanly', () => {
  it.each([
    ['prod', PROD],
    ['dev', DEV],
  ])("%s: byte-identical to pino's own merge", (_label, env) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-02T03:04:05Z'));
    initializeSdkLogger(env);
    written = [];
    logNormal();
    const wrapped = written.join('');
    written = [];
    withPinoMerge(logNormal);
    const plain = written.join('');
    expect(wrapped).not.toBe('');
    expect(wrapped).toBe(plain);
  });

  it('prod: the values under pii keys are still lengths', () => {
    initializeSdkLogger(PROD);
    written = [];
    logNormal();
    const out = written.join('');
    expect(out).not.toContain(SAID);
    expect(out).not.toContain(NOTE);
    expect(JSON.parse(out)).toMatchObject({
      'lk.pii.message': `[${SAID.length} chars]`,
      speech_id: ID,
      nested: { 'lk.pii.args': `[${NOTE.length} chars]`, n: 2 },
    });
  });
});
