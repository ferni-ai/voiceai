/**
 * Ratchet: no log call carries error text under a key other than err/error (#4949 follow-up).
 * log-error-text-shapes.ts says which calls do: `errorMessage: error.message`, `stack: e.stack`,
 * `reason: String(e)`, `note: (err as Error).message`. The safe logger cuts quoted spans out of
 * error text only in err/error fields, and a stack's first line is its message, so these go out
 * whole. Log `err: e` instead, or the error's class or length.
 *
 * The census is a lower bound (see the shapes file): it reads object-literal fields of
 * logger-named calls only.
 *
 * The lists below hold the sites that still do it, each by what it logs. A new site fails; so
 * does a listed site that is gone (remove it here and lower BASELINE, so the list only shrinks).
 * The fixes land in this order, each removing its list: crash-analytics; the knowledge-graph
 * extractors and token.ts; the rest, in two parts.
 */
import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';
import { describe, expect, it } from 'vitest';
import { type ErrorTextLog, errorTextLogsIn } from './log-error-text-shapes.js';

const ROOT = join(__dirname, '..', '..', '..');
const SKIP_DIR = /^(__tests__|__mocks__|node_modules|tests|cli)$/;
const SKIP_FILE = /\.(test|spec)\.ts$|\.d\.ts$/;

/** File -> what each of its sites logs, as written (`errorMessage: error.message`). */
type Sites = Record<string, string[]>;

/** Fix 1: crash-analytics logs each crash's message and stack under its own keys. */
const CRASH_ANALYTICS: Sites = {
  'src/agents/shared/crash-analytics.ts': [
    'errorMessage: errorObj.message',
    'errorMessage: crashEvent.error.message',
    'errorMessage: error.message',
    'stack: error.stack',
    'errorMessage: error.message',
    'errorMessage: error.message',
    'stack: error.stack',
    'message: warning.message',
    'stack: warning.stack',
  ],
};

/** Fix 2: a JSON parse error can quote the model's output; token.ts logs lookup errors as a note. */
const EXTRACTORS_AND_TOKEN: Sites = {
  'src/memory/knowledge-graph/extractors/llm-entity-extractor.ts': [
    'parseError: String(parseError)',
  ],
  'src/memory/knowledge-graph/extractors/llm-fact-extractor.ts': ['parseError: String(parseError)'],
  'src/memory/knowledge-graph/extractors/llm-relationship-extractor.ts': [
    'parseError: String(parseError)',
  ],
  'src/servers/api/routes/token.ts': [
    'note: (geoErr as Error).message',
    'note: (profileErr as Error).message',
    'note: (geoErr as Error).message',
  ],
};

/** Fixes 3 and 4: the rest. */
const REST: Sites = {
  'src/agents/shared/tts-wrapper.ts': ['reason: String(reason)'],
  'src/intelligence/context-builders/personality-context.ts': [
    'stack: error instanceof Error ? error.stack : undefined',
  ],
  'src/services/identity/identity-error-handler.ts': ['message: identityError.message'],
  'src/services/identity/token-revocation.ts': ["cause: String(cause ?? 'none')"],
  'src/services/self-healing/cloud-run-restart.ts': ['stack: error.stack'],
  'src/services/self-healing/session-recovery.ts': ['originalError: error.message'],
  'src/tools/handoff/pre-validation.ts': [
    'errors: errors.map((e) => ({ code: e.code, message: e.message }))',
  ],
  'src/utils/background-task.ts': [
    "errors: failures.map((f) => (f.status === 'rejected' ? String(f.reason) : ''))",
  ],
  'src/utils/native-binding-guard.ts': ['stack: error.stack'],
  'src/utils/safe-fire-and-forget.ts': [
    'reason: reason instanceof Error ? reason.message : String(reason)',
    'reason: reason instanceof Error ? reason.message : String(reason)',
  ],
  'src/utils/session-registry.ts': ['stack: error.stack'],
};

const ALLOWED: Sites[] = [CRASH_ANALYTICS, EXTRACTORS_AND_TOKEN, REST];
/** How many sites the lists hold. Lower it with each fix; it never goes up. */
const BASELINE = 27;

function productionFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIR.test(entry.name)) productionFiles(join(dir, entry.name), out);
    } else if (entry.name.endsWith('.ts') && !SKIP_FILE.test(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

/** The lists as one: every site that may still log error text, per file. */
function listed(lists: Sites[]): Sites {
  const all: Sites = {};
  for (const list of lists) {
    for (const [file, whats] of Object.entries(list)) all[file] = [...(all[file] ?? []), ...whats];
  }
  return all;
}

const total = (sites: Sites): number =>
  Object.values(sites).reduce((sum, whats) => sum + whats.length, 0);

/**
 * What the ratchet reports for `found` (every site that logs error text, per file): a site no
 * list covers, and a listed site that is no longer there.
 */
export function unreviewed(found: Record<string, ErrorTextLog[]>, allowed: Sites): string[] {
  const out: string[] = [];
  for (const [file, logs] of Object.entries(found)) {
    const waiting = [...(allowed[file] ?? [])];
    for (const log of logs) {
      const at = waiting.indexOf(log.what);
      if (at === -1) out.push(`${file}:${log.line} ${log.what}`);
      else waiting.splice(at, 1);
    }
    out.push(...waiting.map((what) => `${file}: '${what}' is gone, remove it from the list`));
  }
  for (const [file, whats] of Object.entries(allowed)) {
    if (!found[file]) out.push(...whats.map((what) => `${file}: '${what}' is gone, remove it`));
  }
  return out;
}

const call = (args: string): string => `log.warn(${args});`;

describe('log-error-text-shapes: which calls log error text outside err/error', () => {
  const flags = (source: string): string[] => errorTextLogsIn(source).map((n) => n.what);

  it('flags a message, a stack, String() and an interpolation of an error', () => {
    expect(flags(call("{ errorMessage: error.message }, 'x'"))).toEqual([
      'errorMessage: error.message',
    ]);
    expect(flags(call("{ stack: e.stack }, 'x'"))).toEqual(['stack: e.stack']);
    expect(flags(call("{ reason: String(e) }, 'x'"))).toEqual(['reason: String(e)']);
    expect(flags(call("{ note: (geoErr as Error).message }, 'x'"))).toEqual([
      'note: (geoErr as Error).message',
    ]);
    expect(flags(call("{ detail: `failed: ${err}` }, 'x'"))).toEqual(['detail: `failed: ${err}`']);
    expect(flags("getLogger().error({ why: crashEvent.error.message }, 'x');")).toEqual([
      'why: crashEvent.error.message',
    ]);
    expect(flags("this.logger.info({ cause: String(cause ?? 'none') }, 'x');")).toEqual([
      "cause: String(cause ?? 'none')",
    ]);
  });

  it('does not flag err/error keys, lengths, other values, or a non-logger call', () => {
    expect(flags(call("{ err: e, error: String(error) }, 'x'"))).toEqual([]);
    expect(flags(call("{ messageLength: error.message.length }, 'x'"))).toEqual([]);
    expect(flags(call("{ textLen: String(err).length }, 'x'"))).toEqual([]);
    expect(flags(call("{ message: result.message, pattern: String(pattern) }, 'x'"))).toEqual([]);
    expect(flags(call("{ serviceId: String(id), sent: params.message }, 'x'"))).toEqual([]);
    expect(flags("console.warn({ reason: String(e) }, 'x');")).toEqual([]);
    expect(flags("emitter.emit({ reason: String(e) }, 'x');")).toEqual([]);
    expect(flags('log.warn(`failed: ${err}`);')).toEqual([]); // a message string, not a field
  });

  it('still flags a call split over lines or made with ?.', () => {
    expect(flags("log\n  .warn(\n    { reason: String(e) },\n    'x'\n  );")).toEqual([
      'reason: String(e)',
    ]);
    expect(flags("log.warn?.({ stack: e.stack }, 'x');")).toEqual(['stack: e.stack']);
    expect(flags("log.warn ({ stack: e.stack }, 'x');")).toEqual(['stack: e.stack']);
  });

  it('still flags type arguments, a comment before the paren, and a space after the dot', () => {
    expect(flags("log.warn<Ctx>({ reason: String(e) }, 'x');")).toEqual(['reason: String(e)']);
    expect(flags("log.warn // c\n  ({ reason: String(e) }, 'x');")).toEqual(['reason: String(e)']);
    expect(flags("log. warn({ stack: e.stack }, 'x');")).toEqual(['stack: e.stack']);
  });

  it('skips a file with error text but no level call, and a computed level call', () => {
    expect(flags("const note = { reason: String(e) };\nsend(note, 'x');")).toEqual([]);
    // log['warn'](...) is not read today (the callee must be a property access); pinned so a
    // prefilter change cannot quietly start or stop reading it.
    expect(flags("log['warn']({ reason: String(e) }, 'x');")).toEqual([]);
  });

  it('reads each file afresh: a hit early in a short file after a long one', () => {
    const long = `${'const pad = 1;\n'.repeat(40)}${call("{ stack: error.stack }, 'x'")}`;
    expect(flags(long)).toEqual(['stack: error.stack']);
    expect(flags(call("{ stack: e.stack }, 'y'"))).toEqual(['stack: e.stack']);
    expect(flags(call("{ reason: String(e) }, 'z'"))).toEqual(['reason: String(e)']);
  });
});

describe('error-text ratchet', () => {
  it('a new site turns it red, and a fixed site must leave the list', () => {
    // plant: a production file that logs a rejection reason as text, on no list
    const plant = errorTextLogsIn(call("{ userId, reason: String(e) }, 'x'"));
    expect(unreviewed({ 'src/new/file.ts': plant }, {})).toEqual([
      'src/new/file.ts:1 reason: String(e)',
    ]);
    // plant: a second site in a file whose first one is listed
    const two = errorTextLogsIn(
      `${call("{ stack: e.stack }, 'x'")}\n${call("{ stack: e.stack }, 'y'")}`
    );
    expect(unreviewed({ 'src/a.ts': two }, { 'src/a.ts': ['stack: e.stack'] })).toEqual([
      'src/a.ts:2 stack: e.stack',
    ]);
    // a listed site that was fixed is reported, so the list only shrinks
    expect(unreviewed({}, { 'src/b.ts': ['parseError: String(parseError)'] })).toEqual([
      "src/b.ts: 'parseError: String(parseError)' is gone, remove it",
    ]);
  });

  it('the lists hold BASELINE sites, and BASELINE never goes above the first census (27)', () => {
    expect(total(listed(ALLOWED))).toBe(BASELINE);
    expect(BASELINE).toBeLessThanOrEqual(27);
  });

  it('no production log call carries error text outside err/error unless a list holds it', () => {
    const found: Record<string, ErrorTextLog[]> = {};
    for (const file of productionFiles(join(ROOT, 'src'))) {
      const rel = relative(ROOT, file);
      const logs = errorTextLogsIn(readFileSync(file, 'utf8'), rel);
      if (logs.length) found[rel] = logs;
    }
    expect(unreviewed(found, listed(ALLOWED))).toEqual([]);
  });
});
