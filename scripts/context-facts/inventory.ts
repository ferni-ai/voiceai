#!/usr/bin/env node
/**
 * Which builders write a computed fact into the model's context (#4648).
 *
 * A fact the model is told (the caller's time of day, a day count, the season) is invisible
 * when it is wrong: the caller never sees it, and a row that only checks the line is present
 * stays green. On 2026-12-03 the seasonal context said "107 days remaining" in a season with
 * 88 left (#4644). This script lists every builder the prompt roots below call, and for each
 * one the kinds of fact it renders and where its values come from, so each fact can be held
 * to an oracle test computed without the builder's own code.
 *
 *   node --experimental-strip-types scripts/context-facts/inventory.ts --write
 *
 * A builder is a function a root imports by name (barrels and `export … from` resolve to the
 * defining file). Its facts and sources are read from its own body plus the same-file
 * functions it calls. Builders under a crisis path, or named by a crisis symbol, are left out:
 * they are checked in their own lane. scripts/context-facts/__tests__/inventory.test.ts fails
 * when the checked-in list differs from this script's output, and when a builder of a kind in
 * ORACLE_KINDS has no oracle rows.
 */
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { dirname, join, posix, relative } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import ts from 'typescript';
import { inPaths, loadPolicy } from '../ci/autonomy-lanes.ts';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const INVENTORY_PATH = 'scripts/context-facts/inventory.json';

/** The modules that assemble the system prompt and each turn's context. */
export const ROOTS = [
  'src/agents/multi-agent/agent-setup.ts',
  'src/agents/voice-agent-entry/persona-builder.ts',
  'src/agents/personas/turn-notes-guarded.ts',
  'src/agents/personas/turn-request.ts',
  'src/agents/multi-agent/turn-intelligence.ts',
  'src/agents/processors/turn-processor/context-injections.ts',
  'src/agents/processors/live-superhuman-injections.ts',
  'src/agents/processors/injection-builders/index.ts',
];

