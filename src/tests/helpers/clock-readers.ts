/**
 * Finds the production functions that answer from the clock in calendar terms, by reading the
 * source, not by a hand-kept list: every exported function in src/ (outside tests) whose own body
 * or default parameters read the clock (`new Date()` with no argument, or `Date.now()`) and that
 * also reads calendar parts (getHours, getDay, getDate, getMonth, getFullYear and their UTC forms,
 * toLocale*String, Intl.DateTimeFormat, setHours) or counts days (a day in milliseconds, or an
 * ISO string cut to its date, or a calendar-day helper from utils/calendar-days).
 *
 * Limits: it reads each function's own text, so a function that only calls another clock reader
 * is not listed (the one it calls is). Methods of classes and objects are not listed. The sealed
 * eval folders are not read.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';

import ts from 'typescript';

export interface ClockReader {
  /** 'src/dir/file.ts#name' */
  key: string;
  file: string;
  name: string;
  async: boolean;
  /** Parameters without a default or '?'. */
  required: number;
  /** The index of the parameter whose default reads the clock, or -1 when the body reads it. */
  clockParam: number;
}

const SEALED = /fixtures|heldout|held-out|blind|sealed|corpus/;
const CALENDAR =
  /\.get(?:UTC)?(?:Hours|Day|Date|Month|FullYear)\(|toLocale(?:Date|Time)?String|DateTimeFormat|setHours\(|864e5|86_?400_?000|24 \* 60 \* 60 \* 1000|1000 \* 60 \* 60 \* 24|toISOString\(\)\.(?:slice|split|substring)|\b(?:hostCalendarDaysBetween|hostDayKey|calendarDaysSince|localDayKey)\(/;

/** The source files under `dir`, tests and sealed folders left out. */
export function sourceFiles(root: string, dir = 'src', tests = false): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(root, dir))) {
    const path = join(dir, name);
    if (SEALED.test(name) || name === 'node_modules') continue;
    if (statSync(join(root, path)).isDirectory()) {
      if (tests || (name !== '__tests__' && name !== '__mocks__' && path !== 'src/tests')) {
        out.push(...sourceFiles(root, path, tests));
      }
    } else if (
      /\.ts$/.test(name) &&
      !name.endsWith('.d.ts') &&
      tests === /\.test\.ts$/.test(name)
    ) {
      out.push(relative(root, join(root, path)));
    }
  }
  return out;
}

/** `new Date()` with no argument, or `Date.now()`. */
export function isClockRead(node: ts.Node): boolean {
  if (ts.isNewExpression(node)) {
    return (
      ts.isIdentifier(node.expression) && node.expression.text === 'Date' && !node.arguments?.length
    );
  }
  return ts.isCallExpression(node) && node.expression.getText() === 'Date.now';
}

function readsClock(node: ts.Node): boolean {
  return (
    isClockRead(node) || (ts.forEachChild(node, (child) => readsClock(child) || undefined) ?? false)
  );
}

type ExportedFunction = ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression;

function exportedFunctions(source: ts.SourceFile): Array<[string, ExportedFunction]> {
  const exported = (node: ts.Node) =>
    ts.canHaveModifiers(node) &&
    !!ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  const out: Array<[string, ExportedFunction]> = [];
  for (const statement of source.statements) {
    if (
      ts.isFunctionDeclaration(statement) &&
      statement.name &&
      statement.body &&
      exported(statement)
    ) {
      out.push([statement.name.text, statement]);
    } else if (ts.isVariableStatement(statement) && exported(statement)) {
      for (const d of statement.declarationList.declarations) {
        const init = d.initializer;
        if (
          ts.isIdentifier(d.name) &&
          init &&
          (ts.isArrowFunction(init) || ts.isFunctionExpression(init))
        ) {
          out.push([d.name.text, init]);
        }
      }
    }
  }
  return out;
}

export function findClockReaders(root: string): ClockReader[] {
  const readers: ClockReader[] = [];
  for (const file of sourceFiles(root)) {
    const text = readFileSync(join(root, file), 'utf8');
    if (!/new Date\(\)|Date\.now\(\)/.test(text)) continue;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    for (const [name, fn] of exportedFunctions(source)) {
      if (!readsClock(fn) || !CALENDAR.test(fn.getText())) continue;
      const params = [...fn.parameters];
      readers.push({
        key: `${file}#${name}`,
        file,
        name,
        async: !!ts.getModifiers(fn)?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword),
        required: params.filter((p) => !p.initializer && !p.questionToken && !p.dotDotDotToken)
          .length,
        clockParam: params.findIndex((p) => !!p.initializer && readsClock(p.initializer)),
      });
    }
  }
  return readers;
}

/** The readers one test file calls on the real clock, each once. */
function callsInFile(file: string, text: string, byKey: Map<string, ClockReader>): string[] {
  if (/\b(?:useFakeTimers|setSystemTime)\b/.test(text)) return [];
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const named = new Map<string, ClockReader>();
  const spaces = new Map<string, string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
      continue;
    const spec = statement.moduleSpecifier.text;
    if (!spec.startsWith('.')) continue;
    const target = normalize(join(dirname(file), spec.replace(/\.js$/, '.ts')));
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) spaces.set(bindings.name.text, target);
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        const reader = byKey.get(`${target}#${(element.propertyName ?? element.name).text}`);
        if (reader) named.set(element.name.text, reader);
      }
    }
  }
  const found = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const reader = ts.isIdentifier(callee)
        ? named.get(callee.text)
        : ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)
          ? byKey.get(`${spaces.get(callee.expression.text)}#${callee.name.text}`)
          : undefined;
      const given =
        reader && reader.clockParam >= 0 ? node.arguments[reader.clockParam] : undefined;
      if (reader && !(given && !isClockRead(given))) found.add(reader.key);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...found].sort();
}

/**
 * Test file -> the clock readers it calls on the real clock: with no date of its own where the
 * reader takes one, in a file that neither calls vi.useFakeTimers nor vi.setSystemTime.
 */
export function realClockCalls(root: string, readers: ClockReader[]): Record<string, string[]> {
  const byKey = new Map(readers.map((r) => [r.key, r]));
  const out: Record<string, string[]> = {};
  for (const file of sourceFiles(root, 'src', true)) {
    const calls = callsInFile(file, readFileSync(join(root, file), 'utf8'), byKey);
    if (calls.length) out[file] = calls;
  }
  return out;
}
