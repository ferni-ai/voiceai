/**
 * Exports a change leaves unused, named before the push instead of after a full CI run of the
 * knip ratchet (Quality Gates, apps/cli/src/commands/quality/knip-ratchet.ts). It never runs knip
 * and never reads the whole tree: only the changed src/ files, and the files a `git grep` shows
 * naming a module it checks. It checks names a change newly exports, and names a change stops
 * importing. It follows knip.json and production mode: entries marked `!` and ignoreIssues are
 * skipped, a value used only by tests or tooling is reported, a type only when wholly unused.
 * An approximation (regex-read imports, importer reachability unchecked): Quality Gates decides.
 * Exit 0: none found. 1: one line per unused export, then the count line. 2: could not run.
 */
import { spawnSync } from 'child_process';
import { readFileSync } from 'fs';
import { join, posix } from 'path';
import { pathToFileURL } from 'url';

import type * as MergeBaseModule from '../../apps/cli/src/commands/quality/merge-base.js';

export interface Exported {
  name: string;
  type: boolean;
}

/** One `import … from`, `export … from` or `import()` in a file. `*` imports a whole module. */
interface Edge {
  spec: string;
  names: Array<{ imported: string; local: string }>;
  reexport: boolean;
}

const ID = '[A-Za-z_$][\\w$]*';
const DECL = new RegExp(
  `^export\\s+(?:declare\\s+)?(?:async\\s+)?(?:abstract\\s+)?(function\\*?|class|const|let|var|interface|type|enum|namespace)\\s+(${ID})`,
  'gm'
);
const LIST = /^export\s+(type\s+)?\{([^}]*)\}(?:\s*from\s*['"]([^'"]+)['"])?/gm;
const STAR = /^export\s+\*\s+(?:as\s+([A-Za-z_$][\w$]*)\s+)?from\s*['"]([^'"]+)['"]/gm;
const IMPORT = /^import\s+(?:type\s+)?([^'";]*?)\s+from\s*['"]([^'"]+)['"]/gm;
const DYNAMIC = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;
/** `const { a, b: c } = await import('x')` and `(await import('x')).a` take only those names. */
const DYNAMIC_NAMED =
  /\{([^{}]*)\}\s*=\s*await\s+import\(\s*['"]([^'"]+)['"]\s*\)|\(\s*await\s+import\(\s*['"]([^'"]+)['"]\s*\)\s*\)\s*\.\s*([A-Za-z_$][\w$]*)/g;

/** Source without comments, so a commented-out export or import is not read. */
export const stripComments = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');

/** Source without comments or string literals, for looking up identifiers. */
const codeOnly = (text: string): string =>
  stripComments(text).replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g, "''");

/** `a`, `type b`, `c as d` → (name in the module, name here, type-only). */
function specifiers(list: string): Array<{ imported: string; local: string; type: boolean }> {
  return list
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [imported = '', local] = s.replace(/^type\s+/, '').split(/\s+as\s+/);
      return {
        imported: imported.trim(),
        local: (local ?? imported).trim(),
        type: /^type\s/.test(s),
      };
    });
}

/** The names a module exports, its own and those re-exported by name or as a namespace. */
export function exportsOf(text: string): Exported[] {
  const src = stripComments(text);
  const out: Exported[] = [];
  for (const m of src.matchAll(DECL))
    out.push({ name: m[2]!, type: m[1] === 'interface' || m[1] === 'type' });
  for (const m of src.matchAll(LIST)) {
    for (const s of specifiers(m[2]!))
      if (s.local !== 'default') out.push({ name: s.local, type: Boolean(m[1]) || s.type });
  }
  for (const m of src.matchAll(STAR)) if (m[1]) out.push({ name: m[1], type: false });
  return out;
}

