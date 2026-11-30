/**
 * #4618 ratchet: no log call carries the text a tool was called with. The model fills a tool's
 * string arguments from what the caller said ("remind me to call my aunt about her test
 * results"), so `getLogger().info(`Setting reminder: ${reminder}`)` writes the caller's words to
 * the prod log. log-tool-arg-shapes.ts says which calls do; log `lengthsOf({ reminder })`
 * (utils/log-lengths.ts), a count or an id instead.
 *
 * log-text-ratchet.test.ts reads conversation text and a memory record's words by name (`text`,
 * `transcript`...), and the name-key ratchet reads names; neither sees an argument called
 * `reminder` or `topic`. This one reads the arguments each `llm.tool` declares as `z.string()`.
 * It reads logger calls with the same reader (log-guard.ts), over every production file.
 *
 * REVIEWED lists the calls that may stay, with the reason. PENDING_4619 lists the calls #4619
 * fixes, each by what it logs. A new call fails, and so does a listed call that is gone (remove
 * it here, so the lists only shrink).
 */
import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';
import { describe, expect, it } from 'vitest';
import { PENDING_4619 } from './log-tool-args-pending.js';
import { type ToolArgLog, toolArgLogsIn } from './log-tool-arg-shapes.js';

const ROOT = join(__dirname, '..', '..', '..');
const SKIP_DIR = /^(__tests__|__mocks__|node_modules|tests|cli)$/;
const SKIP_FILE = /\.(test|spec)\.ts$|\.d\.ts$/;

/** File -> what each of its calls logs, as written (`${topic}`, `note: briefNote`). */
type Calls = Record<string, string[]>;

/**
 * Reviewed calls: a call whose value is not words a caller said, each with the reason. None yet:
 * a value that looks like a code (a ticker, a language) goes here from #4619, with its reason.
 */
const REVIEWED: Calls = {};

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

/** The lists as one: every call that may still log tool text, per file. */
function listed(lists: Calls[]): Calls {
  const all: Calls = {};
  for (const list of lists) {
    for (const [file, whats] of Object.entries(list)) all[file] = [...(all[file] ?? []), ...whats];
  }
  return all;
}

/** What the ratchet reports: a call no list covers, and a listed call that is no longer there. */
export function unreviewed(found: Record<string, ToolArgLog[]>, allowed: Calls): string[] {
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

/** One tool: its declared arguments, the destructuring its execute takes, and a body. */
const tool = (declared: string, taken: string, body: string): string =>
  `const t = llm.tool({ parameters: z.object({ ${declared} }), execute: async ({ ${taken} }, { ctx }) => { ${body} }, });`;
const TOPIC = 'topic: z.string().describe("what they said")';

describe('log-tool-arg-shapes: which calls carry the text a tool was called with', () => {
  const flags = (source: string): string[] => toolArgLogsIn(source).map((n) => n.what);

  it('flags a string argument in the message, under a key, as a shorthand field or bare', () => {
    expect(flags(tool(TOPIC, 'topic', 'log.info(`Noting: ${topic}`);'))).toEqual(['${topic}']);
    expect(flags(tool(TOPIC, 'topic', "log.info({ topic }, 'noted');"))).toEqual(['topic']);
    expect(
      flags(
        tool('note: z.string().optional()', 'note: briefNote', "log.warn({ n: briefNote }, 'x');")
      )
    ).toEqual(['n: briefNote']);
    expect(flags(tool(TOPIC, 'topic', 'log.debug(topic);'))).toEqual(['topic']);
    expect(
      flags(
        tool(
          `${TOPIC}, reason: z.string().optional()`,
          'topic, reason',
          'log.info(`${topic}${reason ? ` - ${reason}` : ""}`);'
        )
      )
    ).toContain('${topic}');
    expect(flags(tool('tags: z.array(z.string())', 'tags', 'log.info({ tags }, "x");'))).toEqual([
      'tags',
    ]);
  });

  it('does not flag a length, a count, an enum, an id, a name, or what the tool did not take', () => {
    expect(flags(tool(TOPIC, 'topic', "log.info(lengthsOf({ topic }), 'noted');"))).toEqual([]);
    expect(
      flags(tool(TOPIC, 'topic', "log.info({ ...lengthsOf({ topic }), n: 1 }, 'x');"))
    ).toEqual([]);
    expect(flags(tool(TOPIC, 'topic', "log.info({ topicLength: topic.length }, 'x');"))).toEqual(
      []
    );
    expect(
      flags(tool("mood: z.enum(['calm', 'low'])", 'mood', 'log.info(`Mood: ${mood}`);'))
    ).toEqual([]);
    expect(flags(tool('userId: z.string()', 'userId', 'log.info({ userId }, "x");'))).toEqual([]);
    expect(
      flags(tool('callerName: z.string()', 'callerName', 'log.info({ callerName }, "x");'))
    ).toEqual([]);
    expect(flags(tool(TOPIC, 'topic', 'log.info(`Noting: ${other}`);'))).toEqual([]);
    expect(flags('const x = async ({ topic }) => { log.info(topic); };')).toEqual([]); // not a tool
  });
});

describe('tool-argument ratchet (#4618)', () => {
  it('a new call that logs tool text turns it red, and a fixed call must leave the list', () => {
    // plant: a tool that logs its reminder in a message, on no list
    const plant = toolArgLogsIn(
      tool('reminder: z.string()', 'reminder', 'log.info(`Setting reminder: ${reminder}`);')
    );
    expect(unreviewed({ 'src/new/tool.ts': plant }, {})).toEqual(['src/new/tool.ts:1 ${reminder}']);
    // plant: a second call in a file whose first one is listed
    const two = toolArgLogsIn(
      tool(TOPIC, 'topic', "log.info(`a ${topic}`); log.info({ topic }, 'b');")
    );
    expect(unreviewed({ 'src/a.ts': two }, { 'src/a.ts': ['${topic}'] })).toEqual([
      'src/a.ts:1 topic',
    ]);
    // a listed call that was fixed is reported, so the list only shrinks
    expect(unreviewed({}, { 'src/b.ts': ['${query}'] })).toEqual([
      "src/b.ts: '${query}' is gone, remove it",
    ]);
  });

  it('no production log call carries the text a tool was called with unless a list says why', () => {
    const found: Record<string, ToolArgLog[]> = {};
    for (const file of productionFiles(join(ROOT, 'src'))) {
      const logs = toolArgLogsIn(readFileSync(file, 'utf8'));
      if (logs.length) found[relative(ROOT, file)] = logs;
    }
    expect(unreviewed(found, listed([REVIEWED, PENDING_4619]))).toEqual([]);
  });
});
