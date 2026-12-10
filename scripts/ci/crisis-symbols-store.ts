/**
 * The crisis symbols as committed: one generated JSON file per crisis module that owns a
 * name, at the module's own path under the policy's `symbolsDir` (src/a/b.ts is
 * <symbolsDir>/src/a/b.ts.generated.json), plus `_retired` for names once screened that
 * no module exports now and no file kept. A name lives in exactly one file. The screen and
 * its checks read the union of all of them.
 *
 * One file per module, so two PRs adding exports to different modules never touch the same
 * lines. The single sorted list this replaces conflicted whenever two new names sorted next
 * to each other: 8 of the 24 PRs conflicting with main on 2026-12-10, every time two names
 * from two different modules.
 */
import { execFileSync } from 'child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { dirname, join, relative, sep } from 'path';

export interface CrisisSymbols {
  exported: string[];
  screened: string[];
  /** Every name ever screened: one may leave `screened` only through the policy's `unscreened`. */
  previouslyScreened: string[];
}
/** Each owning module's names, by the module's path (or RETIRED), sorted by path. */
export type SymbolFiles = Map<string, CrisisSymbols>;

export const SUFFIX = '.generated.json';
/** Names once screened that no module exports now and no file kept. */
export const RETIRED = '_retired';

export const fileFor = (dir: string, owner: string): string => join(dir, `${owner}${SUFFIX}`);

const byPath = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sorted = (files: SymbolFiles): SymbolFiles =>
  new Map([...files].sort(([a], [b]) => byPath(a, b)));

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return filesUnder(path);
    return e.name.endsWith(SUFFIX) ? [path] : [];
  });
}

/** The committed files under `dir`. Throws when there are none: an empty screen is an error. */
export function readSymbolsDir(dir: string): SymbolFiles {
  const files: SymbolFiles = new Map();
  for (const path of filesUnder(dir)) {
    const owner = relative(dir, path).split(sep).join('/').slice(0, -SUFFIX.length);
    files.set(owner, JSON.parse(readFileSync(path, 'utf8')) as CrisisSymbols);
  }
  if (!files.size) throw new Error(`no crisis symbols files (*${SUFFIX}) under ${dir}`);
  return sorted(files);
}

/**
 * One file's text as prettier writes it with the repo's config, so the committed files stay
 * prettier-clean: prettier keeps a short list on one line, which `JSON.stringify` can't match.
 */
export async function symbolsText(path: string, names: CrisisSymbols): Promise<string> {
  const prettier = await import('prettier');
  const options = await prettier.resolveConfig(path);
  return prettier.format(JSON.stringify(names, null, 2), { ...options, filepath: path });
}

/** Rewrites `dir` to hold exactly `files`: stale files go, so a removed owner can't linger. */
export async function writeSymbolsDir(dir: string, files: SymbolFiles): Promise<void> {
  const keep = new Set([...files.keys()].map((owner) => fileFor(dir, owner)));
  mkdirSync(dir, { recursive: true });
  for (const path of filesUnder(dir)) if (!keep.has(path)) rmSync(path);
  const texts = await Promise.all(
    [...files].map(async ([owner, names]) => {
      const path = fileFor(dir, owner);
      return [path, await symbolsText(path, names)] as const;
    })
  );
  for (const [path, text] of texts) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
}

/** Every file's names together, each list sorted and without repeats. */
export function unionOf(files: SymbolFiles): CrisisSymbols {
  const all = (key: keyof CrisisSymbols): string[] =>
    [...new Set([...files.values()].flatMap((f) => f[key]))].sort();
  return {
    exported: all('exported'),
    screened: all('screened'),
    previouslyScreened: all('previouslyScreened'),
  };
}

/** Names more than one file lists (in `exported` or in `previouslyScreened`). */
export function inTwoFiles(files: SymbolFiles): string[] {
  const twice = new Set<string>();
  for (const key of ['exported', 'previouslyScreened'] as const) {
    const seen = new Set<string>();
    for (const names of files.values()) {
      for (const n of new Set(names[key])) (seen.has(n) ? twice : seen).add(n);
    }
  }
  return [...twice].sort();
}

/**
 * The union as committed at `sha`: the files under `dirInRepo`, or, at a commit from before
 * the split, the single file `legacyInRepo`. Throws when `sha` has neither (or isn't here).
 */
export function symbolsAtCommit(
  root: string,
  sha: string,
  dirInRepo: string,
  legacyInRepo: string
): CrisisSymbols {
  const git = (args: string[], input?: string): Buffer =>
    execFileSync('git', args, { cwd: root, input, stdio: 'pipe', maxBuffer: 256 << 20 });
  const paths = git(['ls-tree', '-r', '-z', '--name-only', sha, '--', dirInRepo])
    .toString('utf8')
    .split('\0')
    .filter((p) => p.endsWith(SUFFIX));
  if (!paths.length) {
    return JSON.parse(git(['show', `${sha}:${legacyInRepo}`]).toString('utf8')) as CrisisSymbols;
  }
  // One `cat-file --batch` for every file: "<oid> blob <size>\n<content>\n" each.
  const out = git(['cat-file', '--batch'], paths.map((p) => `${sha}:${p}\n`).join(''));
  const files: SymbolFiles = new Map();
  let at = 0;
  for (const path of paths) {
    const eol = out.indexOf(10, at);
    const size = Number(out.subarray(at, eol).toString('utf8').split(' ')[2]);
    files.set(
      path,
      JSON.parse(out.subarray(eol + 1, eol + 1 + size).toString('utf8')) as CrisisSymbols
    );
    at = eol + 1 + size + 1;
  }
  return unionOf(files);
}