/** Every import and re-export in a file, with the names it takes. */
export function edgesOf(text: string): Edge[] {
  const src = stripComments(text);
  const edges: Edge[] = [];
  for (const m of src.matchAll(IMPORT)) {
    const clause = m[1]!.trim();
    const names: Edge['names'] = [];
    const ns = /\*\s+as\s+([A-Za-z_$][\w$]*)/.exec(clause);
    if (ns) names.push({ imported: '*', local: ns[1]! });
    const braces = /\{([^}]*)\}/.exec(clause);
    if (braces)
      for (const s of specifiers(braces[1]!)) names.push({ imported: s.imported, local: s.local });
    const def = /^([A-Za-z_$][\w$]*)\s*(?:,|$)/.exec(clause);
    if (def) names.push({ imported: 'default', local: def[1]! });
    edges.push({ spec: m[2]!, names, reexport: false });
  }
  for (const m of src.matchAll(LIST)) {
    if (m[3]) edges.push({ spec: m[3], names: specifiers(m[2]!), reexport: true });
  }
  for (const m of src.matchAll(STAR))
    edges.push({ spec: m[2]!, names: [{ imported: '*', local: m[1] ?? '*' }], reexport: true });
  for (const m of src.matchAll(DYNAMIC_NAMED)) {
    const taken = m[1]?.split(',').map((p) => p.split(/[:=]/)[0]!.trim()) ?? [m[4]!];
    const names = taken.filter(Boolean).map((n) => ({ imported: n, local: n }));
    edges.push({ spec: (m[2] ?? m[3])!, names, reexport: false });
  }
  // Any other dynamic import may use the whole module.
  for (const m of src.replace(DYNAMIC_NAMED, '').matchAll(DYNAMIC)) {
    edges.push({ spec: m[1]!, names: [{ imported: '*', local: '' }], reexport: false });
  }
  return edges;
}

/** Where a relative specifier lands among `files`, or null (a package, or not in the tree). */
export function resolve(importer: string, spec: string, files: ReadonlySet<string>): string | null {
  if (!spec.startsWith('.')) return null;
  const p = posix.normalize(posix.join(posix.dirname(importer), spec));
  const stem = p.replace(/\.(m?js|jsx)$/, '');
  for (const c of [p, `${stem}.ts`, `${stem}.tsx`, `${stem}.mts`, `${p}.ts`, `${p}/index.ts`])
    if (files.has(c)) return c;
  return null;
}

const TEST = /(^|\/)__tests__\/|\.test\.[cm]?[jt]sx?$|^src\/(tests|e2e)\/|^(tests|e2e)\//;
const TOOLING = /^src\/(cli|scripts)\/|^scripts\//;
/** A file in knip's production project: src/, not a test, not tooling. */
export const isProduction = (f: string): boolean =>
  f.startsWith('src/') && !TEST.test(f) && !TOOLING.test(f);

const GLOB: Record<string, string> = {
  '**/': '(?:.*/)?',
  '**': '.*',
  '*': '[^/]*',
  '?': '[^/]',
  '{': '(?:',
  '}': ')',
  ',': '|',
};
/** knip glob → RegExp, for the `**`, `*`, `?` and `{a,b}` that knip.json uses. */
export const globToRegExp = (glob: string): RegExp =>
  new RegExp(
    `^${glob.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*\*\/?|[*?{},]/g, (t) => GLOB[t]!)}$`
  );

export interface KnipRules {
  entries: RegExp[]; // production entry files: knip never reports their exports
  ignore: Map<string, Set<string>>;
}

/** What the ratchet's verdict takes from knip.json (JSON with comments). */
export function knipRules(jsonc: string): KnipRules {
  const json = jsonc
    .split('\n')
    .filter((l) => !l.trim().startsWith('//'))
    .join('\n')
    .replace(/,(\s*[}\]])/g, '$1');
  const cfg = JSON.parse(json) as {
    workspaces?: Record<string, { entry?: string[] }>;
    ignoreIssues?: Record<string, string[]>;
  };
  const entries = (cfg.workspaces?.['.']?.entry ?? [])
    .filter((e) => e.endsWith('!'))
    .map((e) => globToRegExp(e.slice(0, -1)));
  const ignore = Object.entries(cfg.ignoreIssues ?? {}).map(([f, k]) => [f, new Set(k)] as const);
  return { entries, ignore: new Map(ignore) };
}

/** A changed file: its text now ('' when deleted) and at the base (null when new). */
export interface Change {
  path: string;
  head: string;
  base: string | null;
  basePath?: string; // its path at the base, when moved
}

export interface Tree {
  /** every file an import can come from or land on: src/, scripts/, tests/, e2e/ */
  files: ReadonlySet<string>;
  read: (path: string) => string;
  /** Files containing one of these words: a superset of a module's importers. Absent: all. */
  mention?: (words: string[]) => ReadonlySet<string>;
}

type Use = 'production' | 'other' | null;
const esc = (name: string): string => name.replace(/\$/g, '\\$');

