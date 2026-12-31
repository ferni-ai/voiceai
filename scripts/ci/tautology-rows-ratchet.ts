#!/usr/bin/env npx tsx
/**
 * Tautology rows ratchet: test files may not gain assertions that cannot fail.
 *
 * A row that passes whatever the code under test does proves nothing, and a green suite
 * full of them hides breakage. A December 2026 audit counted over two hundred on main.
 * Counted in every *.test.* / *.spec.* file in the repo, parsed with the TypeScript compiler:
 *
 * - `literal`: `expect(<literal>)` with a matcher that passes on that literal, `.not`
 *   included: `expect(true).toBe(true)`, `expect(1).toBeTruthy()`. A deliberate failure
 *   (`expect(true).toBe(false)` in a helper) is not counted;
 * - `nonneg-length`: a `.length` / `.size` / `.byteLength` checked against `>= 0` or `> -1`,
 *   as a matcher or as `expect(x.length >= 0).toBe(true)`. A bound on any other value may be
 *   real (it can be negative) and is not counted, nor is an optional chain (`a?.b.length` can
 *   be undefined, and then the matcher throws);
 * - `typeof-defined`: `expect(typeof x).toBeDefined()` / `.toBeTruthy()`, always a string;
 * - `catch-only`: an it/test row whose every expect sits in a catch clause, so it passes when
 *   nothing throws. Not counted when the row also throws in the try, calls `expect.fail` /
 *   `fail`, calls `expect.assertions` / `expect.hasAssertions`, or asserts outside the catch.
 *
 * Sealed paths (eval sets and fixtures: any segment naming fixtures, heldout, held-out,
 * blind, sealed or corpus, and scripts/crisis-eval, scripts/voice-eval) are never opened.
 *
 * The sites that existed when this landed are allowlisted per file in
 * tautology-rows-allowlist.generated.json. A file may not gain sites, a file not in the
 * allowlist must have none, and the allowlist can only go down (`--update` lowers it;
 * nothing raises it; CI also fails an allowlist edited above origin/main's). Removing sites
 * passes and prints a reminder to run `--update`, so a PR that fixes a row needn't touch the
 * allowlist; until someone does, that file keeps the slack.
 *
 * usage:
 *   npx tsx scripts/ci/tautology-rows-ratchet.ts            check (CI)
 *   npx tsx scripts/ci/tautology-rows-ratchet.ts --update   lower the allowlist to today
 *   npx tsx scripts/ci/tautology-rows-ratchet.ts --list     print every remaining site
 * The check also runs as a test (scripts/ci/__tests__/tautology-rows-ratchet.test.ts).
 *
 * @module scripts/ci/tautology-rows-ratchet
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import { dirname, join, relative, sep } from 'path';
import ts from 'typescript';
import { fileURLToPath, pathToFileURL } from 'url';
import {
  allowlistAt,
  allowlistRef,
  raised,
  total,
  type Allowlist,
} from './firestore-database-ratchet.js';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const BASELINE = join(
  dirname(fileURLToPath(import.meta.url)),
  'tautology-rows-allowlist.generated.json'
);

export type Kind = 'literal' | 'nonneg-length' | 'typeof-defined' | 'catch-only';
export interface Site {
  file: string;
  kind: Kind;
  line: number;
  text: string;
}

const TEST_FILE = /\.(test|spec)\.(ts|tsx|mts|js|mjs|jsx)$/;
const SEALED_SEGMENT = /fixtures|heldout|held-out|blind|sealed|corpus/;
const SEALED_DIRS = ['scripts/crisis-eval', 'scripts/voice-eval'];

/** A path nobody may open: an eval set or a fixture. Checked before reading or descending. */
export const isSealed = (rel: string): boolean =>
  SEALED_SEGMENT.test(rel) || SEALED_DIRS.some((d) => rel === d || rel.startsWith(`${d}/`));

const LENGTH = new Set(['length', 'size', 'byteLength']);
const ROW = new Set(['it', 'test']);

const unwrap = (e: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) ? unwrap(e.expression) : e;

