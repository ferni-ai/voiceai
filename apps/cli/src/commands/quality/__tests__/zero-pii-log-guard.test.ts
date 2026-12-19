import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  FORBIDDEN_PII_LOG_KEYS,
  isZeroPiiLogPath,
  scanZeroPiiLogs,
  zeroPiiLogGate,
} from '../zero-pii-log-guard.js';

let root: string;
function repo(files: Record<string, string>): { root: string; files: string[] } {
  root = mkdtempSync(join(tmpdir(), 'zero-pii-log-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return { root, files: Object.keys(files) };
}

const scan = (files: Record<string, string>) => {
  const r = repo(files);
  return scanZeroPiiLogs(r.root, r.files);
};

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

describe('zero-pii-log-guard: scoped paths', () => {
  it('checks ontology, dreaming, and reasoning trees only', () => {
    expect(isZeroPiiLogPath('src/memory/ontology/use-cases/record.ts')).toBe(true);
    expect(isZeroPiiLogPath('src/intelligence/dreaming/night-pass.ts')).toBe(true);
    expect(isZeroPiiLogPath('src/intelligence/reasoning/graph-walk.ts')).toBe(true);
    expect(isZeroPiiLogPath('src/services/other.ts')).toBe(false);
  });
});

describe('zero-pii-log-guard: safe vs forbidden logger payloads', () => {
  it('passes when logger calls emit only opaque IDs, counts, hashes, or enum reasons', () => {
    const r = repo({
      'src/memory/ontology/use-cases/ok.ts': [
        'export function run(log: { info: (o: object, m: string) => void }): void {',
        "  log.info({ entityId: 'e_1', claimCount: 3, quoteHash: 'abc123', reason: 'merged' }, 'done');",
        '}',
      ].join('\n'),
      'src/intelligence/dreaming/ok.ts': [
        'export function build(data: { quote: string }): { quote: string } {',
        '  return { quote: data.quote };',
        '}',
      ].join('\n'),
      'src/services/unscoped.ts': [
        'export function f(log: { info: (o: object) => void }, quote: string): void {',
        '  log.info({ quote });',
        '}',
      ].join('\n'),
    });
    expect(scanZeroPiiLogs(r.root, r.files)).toEqual([]);
    const messages: string[] = [];
    expect(zeroPiiLogGate(r.root, r.files, (m) => messages.push(m))).toBe(false);
  });

  it('catches every forbidden PII key across info/warn/error/debug, shorthand, string keys, and nested objects', () => {
    const allKeys = FORBIDDEN_PII_LOG_KEYS.map((k) => `${k}: 'x'`).join(', ');
    const found = scan({
      'src/memory/ontology/bad-all.ts': `log.info({ ${allKeys} }, 'leak');\n`,
      'src/intelligence/dreaming/bad-shorthand.ts': [
        'const quote = "secret";',
        'dreamLogger.warn({ quote, nested: { "displayName": "Alice" } }, "warn");',
      ].join('\n'),
      'src/intelligence/reasoning/bad-this.ts': [
        'this.log.error({ items: [{ email: "a@b.com" }] }, "err");',
        'createLogger("r").debug({ rawBody: "text" }, "dbg");',
      ].join('\n'),
    });

    expect(found.map((v) => `${v.file}:${v.method}:${v.key}`).sort()).toEqual([
      'src/intelligence/dreaming/bad-shorthand.ts:warn:displayName',
      'src/intelligence/dreaming/bad-shorthand.ts:warn:quote',
      'src/intelligence/reasoning/bad-this.ts:debug:rawBody',
      'src/intelligence/reasoning/bad-this.ts:error:email',
      'src/memory/ontology/bad-all.ts:info:displayName',
      'src/memory/ontology/bad-all.ts:info:email',
      'src/memory/ontology/bad-all.ts:info:factValue',
      'src/memory/ontology/bad-all.ts:info:phoneNumber',
      'src/memory/ontology/bad-all.ts:info:quote',
      'src/memory/ontology/bad-all.ts:info:rawBody',
      'src/memory/ontology/bad-all.ts:info:rawQuote',
      'src/memory/ontology/bad-all.ts:info:transcript',
    ]);
  });

  it('returns true from zeroPiiLogGate when any violation is present', () => {
    const r = repo({
      'src/memory/ontology/bad.ts': 'logger.info({ transcript: "private" }, "turn");\n',
    });
    const messages: string[] = [];
    expect(zeroPiiLogGate(r.root, r.files, (m) => messages.push(m))).toBe(true);
    expect(messages.join('\n')).toContain('zero-pii-log-guard');
    expect(messages.join('\n')).toContain('transcript');
  });
});
