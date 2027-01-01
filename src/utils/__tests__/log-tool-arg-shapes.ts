/**
 * Which logger calls carry the text a tool was called with: the shapes the tool-argument
 * ratchet (log-tool-args-ratchet.test.ts) fails on. The model fills a tool's string
 * arguments from what the caller said ("remind me to call my aunt about her test
 * results"), so a log call that holds one of them whole, in its message or under any key,
 * carries the caller's words (#4618).
 *
 * It reads each `llm.tool` execute that destructures its arguments
 * (`execute: async ({ topic, reason }, ...) => { ... }`): an argument the tool's `parameters`
 * declare as `z.string()` (or an array of them) and that the execute's logger calls log
 * as `${topic}`, `{ topic }`, `{ note: briefNote }` or bare. `lengthsOf({ topic })`
 * (utils/reply-for-log.ts), `nameShape(aboutPerson)` (utils/privacy/name-shape.ts), `.length`,
 * counts and ids stay allowed. Not read here:
 * - arguments whose names say they hold a name (`name`, `callerName`): the name-key
 *   ratchet's;
 * - an `execute` that takes its arguments whole (`async (params) =>`), and arguments aliased
 *   to another name before a log call (`const t = topic; log.info(t)`).
 */
import {
  CALL,
  closing,
  type Logged,
  logged,
  SHAPE,
} from '../../agents/voice-agent-entry/__tests__/log-guard.js';
import { NOT_WORDS } from './log-text-shapes.js';

export interface ToolArgLog {
  /** 1-based line of the logger call. */
  line: number;
  /** What the call logs, as written: `${topic}`, `note: briefNote`. A stable key. */
  what: string;
}

const EXECUTE = /execute\s*:\s*async\s*\(\s*\{([^}]*)\}/g;
/** An argument that holds a name: the name-key ratchet reads those. */
const NAME_ARG = /^names?$|[a-z]Names?$/;
/**
 * A value that is already a length: `lengthsOf({ topic })` or `nameShape(aboutPerson)`, as a
 * message-less argument or a spread. The whole value must be that one call: in
 * `nameShape(aboutPerson) && aboutPerson` the text still reaches the log, and a call holding
 * another call is read too (fail closed).
 */
const LENGTHS = /^(?:lengthsOf|nameShape)\([^()]*\)$/;

/** The text arguments a destructuring names, as local names: `{ topic, note: briefNote = '' }`. */
function textArguments(list: string, declared: string): string[] {
  const out: string[] = [];
  for (const part of list.split(',')) {
    const [key = '', local = ''] = (part.split('=')[0] ?? '').split(':').map((s) => s.trim());
    const name = local || key;
    if (!key || !name || NAME_ARG.test(key) || NOT_WORDS.test(key)) continue;
    if (
      new RegExp(
        `(?<![\\w$])${key}\\s*:\\s*z\\s*\\.\\s*(?:string|array\\(\\s*z\\s*\\.\\s*string)`
      ).test(declared)
    ) {
      out.push(name);
    }
  }
  return out;
}

/** How a logged value reads in a report: `key: value`, `${value}` when interpolated, else the value. */
function shown(v: Logged): string {
  const value = v.value.trim();
  if (v.kind === 'interpolation') return `\${${value}}`;
  return v.key && v.key !== value ? `${v.key}: ${value}` : value;
}

/** The logger calls in `source` that log the text a tool was called with. */
export function toolArgLogsIn(source: string): ToolArgLog[] {
  const out: ToolArgLog[] = [];
  for (const m of source.matchAll(EXECUTE)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const before = source.slice(Math.max(0, start - 4000), start).replace(/\s+/g, ' ');
    const declared = before.slice(Math.max(0, before.lastIndexOf('parameters')));
    const texts = textArguments(m[1] ?? '', declared);
    if (!texts.length) continue;
    const arrow = /^\s*(?:\)|,[^)]*\))\s*(?::[^={]*)?=>\s*\{/.exec(source.slice(end));
    if (!arrow) continue;
    const open = end + arrow[0].length - 1;
    const body = source.slice(open, closing(source, open) + 1);
    for (const c of body.matchAll(CALL)) {
      const at = (c.index ?? 0) + c[0].length - 1;
      const call = body.slice(at, closing(body, at) + 1);
      for (const v of logged(call)) {
        const value = v.value.trim();
        if (SHAPE.test(value) || LENGTHS.test(value)) continue;
        const hit = texts.find((t) => new RegExp(`(?<![\\w$.])${t}(?![\\w$]|\\s*:)`).test(value));
        if (!hit) continue;
        out.push({
          line: source.slice(0, open + at).split('\n').length,
          what: shown(v).replace(/\s+/g, ' '),
        });
      }
    }
  }
  return out;
}