/** The value of a literal expression, or undefined when it isn't one. */
function literal(node: ts.Expression): { v: unknown } | undefined {
  const e = unwrap(node);
  if (e.kind === ts.SyntaxKind.TrueKeyword) return { v: true };
  if (e.kind === ts.SyntaxKind.FalseKeyword) return { v: false };
  if (e.kind === ts.SyntaxKind.NullKeyword) return { v: null };
  if (ts.isIdentifier(e) && e.text === 'undefined') return { v: undefined };
  if (ts.isNumericLiteral(e)) return { v: Number(e.text) };
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return { v: e.text };
  if (
    ts.isPrefixUnaryExpression(e) &&
    e.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(e.operand)
  )
    return { v: -Number(e.operand.text) };
  return undefined;
}

/** Whether `matcher(arg)` passes on value `v`; undefined when that can't be told from the text. */
function passes(v: unknown, matcher: string, arg: ts.Expression | undefined): boolean | undefined {
  const a = arg ? literal(arg) : undefined;
  switch (matcher) {
    case 'toBe':
    case 'toEqual':
    case 'toStrictEqual':
      return a ? Object.is(v, a.v) : undefined;
    case 'toBeTruthy':
    case 'toBeFalsy':
      return Boolean(v) === (matcher === 'toBeTruthy');
    case 'toBeDefined':
      return v !== undefined;
    case 'toBeUndefined':
      return v === undefined;
    case 'toBeNull':
      return v === null;
    default:
      return undefined;
  }
}

interface Assertion {
  subject: ts.Expression;
  matcher: string;
  arg: ts.Expression | undefined;
  not: boolean;
}

/** `expect(subject)[.not].matcher(arg)`, or undefined for any other call. */
function assertionOf(call: ts.CallExpression): Assertion | undefined {
  if (!ts.isPropertyAccessExpression(call.expression)) return undefined;
  let target = call.expression.expression;
  const not = ts.isPropertyAccessExpression(target) && target.name.text === 'not';
  if (ts.isPropertyAccessExpression(target) && not) target = target.expression;
  if (!ts.isCallExpression(target) || target.arguments.length !== 1) return undefined;
  if (!ts.isIdentifier(target.expression) || target.expression.text !== 'expect') return undefined;
  const [subject] = target.arguments;
  if (subject === undefined) return undefined;
  return { subject, matcher: call.expression.name.text, arg: call.arguments[0], not };
}

const isLength = (e: ts.Expression): boolean => {
  const u = unwrap(e);
  return ts.isPropertyAccessExpression(u) && LENGTH.has(u.name.text);
};

/** `x.length >= 0`, `x.length > -1`, or the same written the other way round. */
function nonNegativeCompare(e: ts.Expression): boolean {
  const u = unwrap(e);
  if (!ts.isBinaryExpression(u)) return false;
  const op = u.operatorToken.kind;
  const K = ts.SyntaxKind;
  const right = literal(u.right)?.v;
  const left = literal(u.left)?.v;
  if (isLength(u.left))
    return (
      (op === K.GreaterThanEqualsToken && right === 0) ||
      (op === K.GreaterThanToken && right === -1)
    );
  if (isLength(u.right))
    return (op === K.LessThanEqualsToken && left === 0) || (op === K.LessThanToken && left === -1);
  return false;
}

/** The kind of an assertion that cannot fail, or null for one that can. */
export function tautologyKind(call: ts.CallExpression): Kind | null {
  const a = assertionOf(call);
  if (!a) return null;
  const value = literal(a.subject);
  const verdict = value ? passes(value.v, a.matcher, a.arg) : undefined;
  if (verdict !== undefined && verdict !== a.not) return 'literal';
  return a.not ? null : shapeKind(unwrap(a.subject), a);
}

