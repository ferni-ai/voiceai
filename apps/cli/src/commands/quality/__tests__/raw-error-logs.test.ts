import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { CONTROL, CONTROL_RAW_LINES, run } from '../raw-error-logs.js';
import { scanSources } from '../raw-error-scan.js';

/** The raw lines of one file's log calls (1-based), and how many calls it saw. */
function scan(text: string, file = 'src/x.ts'): { raw: number[]; calls: number; allowed: number } {
  const s = scanSources({ [file]: text })[file];
  if (!s) throw new Error(`no scan for ${file}`);
  return { raw: s.raw.map((r) => r.line), calls: s.calls, allowed: s.allowed.length };
}
const inCatch = (body: string): string => `try { go(); } catch (err) {\n${body}\n}\n`;

describe('raw error logs: what counts as error text', () => {
  it('the built-in control trips on its three raw lines and passes its safe ones', () => {
    expect(scan(CONTROL)).toEqual({ raw: CONTROL_RAW_LINES, calls: 8, allowed: 0 });
  });

  it.each([
    ['the caught error stringified', 'log.error({ error: String(err) }, "x");'],
    ['the caught error passed whole', 'log.error({ err }, "x");'],
    ['its message', 'log.warn({ reason: (err as Error).message }, "x");'],
    ['its stack', 'logger.error({ stack: (err as Error).stack }, "x");'],
    ['a template built first', 'const m = `failed: ${String(err)}`;\nlog.error(m);'],
    ['an object filled in later', 'const d: any = {};\nd.error = String(err);\nlog.warn(d, "x");'],
    [
      'a sliced message',
      'const short = (err as Error).message.slice(0, 80);\nturnLog.info({ short }, "x");',
    ],
  ])('%s is raw', (_name, body) => {
    expect(scan(inCatch(body)).raw).toHaveLength(1);
  });

  it('a .catch callback parameter and a callee returned .error are raw', () => {
    expect(scan('go().catch((e) => { log.warn({ e }, "x"); });').raw).toEqual([1]);
    expect(scan('const r = call();\nlog.warn({ reason: r.error }, "fell back");').raw).toEqual([2]);
  });

  it.each([
    ['the safe fields', 'log.error(errorFields(err), "x");'],
    ['a spread of the safe fields', 'log.error({ ...errorFields(err), id }, "x");'],
    ['a stack cut to frames', 'log.error({ stack: errorFrames(err) }, "x");'],
    ['a call to a method named error', 'log.info({ sent: reply.error("bad request") }, "x");'],
    ['a number field named like an error', 'log.info({ count: errorCount }, "x");'],
    [
      'a length, a test, a type and a class name',
      'log.info({ n: String(err).length, has: !!err, t: typeof err, e: err instanceof TypeError, c: (err as Error).name }, "x");',
    ],
    [
      'another field of an object that holds error text',
      'const job: any = {};\njob.error = String(err);\nlog.info({ type: job.type }, "x");',
    ],
    [
      'the result of a call that sent the text',
      'const res = send({ body: String(err) });\nlog.info({ status: res.status }, "x");',
    ],
    [
      'a function stored on an object',
      'const session: any = {};\nsession.interrupt = () => String(err);\nlog.info({ session }, "x");',
    ],
  ])('%s is not raw', (_name, body) => {
    expect(scan(inCatch(body)).raw).toEqual([]);
  });

  it('a callback in a logged value counts only what it returns', () => {
    const body = [
      'log.info(',
      '  { ids: list.map((x) => {',
      '    log.warn({ error: String(err) }, "y");',
      '    return x.id;',
      '  }), done: go().catch((e) => 0) },',
      '  "x"',
      ');',
    ].join('\n');
    expect(scan(inCatch(body)).raw).toEqual([4]);
  });

  it('a variable with the same name in another function is not followed', () => {
    const text =
      'function a() { try {} catch (err) { const msg = String(err); log.debug(errorFields(err)); } }\nfunction b() { const msg = "static"; log.info(msg); }';
    expect(scan(text)).toEqual({ raw: [], calls: 2, allowed: 0 });
  });

  it('a call on a non-logger receiver is not a log call', () => {
    expect(scan(inCatch('res.error(String(err));\nconsole.error(String(err));')).calls).toBe(0);
  });
});

describe('raw error logs: the allowlist', () => {
  const text = inCatch('log.trace({ at: new Error().stack }, "SESSION_INTERRUPT");');

  it('keeps the reviewed SESSION_INTERRUPT line in live-call-behaviors, and only there', () => {
    expect(scan(text, 'src/agents/multi-agent/live-call-behaviors.ts')).toMatchObject({
      raw: [],
      allowed: 1,
    });
    expect(scan(text, 'src/agents/other.ts')).toMatchObject({ raw: [2], allowed: 0 });
  });
});

describe('raw error logs: run', () => {
  let root: string;
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('fails, reporting nothing, when the control stops tripping', () => {
    root = mkdtempSync(join(tmpdir(), 'raw-error-logs-'));
    writeFileSync(join(root, 'a.ts'), inCatch('log.error({ error: String(err) }, "a failed");'));
    const lines: string[] = [];
    const quiet = CONTROL.replace(/log\.(error|warn)\((msg|data)/g, 'log.$1(errorFields($2)');
    expect(run(root, ['a.ts'], (l) => lines.push(l), quiet)).toBe(2);
    expect(lines).toEqual([
      expect.stringMatching(
        /^RAW ERROR LOGS: CONTROL FAILED: expected raw lines 4,7,15 of 8 calls, got 15 of 8\./
      ),
    ]);
  });

  it('reports each raw site and the totals, and passes while report-only', () => {
    root = mkdtempSync(join(tmpdir(), 'raw-error-logs-'));
    writeFileSync(join(root, 'a.ts'), inCatch('log.error({ error: String(err) }, "a failed");'));
    writeFileSync(join(root, 'b.ts'), inCatch('log.error(errorFields(err), "b failed");'));
    const lines: string[] = [];
    expect(run(root, ['a.ts', 'b.ts'], (l) => lines.push(l))).toBe(0);
    expect(lines).toEqual([
      'a.ts: LOG CALLS 1 RAW 1 ALLOWED 0',
      `  RAW a.ts:2: log.error({ error: String(err) }, "a failed")`,
      expect.stringMatching(
        /^RAW ERROR LOGS: control tripped \(4,7,15\); files 2, log calls 2, raw 1, allowed 0\. Report-only/
      ),
    ]);
  });
});
