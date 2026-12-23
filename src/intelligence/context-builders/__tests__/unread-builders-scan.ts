/**
 * The scanner behind unread-builders-ratchet.test.ts (#4794): which context builders
 * no production file reads. Split out of the test so it stays under the file-size cap;
 * the rules are described in the test's header.
 */
import { readdirSync, readFileSync } from 'fs';
import { dirname, join, relative } from 'path';

const ROOT = join(__dirname, '..', '..', '..', '..');
export const REGISTRY = 'src/intelligence/context-builders/index.ts';
const SKIP_DIR =
  /^(__tests__|__mocks__|node_modules)$|fixtures|heldout|held-out|blind|sealed|corpus/;
const SKIP_FILE = /\.(test|spec)\.ts$|\.d\.ts$/;
const RUNNER = /\b(?:getRegisteredBuilders|getBuildersByCategory|formatContextForPrompt)\(/;
const IDENT = /^[A-Za-z_$][\w$]*/;

/**
 * Inline builds that only return another function's result: that function's
 * readers read the builder. Each is checked against the build body below.
 */
export const DELEGATES: Record<string, string> = {
  'src/intelligence/context-builders/safety/honesty-guardrail.ts#honesty-guardrail':
    'getHonestyInjection',
  'src/intelligence/context-builders/memory-retrieval-builder.ts#memoryRetrievalBuilder':
    'buildMemoryRetrievalContext',
};

export interface Source {
  path: string;
  text: string;
}

interface Builder {
  key: string;
  path: string;
  targets: string[];
  body: string;
}

const isProduction = (path: string): boolean =>
  path.startsWith('src/') &&
  path.endsWith('.ts') &&
  !SKIP_FILE.test(path) &&
  !path.split('/').some((part) => SKIP_DIR.test(part));

export function productionSources(dir = join(ROOT, 'src')): Source[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e): Source[] => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return SKIP_DIR.test(e.name) ? [] : productionSources(full);
    const path = relative(ROOT, full);
    return isProduction(path) ? [{ path, text: readFileSync(full, 'utf8') }] : [];
  });
}

let parsed = 0;

/** Files parsed so far (codeOf runs): the scan's cost, which the ratchet test bounds. */
export const parsedFiles = (): number => parsed;