/** A subject whose shape alone settles the assertion: typeof, or a length against zero. */
function shapeKind(subject: ts.Expression, a: Assertion): Kind | null {
  // `x?.length` is undefined when x is, and toBeGreaterThanOrEqual(0) throws on undefined.
  if (subject.getText().includes('?.')) return null;
  if (ts.isTypeOfExpression(subject) && ['toBeDefined', 'toBeTruthy'].includes(a.matcher))
    return 'typeof-defined';
  const bound = a.arg ? literal(a.arg)?.v : undefined;
  if (
    isLength(subject) &&
    ((a.matcher === 'toBeGreaterThanOrEqual' && bound === 0) ||
      (a.matcher === 'toBeGreaterThan' && bound === -1))
  )
    return 'nonneg-length';
  if (nonNegativeCompare(subject) && passes(true, a.matcher, a.arg) === true)
    return 'nonneg-length';
  return null;
}

type Fn = ts.ArrowFunction | ts.FunctionExpression;

/** The callback of an it/test row (`.only`, `.skip`, `.each(table)(...)` included). */
export function rowCallback(call: ts.CallExpression): Fn | undefined {
  let callee: ts.Expression = call.expression;
  if (ts.isCallExpression(callee)) callee = callee.expression;
  while (ts.isPropertyAccessExpression(callee)) callee = callee.expression;
  if (!ts.isIdentifier(callee) || !ROW.has(callee.text)) return undefined;
  return call.arguments.find((a): a is Fn => ts.isArrowFunction(a) || ts.isFunctionExpression(a));
}

const isExpect = (n: ts.CallExpression): boolean =>
  ts.isIdentifier(n.expression) && n.expression.text === 'expect';

/** `expect.fail()`, `fail()`, `expect.assertions()`, `expect.hasAssertions()`. */
function isGuardCall(n: ts.CallExpression): boolean {
  const e = n.expression;
  if (ts.isIdentifier(e)) return e.text === 'fail';
  return (
    ts.isPropertyAccessExpression(e) &&
    ts.isIdentifier(e.expression) &&
    e.expression.text === 'expect' &&
    ['fail', 'assertions', 'hasAssertions'].includes(e.name.text)
  );
}

/** A row whose every expect is in a catch clause, with nothing that fails when the try passes. */
export function catchOnly(fn: Fn): boolean {
  let inCatch = 0;
  let outside = 0;
  let guarded = false;
  const walk = (n: ts.Node, catching: boolean, trying: boolean): void => {
    if (ts.isTryStatement(n)) {
      walk(n.tryBlock, catching, true);
      if (n.catchClause) walk(n.catchClause.block, true, trying);
      if (n.finallyBlock) walk(n.finallyBlock, catching, trying);
      return;
    }
    if (trying && ts.isThrowStatement(n)) guarded = true;
    if (ts.isCallExpression(n) && isGuardCall(n)) guarded = true;
    if (ts.isCallExpression(n) && isExpect(n)) {
      if (catching) inCatch++;
      else outside++;
    }
    ts.forEachChild(n, (child) => walk(child, catching, trying));
  };
  walk(fn.body, false, false);
  return inCatch > 0 && outside === 0 && !guarded;
}

const scriptKind = (file: string): ts.ScriptKind =>
  /\.[jt]sx$/.test(file)
    ? ts.ScriptKind.TSX
    : /\.m?ts$/.test(file)
      ? ts.ScriptKind.TS
      : ts.ScriptKind.JS;

/** Every assertion that cannot fail in one test file's text. */
export function sitesIn(file: string, text: string): Site[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file));
  const out: Site[] = [];
  const add = (node: ts.Node, kind: Kind, label: string): void => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    out.push({ file, kind, line: line + 1, text: label.replace(/\s+/g, ' ').slice(0, 100) });
  };
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const kind = tautologyKind(node);
      if (kind) add(node, kind, node.getText(source));
      const fn = rowCallback(node);
      if (fn && catchOnly(fn)) add(node, 'catch-only', node.arguments[0]?.getText(source) ?? '');
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

function walk(root: string, dir: string, out: string[]): void {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue;
    const path = join(dir, name);
    const rel = relative(root, path).split(sep).join('/');
    if (isSealed(rel)) continue;
    if (statSync(path).isDirectory()) walk(root, path, out);
    else if (TEST_FILE.test(name)) out.push(rel);
  }
}

/** Every site under `root` (the repo, or a fixture tree laid out like it). */
export function measure(root = REPO): Site[] {
  const files: string[] = [];
  walk(root, root, files);
  return files.sort().flatMap((file) => sitesIn(file, readFileSync(join(root, file), 'utf8')));
}