/** The unused-export lines for a change (see the module comment). */
export function unusedExports(changes: Change[], tree: Tree, rules: KnipRules): string[] {
  // Importers are found on demand, parsing only files that mention the module's name.
  const edgesIn = new Map<string, Edge[]>();
  const edgesOfFile = (f: string): Edge[] =>
    edgesIn.get(f) ?? edgesIn.set(f, edgesOf(tree.read(f))).get(f)!;
  const candidates = (target: string): Iterable<string> => {
    if (!tree.mention) return tree.files;
    const stem = posix.basename(target).replace(/\.[cm]?[jt]sx?$/, '');
    if (stem !== 'index') return tree.mention([stem]);
    // A folder's index is imported by the folder's name, or as '.' / '..' from inside it.
    const dir = posix.dirname(target);
    const out = new Set(tree.mention([posix.basename(dir)]));
    for (const f of tree.files) if (f.startsWith(`${dir}/`)) out.add(f);
    return out;
  };
  const importers = new Map<string, Array<[string, Edge]>>();
  const importersOf = (target: string): Array<[string, Edge]> => {
    const known = importers.get(target);
    if (known) return known;
    const found: Array<[string, Edge]> = [];
    for (const f of candidates(target)) {
      if (f === target || !tree.files.has(f)) continue;
      for (const e of edgesOfFile(f))
        if (resolve(f, e.spec, tree.files) === target) found.push([f, e]);
    }
    importers.set(target, found);
    return found;
  };
  const isEntry = (f: string): boolean => rules.entries.some((r) => r.test(f));
  const code = new Map<string, string>();
  const codeOf = (f: string): string =>
    code.get(f) ?? code.set(f, codeOnly(tree.read(f)).replace(/^import[^;]*;/gm, '')).get(f)!;

  const useOf = (file: string, name: string, seen: Set<string>): Use => {
    if (seen.has(`${file}#${name}`)) return null;
    seen.add(`${file}#${name}`);
    let best: Use = null;
    const note = (use: Use): void => {
      if (use === 'production' || best === null) best = use;
    };
    for (const [g, e] of importersOf(file)) {
      const by: Use = isProduction(g) ? 'production' : 'other';
      for (const n of e.names) {
        // A named re-export is a use; the barrel's own export is checked on its own.
        if (n.imported === name || (n.imported === '*' && n.local === '')) note(by);
        else if (e.reexport && n.imported === '*' && n.local === '*')
          note(isEntry(g) ? by : useOf(g, name, seen));
        else if (e.reexport && n.imported === '*') note(useOf(g, n.local, seen));
        else if (n.imported === '*') {
          const [ns, text] = [esc(n.local), codeOf(g)];
          const member = new RegExp(`\\b${ns}\\??\\.${esc(name)}\\b`).test(text);
          const whole = new RegExp(`(?<![\\w$.])${ns}\\b(?!\\s*\\??\\.)`).test(text); // not `x.ns`
          if (member || whole) note(by);
        }
        if (best === 'production') return best;
      }
    }
    return best;
  };

  const report = new Map<string, string>(); // file#name → line
  const check = (file: string, e: Exported): void => {
    if (!isProduction(file) || isEntry(file) || !tree.files.has(file)) return;
    if (rules.ignore.get(file)?.has(e.type ? 'types' : 'exports')) return;
    // A type its own file uses (in an exported signature, say) is not reported; a value is.
    const own = codeOf(file).match(new RegExp(`\\b${esc(e.name)}\\b`, 'g'))?.length ?? 0;
    if (e.type && own > 1) return;
    const use = useOf(file, e.name, new Set());
    const label = e.type ? `type:${e.name}` : e.name;
    if (use === null) report.set(`${file}#${e.name}`, `${file}: unused export ${label}`);
    else if (use === 'other' && !e.type)
      report.set(`${file}#${e.name}`, `${file}: export ${label} is used only by tests or tooling`);
  };

  // A name that leaves one changed file's exports and appears in another's moved; it is not new.
  const headExports = new Map(changes.map((c) => [c.path, exportsOf(c.head)]));
  const gone = new Set<string>();
  for (const c of changes) {
    const now = new Set(headExports.get(c.path)!.map((e) => e.name));
    for (const e of c.base === null ? [] : exportsOf(c.base))
      if (!now.has(e.name)) gone.add(e.name);
  }
  for (const c of changes) {
    const before = new Set(c.base === null ? [] : exportsOf(c.base).map((e) => e.name));
    for (const e of headExports.get(c.path)!)
      if (!before.has(e.name) && !gone.has(e.name)) check(c.path, e);
  }

  // Imports a changed file dropped: the export it took may have lost its last user.
  for (const c of changes) {
    if (c.base === null) continue;
    const from = c.basePath ?? c.path;
    const taken = (text: string, at: string): Set<string> => {
      const out = new Set<string>();
      for (const e of edgesOf(text)) {
        const target = resolve(at, e.spec, tree.files);
        if (target)
          for (const n of e.names)
            if (n.imported !== '*' && n.imported !== 'default') out.add(`${target}#${n.imported}`);
      }
      return out;
    };
    const now = taken(c.head, c.path);
    for (const key of taken(c.base, from)) {
      if (now.has(key)) continue;
      const [file, name] = key.split('#') as [string, string];
      const exported = exportsOf(tree.read(file)).find((e) => e.name === name);
      if (exported) check(file, exported);
    }
  }
  return [...report.values()].sort();
}