/** Comments and string contents blanked to spaces, same length; code inside `${}` kept. */
function codeOf(text: string): string {
  parsed++;
  const out = text.split('');
  const holes: number[] = []; // template depth stack: brace depth at each `${`
  let i = 0;
  let quote = '';
  let depth = 0;
  const blank = (from: number, to: number): void => {
    for (let k = from; k < to; k++) if (out[k] !== '\n') out[k] = ' ';
  };
  while (i < text.length) {
    const c = text[i] ?? '';
    const next = text[i + 1] ?? '';
    if (quote) {
      if (c === '\\') {
        blank(i, i + 2);
        i += 2;
      } else if (c === quote) {
        quote = '';
        i++;
      } else if (quote === '`' && c === '$' && next === '{') {
        holes.push(depth);
        quote = '';
        depth++;
        i += 2;
      } else {
        blank(i, i + 1);
        i++;
      }
    } else if (c === '/' && next === '/') {
      const end = text.indexOf('\n', i);
      const stop = end < 0 ? text.length : end;
      blank(i, stop);
      i = stop;
    } else if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end < 0 ? text.length : end + 2;
      blank(i, stop);
      i = stop;
    } else if (c === "'" || c === '"' || c === '`') {
      quote = c;
      i++;
    } else if (
      c === '/' &&
      /(?:^|[(,=:[!&|?{};]|\breturn)\s*$/.test(text.slice(Math.max(0, i - 12), i))
    ) {
      // A regex literal: blank it so its quotes and slashes don't read as code
      let k = i + 1;
      let inClass = false;
      while (k < text.length && text[k] !== '\n') {
        if (text[k] === '\\') k++;
        else if (text[k] === '[') inClass = true;
        else if (text[k] === ']') inClass = false;
        else if (text[k] === '/' && !inClass) break;
        k++;
      }
      blank(i + 1, k);
      i = k + 1;
    } else {
      if (c === '{') depth++;
      if (c === '}') {
        depth--;
        if (holes.length && holes[holes.length - 1] === depth) {
          holes.pop();
          quote = '`';
        }
      }
      i++;
    }
  }
  return out.join('');
}

/** Index just past the bracket that closes the one at `open`, in blanked code. */
function closing(code: string, open: number): number {
  const pairs: Record<string, string> = { '{': '}', '(': ')' };
  const want = pairs[code[open] ?? ''];
  let depth = 0;
  for (let k = open; k < code.length; k++) {
    if (code[k] === code[open]) depth++;
    else if (code[k] === want && --depth === 0) return k + 1;
  }
  return code.length;
}

/** What `build` names in an object literal, or its inline body. */
function buildOf(
  code: string,
  from: number,
  to: number
): { target: string | undefined; body: string } {
  const obj = code.slice(from, to);
  const named = /\bbuild\s*:\s*([A-Za-z_$][\w$]*)\s*[,}\n]/.exec(obj);
  if (named?.[1]) return { target: named[1], body: '' };
  const at = /\bbuild\b\s*[:(]/.exec(obj);
  if (!at) return { target: undefined, body: '' };
  const open = code.indexOf('{', from + at.index);
  return { target: undefined, body: code.slice(open, closing(code, open)) };
}

/** One registration's name, the functions that read it, and an inline build's body. */
function registration(
  raw: string,
  code: string,
  at: number
): { label: string; targets: string[]; body: string } {
  const ch = code[at];
  if (ch === '{') {
    const end = closing(code, at);
    const { target, body } = buildOf(code, at, end);
    const label = /\bname\s*:\s*['"`]([^'"`]+)['"`]/.exec(raw.slice(at, end))?.[1] ?? `@${at}`;
    return { label, targets: target ? [target] : [], body };
  }
  if (ch === "'" || ch === '"') {
    const end = code.indexOf(ch, at + 1);
    const fn = /^\s*,\s*([A-Za-z_$][\w$]*)/.exec(code.slice(end + 1))?.[1];
    return { label: raw.slice(at + 1, end), targets: fn ? [fn] : [], body: '' };
  }
  const label = IDENT.exec(code.slice(at))?.[0] ?? `@${at}`;
  const decl = new RegExp(`\\b(?:const|let|var)\\s+${label}\\b[^=]*=\\s*\\{`).exec(code);
  if (!decl) return { label, targets: [label], body: '' };
  const open = decl.index + decl[0].length - 1;
  const { target, body } = buildOf(code, open, closing(code, open));
  return { label, targets: target ? [label, target] : [label], body };
}

/** Every builder a file registers, named and with the functions that read it. */
export function buildersIn(source: Source): Builder[] {
  const raw = source.text;
  // A registration is a call by name, so a file without the name registers nothing (no parse).
  if (!raw.includes('registerContextBuilder(')) return [];
  const code = codeOf(raw);
  return [...code.matchAll(/\bregisterContextBuilder\(\s*/g)].map((m) => {
    const { label, targets, body } = registration(raw, code, (m.index ?? 0) + m[0].length);
    const key = `${source.path}#${label}`;
    const delegate = DELEGATES[key];
    return { key, path: source.path, targets: delegate ? [...targets, delegate] : targets, body };
  });
}

/** A name a file reaches a module's export by: `local` for `imported`, or `local.<name>` for '*'. */
interface Binding {
  module: string;
  imported: string;
  local: string;
}

/** A file's bindings to relative modules: named (aliased), namespace, and import() forms. */
function bindingsOf(path: string, raw: string, code: string): Binding[] {
  const mod = (spec = ''): string => join(dirname(path), spec).replace(/\.(js|ts)$/, '');
  const live = (at = 0): boolean => code.startsWith('import', at); // not inside a comment or a string
  const named = (module: string, list = '', sep: RegExp): Binding[] =>
    list.split(',').flatMap((part): Binding[] => {
      const [imported, local = imported] = part.trim().split(sep);
      return imported && !/^type\s/.test(part.trim()) ? [{ module, imported, local }] : [];
    });
  const out: Binding[] = [];
  for (const m of raw.matchAll(/\bimport\s+(?!type\b)([^;'"]*?)\s*from\s*['"](\.[^'"]+)['"]/g)) {
    if (!live(m.index)) continue;
    const module = mod(m[2]);
    const ns = /\*\s*as\s+([\w$]+)/.exec(m[1] ?? '')?.[1];
    if (ns) out.push({ module, imported: '*', local: ns });
    out.push(...named(module, /\{([^}]*)\}/.exec(m[1] ?? '')?.[1], /\s+as\s+/));
  }
  for (const m of raw.matchAll(/\bimport\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
    if (!live(m.index)) continue;
    const module = mod(m[1]);
    const before = raw.slice(Math.max(0, (m.index ?? 0) - 300), m.index);
    const after = raw.slice((m.index ?? 0) + m[0].length);
    const decl = /(?:const|let|var)\s+(?:([\w$]+)|\{([^}]*)\})\s*=\s*(?:await\s*)?$/.exec(before);
    const then = /^\s*\.then\(\s*(?:async\s*)?\(?\s*([\w$]+)/.exec(after)?.[1];
    const member = /\(\s*await\s*$/.test(before) ? /^\s*\)\s*\.\s*([\w$]+)/.exec(after)?.[1] : '';
    if (decl?.[1]) out.push({ module, imported: '*', local: decl[1] });
    out.push(...named(module, decl?.[2], /\s*:\s*/));
    if (then) out.push({ module, imported: '*', local: then });
    if (member) out.push({ module, imported: member, local: member });
  }
  return out;
}

const esc = (name: string): string => name.replace(/\$/g, '\\$');

/** Whether `uses` reaches `target` through one of these bindings. */
const reaches = (bindings: Binding[], uses: string, target: string): boolean =>
  bindings.some((b) =>
    b.imported === '*'
      ? new RegExp(`\\b${esc(b.local)}\\s*\\??\\.\\s*${esc(target)}\\b`).test(uses)
      : b.imported === target && new RegExp(`\\b${esc(b.local)}\\b`).test(uses)
  );

/** What one file imports, and its code outside import statements. */
interface Scan {
  bindings: Binding[];
  uses: string;
  runsRegistry: boolean;
}

const scans = new WeakMap<Source, Scan>();
const registered = new WeakMap<Source, Builder[]>();

/** One pass per file, kept for the rows that reuse the tree. */
function scan(source: Source): Scan {
  const hit = scans.get(source);
  if (hit) return hit;
  const code = codeOf(source.text);
  const result: Scan = {
    bindings: bindingsOf(source.path, source.text, code),
    // Import and export-from statements, and an import() destructure, name a function without using it
    uses: code
      .replace(/^\s*(?:import|export)\b[^;]*?\bfrom\s*['"][^'"]*['"]\s*;?/gm, (st) =>
        st.replace(/[^\n]/g, ' ')
      )
      .replace(/\b(?:const|let|var)\s*\{[^}]*\}\s*=\s*(?:await\s*)?import\s*\(/g, (st) =>
        st.replace(/[^\n]/g, ' ')
      ),
    runsRegistry: RUNNER.test(code),
  };
  scans.set(source, result);
  return result;
}

function buildersOf(source: Source): Builder[] {
  const hit = registered.get(source) ?? (source.path === REGISTRY ? [] : buildersIn(source));
  registered.set(source, hit);
  return hit;
}

/** A file's raw-text facts, one regex pass each, read before any parse. */
interface Glance {
  /**
   * Every relative literal, resolved as bindingsOf resolves specifiers: a superset of the
   * modules its imports name. The closing quote isn't consumed, so it can open the next one.
   */
  modules: Set<string>;
  /** The registry runner's name appears (comments and strings included). */
  runner: boolean;
}

const glances = new WeakMap<Source, Glance>();

function glance(source: Source): Glance {
  const hit = glances.get(source);
  if (hit) return hit;
  const dir = dirname(source.path);
  const result: Glance = {
    modules: new Set(
      [...source.text.matchAll(/['"](\.[^'"]+)(?=['"])/g)].map((m) =>
        join(dir, m[1] ?? '').replace(/\.(js|ts)$/, '')
      )
    ),
    runner: RUNNER.test(source.text),
  };
  glances.set(source, result);
  return result;
}

/** The module a builder file is imported as: its path without .ts, or its folder for index.ts. */
const modulesOf = (path: string): string[] => {
  const module = path.replace(/\.ts$/, '');
  return [module, module.replace(/\/index$/, '')];
};

/** Keys of builders nothing in production reads. */
export function unreadBuilders(all: Source[]): string[] {
  const others = all.filter((s) => isProduction(s.path) && s.path !== REGISTRY);
  // Only a file the glance can't rule out is parsed.
  if (others.some((s) => glance(s).runner && scan(s).runsRegistry)) return [];
  const isRead = (b: Builder): boolean => {
    const modules = modulesOf(b.path);
    return others.some((o) => {
      if (o.path === b.path || !modules.some((m) => glance(o).modules.has(m))) return false;
      const { bindings, uses } = scan(o);
      const own = bindings.filter((x) => modules.includes(x.module));
      return b.targets.some((t) => reaches(own, uses, t));
    });
  };
  return others
    .flatMap(buildersOf)
    .filter((b) => !isRead(b))
    .map((b) => b.key)
    .sort();
}