export function countByFile(sites: Site[]): Allowlist {
  const counts: Allowlist = {};
  for (const s of sites) counts[s.file] = (counts[s.file] ?? 0) + 1;
  return counts;
}

/** What got worse than the allowlist. Empty when the change may land. */
export function regressions(allow: Allowlist, sites: Site[]): string[] {
  const out: string[] = [];
  for (const [file, count] of Object.entries(countByFile(sites))) {
    const before = allow[file] ?? 0;
    if (count <= before) continue;
    const where = sites
      .filter((s) => s.file === file)
      .map((s) => `\n      ${s.file}:${s.line} [${s.kind}] ${s.text}`)
      .join('');
    out.push(`${file}: ${before} → ${count} assertion(s) that cannot fail.${where}`);
  }
  return out;
}

/** Everything that fails the check: new sites, and any allowlist entry raised above main's. */
export const problems = (allow: Allowlist, sites: Site[], onMain?: Allowlist): string[] => [
  ...regressions(allow, sites),
  ...(onMain ? raised(onMain, allow) : []),
];

/** The allowlist lowered to today's counts; never raised, never gains a file. */
export function lowered(allow: Allowlist, sites: Site[]): Allowlist {
  const now = countByFile(sites);
  const next: Allowlist = {};
  for (const [file, before] of Object.entries(allow)) {
    const count = Math.min(before, now[file] ?? 0);
    if (count > 0) next[file] = count;
  }
  return next;
}

export const readAllowlist = (path = BASELINE): Allowlist =>
  existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Allowlist) : {};

const FIX =
  'Assert the real postcondition: read back what the code under test stored or returned and ' +
  'check it against a value a bug would change. A row that has nothing to check should go.';

function write(next: Allowlist): void {
  const sorted = Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(BASELINE, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(`Allowlist: ${Object.keys(sorted).length} files, ${total(sorted)} sites.`);
}

/** origin/main's allowlist, or undefined before it has one; exits when it can't be read in CI. */
function allowlistOnMain(ref: string): Allowlist | undefined {
  let atMain: ReturnType<typeof allowlistAt>;
  try {
    atMain = allowlistAt(REPO, ref, relative(REPO, BASELINE).split(sep).join('/'));
  } catch (error) {
    console.error(`❌ Could not read ${ref}'s allowlist: ${String(error)}`);
    process.exit(1);
  }
  if (atMain === 'no-ref' && process.env.CI) {
    console.error(`❌ ${ref} is not fetched, so an allowlist raised above main would pass.`);
    process.exit(1);
  }
  return typeof atMain === 'object' ? atMain : undefined;
}

function main(): void {
  const args = process.argv.slice(2);
  const sites = measure();
  const allow = readAllowlist();
  if (args.includes('--list'))
    sites.forEach((s) => console.log(`${s.file}:${s.line} [${s.kind}] ${s.text}`));
  if (args.includes('--init') || args.includes('--update')) {
    // --init only writes the first allowlist; after that --update can only lower it.
    write(
      args.includes('--init') && !existsSync(BASELINE) ? countByFile(sites) : lowered(allow, sites)
    );
    return;
  }
  const ref = allowlistRef();
  const onMain = allowlistOnMain(ref);
  const worse = problems(allow, sites, onMain);
  const mainNote = onMain ? `, ${ref}'s ${total(onMain)}.` : ` (no allowlist on ${ref} yet).`;
  console.log(
    `Tautology rows ratchet: ${sites.length} sites now, allowlist ${total(allow)}${mainNote}`
  );
  if (worse.length > 0) {
    console.error(`\n❌ ${worse.length} file(s) worse than the allowlist or ${ref}:`);
    worse.forEach((w) => console.error(`  - ${w}`));
    console.error(`\n${FIX}`);
    process.exit(1);
  }
  console.log(
    sites.length < total(allow)
      ? '\n✅ No new sites, and some were fixed: run with --update to lower the allowlist.'
      : '\n✅ No new sites.'
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