const WORDS = 'fixtures heldout held-out blind sealed corpus crisis-eval voice-eval'.split(' ');
const SEALED = new RegExp(WORDS.join('|'));
// Roots, with git pathspecs that keep sealed evaluation data out of every search.
const SCOPE = ['--', 'src', 'scripts', 'tests', 'e2e', ...WORDS.map((w) => `:(exclude)*${w}*`)];
const CODE = /\.[cm]?[jt]sx?$/;

const checkable = (p: string): boolean =>
  CODE.test(p) && !p.endsWith('.d.ts') && !SEALED.test(p) && isProduction(p);

function main(root: string, mb: typeof MergeBaseModule): string[] {
  const base = mb.resolveBase(root);
  const diff = mb.diffAgainstBase(base, ['src'], root);
  // Sealed evaluation data is never read: not a changed file, its old path, or a deleted file.
  const baseOf = new Map(diff.changed.filter(checkable).map((p) => [p, mb.basePathOf(diff, p)]));
  for (const [p, b] of baseOf) if (b !== null && SEALED.test(b)) baseOf.delete(p);
  const deleted = diff.deleted.filter(checkable);
  const old = [...baseOf.values(), ...deleted].filter((p): p is string => p !== null);
  const atBase = mb.readAtBase(base, old, root);
  const changes: Change[] = [...baseOf].map(([p, b]) => ({
    path: p,
    head: readFileSync(join(root, p), 'utf8'),
    base: b === null ? null : (atBase.get(b) ?? null),
    basePath: b ?? undefined,
  }));
  for (const d of deleted)
    if (atBase.has(d)) changes.push({ path: d, head: '', base: atBase.get(d)! });

  const git = (args: string[]): { status: number | null; out: string[] } => {
    const r = spawnSync('git', args, { cwd: root, maxBuffer: 256 * 1024 * 1024 });
    if (r.error) throw r.error;
    return { status: r.status, out: r.stdout.toString('utf8').split('\n').filter(Boolean) };
  };
  // File names only; contents are read for the changed files and the files a search names.
  const listed = git(['ls-files', '--cached', '--others', '--exclude-standard', ...SCOPE]);
  if (listed.status !== 0) throw new Error('git ls-files failed');
  const files = new Set(listed.out.filter((f) => CODE.test(f) && !SEALED.test(f)));
  for (const d of diff.deleted) files.delete(d);
  const mention = (words: string[]): ReadonlySet<string> => {
    const r = git(['grep', '-lF', '--untracked', ...words.flatMap((w) => ['-e', w]), ...SCOPE]);
    if (r.status === 1) return new Set(); // no match
    if (r.status !== 0) throw new Error('git grep failed');
    return new Set(r.out.filter((f) => files.has(f)));
  };
  const tree: Tree = {
    files,
    read: (f) => (files.has(f) ? readFileSync(join(root, f), 'utf8') : ''),
    mention,
  };
  const rules = knipRules(readFileSync(join(root, 'knip.json'), 'utf8'));
  return unusedExports(changes, tree, rules);
}

/** Exit code; merge-base.js loads inside the try. The hook needs the count line for a 1. */
export async function run(
  root = process.cwd(),
  load: () => Promise<typeof MergeBaseModule> = () =>
    import('../../apps/cli/src/commands/quality/merge-base.js')
): Promise<number> {
  try {
    const found = main(root, await load());
    for (const line of found) console.log(line);
    console.log(`new-exports-check: ${found.length} unused exports`);
    return found.length > 0 ? 1 : 0;
  } catch (err) {
    console.error(`new-exports-check: ${(err as Error).message}`);
    return 2;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  void run().then((code) => process.exit(code));