/** Kinds of computed fact, read from the builder's code. */
const KINDS: Record<string, RegExp> = {
  'time-of-day': /partOfDay|timeOfDay|TimeOfDay|getHours\(|hour12|hourCycle/,
  date: /toLocaleDateString|weekday:|month: '(long|short|numeric)'|holidayOn/,
  'day-count':
    /daysUntil|daysSince|daysAgo|daysRemaining|days remaining|MS_PER_DAY|DAY_MS|86_?400_?000/,
  season: /[Ss]eason/,
  'upcoming-dates': /[Uu]pcoming/,
  'call-history': /callCount|lastCall|previousCall|priorCall|callHistory|sessionCount/,
  'world-facts': /worldFact|[Ww]eather|[Nn]ews/,
  memory: /[Mm]emor(y|ies)|[Rr]ecall/,
  relationship: /[Rr]elationship|[Tt]rust[A-Z]/,
};

/** Kinds that must have oracle rows (#4648 group 1: the time-based facts). */
export const ORACLE_KINDS = ['time-of-day', 'date', 'day-count', 'season', 'upcoming-dates'];

/** Where a builder's values come from. */
const SOURCES: Record<string, RegExp> = {
  clock: /new Date\(|Date\.now\(|\bnow\b/,
  'caller zone': /callerTime[Zz]one|callerZone|timeZone/,
  session: /session|userData/,
  store: /await |firestore|Firestore|\.get\(\)|load[A-Z]\w*\(/,
  flag: /process\.env|Enabled\(/,
};

export interface Builder {
  name: string;
  file: string;
  kinds: string[];
  sources: string[];
}

const parse = (file: string): ts.SourceFile =>
  ts.createSourceFile(file, readFileSync(join(REPO, file), 'utf8'), ts.ScriptTarget.Latest, true);

function resolve(from: string, specifier: string): string | undefined {
  if (!specifier.startsWith('.')) return undefined;
  const path = posix.normalize(posix.join(posix.dirname(from), specifier)).replace(/\.js$/, '');
  return [`${path}.ts`, `${path}/index.ts`].find((p) => existsSync(join(REPO, p)));
}

/** The functions a module defines at top level, by name. */
function functionsOf(source: ts.SourceFile): Map<string, ts.Node> {
  const fns = new Map<string, ts.Node>();
  for (const s of source.statements) {
    if (ts.isFunctionDeclaration(s) && s.name) fns.set(s.name.text, s);
    if (ts.isVariableStatement(s)) {
      for (const d of s.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.initializer) fns.set(d.name.text, d.initializer);
      }
    }
  }
  return fns;
}

/** Where `name`, as exported by `file`, is defined: follows `export { a as b } from` and `export *`. */
function definition(
  file: string,
  name: string,
  seen = new Set<string>()
): { file: string; name: string } | undefined {
  if (seen.has(file)) return undefined;
  seen.add(file);
  const source = parse(file);
  if (functionsOf(source).has(name)) return { file, name };
  for (const s of source.statements) {
    if (!ts.isExportDeclaration(s) || !s.moduleSpecifier || !ts.isStringLiteral(s.moduleSpecifier))
      continue;
    const target = resolve(file, s.moduleSpecifier.text);
    if (!target) continue;
    if (!s.exportClause) {
      const hit = definition(target, name, seen);
      if (hit) return hit;
    } else if (ts.isNamedExports(s.exportClause)) {
      const el = s.exportClause.elements.find((e) => e.name.text === name);
      if (el) return definition(target, el.propertyName?.text ?? name, seen);
    }
  }
  return undefined;
}

/** Code only: a comment ("their personal season") renders nothing. */
const withoutComments = (code: string): string =>
  code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\s\/\/ .*$/gm, '');

/** The builder's text plus that of the same-file functions it calls, to a fixpoint. */
function bodyText(source: ts.SourceFile, name: string): string {
  const fns = functionsOf(source);
  const done = new Set<string>();
  const todo = [name];
  let text = '';
  while (todo.length) {
    const n = todo.pop() as string;
    const node = fns.get(n);
    if (!node || done.has(n)) continue;
    done.add(n);
    const t = withoutComments(node.getText(source));
    text += `\n${t}`;
    for (const other of fns.keys())
      if (!done.has(other) && new RegExp(`\\b${other}\\b`).test(t)) todo.push(other);
  }
  return text;
}

/** Under a crisis path, a crisis symbol, or named for crisis: checked in the crisis lane, not here. */
const isCrisis = (
  def: { file: string; name: string },
  paths: string[],
  names: Set<string>
): boolean =>
  inPaths(def.file, paths) || names.has(def.name) || /crisis/i.test(`${def.file} ${def.name}`);

/** The defining file and name of each value a root imports by name (type imports skipped). */
function importedDefinitions(root: string): Array<{ file: string; name: string }> {
  const defs: Array<{ file: string; name: string }> = [];
  for (const s of parse(root).statements) {
    if (!ts.isImportDeclaration(s) || s.importClause?.isTypeOnly) continue;
    const bindings = s.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings) || !ts.isStringLiteral(s.moduleSpecifier))
      continue;
    const target = resolve(root, s.moduleSpecifier.text);
    if (!target) continue;
    for (const el of bindings.elements) {
      const def = el.isTypeOnly
        ? undefined
        : definition(target, el.propertyName?.text ?? el.name.text);
      if (def) defs.push(def);
    }
  }
  return defs;
}

/** The builders the roots import by name: value imports only, deduplicated by definition. */
export function inventory(): Builder[] {
  const policy = loadPolicy();
  const crisisNames = new Set(policy.lanes.crisis.symbols);
  const builders = new Map<string, Builder>();
  for (const def of ROOTS.flatMap(importedDefinitions)) {
    const key = `${def.file}#${def.name}`;
    if (builders.has(key) || isCrisis(def, policy.lanes.crisis.paths, crisisNames)) continue;
    const text = bodyText(parse(def.file), def.name);
    const kinds = Object.keys(KINDS).filter((k) => KINDS[k].test(text));
    const sources = Object.keys(SOURCES).filter((k) => SOURCES[k].test(text));
    if (kinds.length > 0) builders.set(key, { name: def.name, file: def.file, kinds, sources });
  }
  return [...builders.values()].sort(
    (a, b) => a.file.localeCompare(b.file) || a.name.localeCompare(b.name)
  );
}

/** A list field on one line when it fits in 100 columns, else one item per line. */
function field(key: string, items: string[], last: boolean): string {
  const end = last ? '' : ',';
  const flat = `    "${key}": [${items.map((i) => JSON.stringify(i)).join(', ')}]${end}`;
  if (flat.length <= 100) return flat;
  const rows = items.map((i, n) => `      ${JSON.stringify(i)}${n < items.length - 1 ? ',' : ''}`);
  return [`    "${key}": [`, ...rows, `    ]${end}`].join('\n');
}

/** The checked-in JSON, laid out the way the repo's prettier writes it (so --check passes). */
export const render = (list: Builder[]): string => {
  const items = list.map((b) =>
    [
      '  {',
      `    "name": ${JSON.stringify(b.name)},`,
      `    "file": ${JSON.stringify(b.file)},`,
      field('kinds', b.kinds, false),
      field('sources', b.sources, true),
      '  }',
    ].join('\n')
  );
  return `[\n${items.join(',\n')}\n]\n`;
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const out = render(inventory());
  if (process.argv.includes('--write')) {
    writeFileSync(join(REPO, INVENTORY_PATH), out);
    console.log(`wrote ${relative(process.cwd(), join(REPO, INVENTORY_PATH))}`);
  } else process.stdout.write(out);
}
