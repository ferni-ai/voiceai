import { describe, expect, it } from 'vitest';
import {
  type Change,
  edgesOf,
  exportsOf,
  globToRegExp,
  knipRules,
  type KnipRules,
  type Tree,
  unusedExports,
} from '../new-exports-check.js';

const NO_RULES: KnipRules = { entries: [globToRegExp('src/agent.ts')], ignore: new Map() };

/** A tree of files at the head, and the changes (base text per changed file; null = new file). */
function run(
  head: Record<string, string>,
  base: Record<string, string | null>,
  rules: KnipRules = NO_RULES
): string[] {
  const tree: Tree = { files: new Set(Object.keys(head)), read: (f) => head[f] ?? '' };
  const changes: Change[] = Object.entries(base).map(([path, before]) => ({
    path,
    head: head[path] ?? '',
    base: before,
  }));
  return unusedExports(changes, tree, rules);
}

describe('new-exports-check: new exports', () => {
  it('reports a new export nothing imports', () => {
    const found = run(
      {
        'src/a.ts': 'export const CAP = 3;\nexport function f() { return CAP; }\n',
        'src/agent.ts': "import { f } from './a.js';\n",
      },
      { 'src/a.ts': 'export function f() { return 3; }\n' }
    );
    expect(found).toEqual(['src/a.ts: unused export CAP']);
  });

  it('reports a value only tests or tooling import', () => {
    const found = run(
      {
        'src/a.ts': 'export const CAP = 3;\nexport function f() {}\n',
        'src/agent.ts': "import { f } from './a.js';\n",
        'src/__tests__/a.test.ts': "import { CAP } from '../a.js';\n",
        'scripts/tool.ts': "import { CAP } from '../src/a.js';\n",
      },
      { 'src/a.ts': 'export function f() {}\n' }
    );
    expect(found).toEqual(['src/a.ts: export CAP is used only by tests or tooling']);
  });

  it('passes a new export a production file imports', () => {
    expect(
      run(
        {
          'src/a.ts': 'export const CAP = 3;\n',
          'src/agent.ts': "import { CAP } from './a.js';\n",
        },
        { 'src/a.ts': null }
      )
    ).toEqual([]);
  });

  it('reports an unused new type, but not one its own file uses or one only tests use', () => {
    const found = run(
      {
        'src/a.ts':
          'export interface Used { x: number }\nexport type Lone = string;\nexport type Tested = number;\nexport function f(u: Used) {}\n',
        'src/agent.ts': "import { f } from './a.js';\n",
        'src/__tests__/a.test.ts': "import type { Tested } from '../a.js';\n",
      },
      { 'src/a.ts': 'export function f(u: { x: number }) {}\n' }
    );
    expect(found).toEqual(['src/a.ts: unused export type:Lone']);
  });

  it('counts ns.X after `import * as ns`, but not `other.ns` or `ns` inside a string', () => {
    const head = {
      'src/a.ts': 'export const USED = 1;\nexport const NOT = 2;\n',
      'src/agent.ts': "import * as ns from './a.js';\nlog('ns');\nuse(x.ns, ns.USED);\n",
    };
    expect(run(head, { 'src/a.ts': null })).toEqual(['src/a.ts: unused export NOT']);
  });

  it('a namespace passed whole uses every export', () => {
    const head = {
      'src/a.ts': 'export const A = 1;\n',
      'src/agent.ts': "import * as ns from './a.js';\nuse(ns);\n",
    };
    expect(run(head, { 'src/a.ts': null })).toEqual([]);
  });

  it('a named barrel re-export uses the source; the barrel export is checked itself', () => {
    const found = run(
      {
        'src/d/owner.ts': 'export type OwnerId = string;\nexport const X = 1;\n',
        'src/d/index.ts':
          "export type { OwnerId } from './owner.js';\nexport { X } from './owner.js';\n",
        'src/agent.ts': "import { X } from './d/index.js';\n",
      },
      {
        'src/d/owner.ts': 'export const X = 1;\n',
        'src/d/index.ts': "export { X } from './owner.js';\n",
      }
    );
    expect(found).toEqual(['src/d/index.ts: unused export type:OwnerId']);
  });

  it('follows `export *` through a barrel to the importer', () => {
    const head = {
      'src/d/a.ts': 'export const A = 1;\nexport const B = 2;\n',
      'src/d/index.ts': "export * from './a.js';\n",
      'src/agent.ts': "import { A } from './d/index.js';\n",
    };
    expect(run(head, { 'src/d/a.ts': null })).toEqual(['src/d/a.ts: unused export B']);
  });

  it('a destructured dynamic import takes only the names it destructures', () => {
    const head = {
      'src/a.ts': 'export function used() {}\nexport function unused() {}\n',
      'src/agent.ts': "async function g() { const { used } = await import('./a.js'); used(); }\n",
    };
    expect(run(head, { 'src/a.ts': null })).toEqual(['src/a.ts: unused export unused']);
  });

  it('any other dynamic import may use the whole module', () => {
    const head = {
      'src/a.ts': 'export function x() {}\n',
      'src/agent.ts': "const m = await import('./a.js');\nm.x();\n",
    };
    expect(run(head, { 'src/a.ts': null })).toEqual([]);
  });

  it('an export that moved between changed files is not new', () => {
    const found = run(
      {
        'src/a.ts': 'export const OTHER = 1;\n',
        'src/b.ts': 'export const MOVED = 1;\n',
        'src/agent.ts': "import { OTHER } from './a.js';\n",
      },
      { 'src/a.ts': 'export const OTHER = 1;\nexport const MOVED = 1;\n', 'src/b.ts': null }
    );
    expect(found).toEqual([]);
  });

  it('never reports entry files, tests, tooling, or ignoreIssues files', () => {
    const rules = knipRules(
      '{\n  // comment\n  "workspaces": { ".": { "entry": ["src/agent.ts!", "scripts/**/*.ts",] } },\n  "ignoreIssues": { "src/ignored.ts": ["exports"] }\n}\n'
    );
    const found = run(
      {
        'src/agent.ts': 'export const E = 1;\n',
        'src/ignored.ts': 'export const I = 1;\n',
        'src/cli/run.ts': 'export const T = 1;\n',
        'src/__tests__/x.test.ts': 'export const U = 1;\n',
      },
      {
        'src/agent.ts': null,
        'src/ignored.ts': null,
        'src/cli/run.ts': null,
        'src/__tests__/x.test.ts': null,
      },
      rules
    );
    expect(found).toEqual([]);
  });

  it('does not read a commented-out export', () => {
    expect(
      exportsOf('// export const A = 1;\n/* export const B = 2; */\nexport const C = 3;\n').map(
        (e) => e.name
      )
    ).toEqual(['C']);
  });
});

describe('new-exports-check: callers a change removed', () => {
  it('reports an existing export whose last production importer stopped importing it', () => {
    const found = run(
      {
        'src/log.ts': 'export function record() {}\nexport function recordSafely() { record(); }\n',
        'src/agent.ts': "import { recordSafely } from './log.js';\n",
      },
      { 'src/agent.ts': "import { record } from './log.js';\n" }
    );
    expect(found).toEqual(['src/log.ts: unused export record']);
  });

  it('passes when another production file still imports it', () => {
    const found = run(
      {
        'src/log.ts': 'export function record() {}\n',
        'src/agent.ts': '\n',
        'src/other.ts': "import { record } from './log.js';\n",
      },
      { 'src/agent.ts': "import { record } from './log.js';\n" }
    );
    expect(found).toEqual([]);
  });
});

describe('new-exports-check: what it reads', () => {
  /** A tree that reads through a spy and answers `mention` like git grep -l -F. */
  function spied(head: Record<string, string>): { tree: Tree; read: string[] } {
    const read: string[] = [];
    const tree: Tree = {
      files: new Set(Object.keys(head)),
      read: (f) => (read.push(f), head[f] ?? ''),
      mention: (words) =>
        new Set(Object.keys(head).filter((f) => words.some((w) => head[f]!.includes(w)))),
    };
    return { tree, read };
  }

  it('reads only the files that name the module it checks', () => {
    const { tree, read } = spied({
      'src/a.ts': 'export const CAP = 3;\nexport function f() {}\n',
      'src/agent.ts': "import { f } from './a.js';\n",
      'src/unrelated.ts': "import { g } from './other.js';\nexport const h = g;\n",
      'src/other.ts': 'export const g = 1;\n',
    });
    const changes: Change[] = [
      { path: 'src/a.ts', head: tree.read('src/a.ts'), base: 'export function f() {}\n' },
    ];
    read.length = 0;
    expect(unusedExports(changes, tree, NO_RULES)).toEqual(['src/a.ts: unused export CAP']);
    expect(read.filter((f) => f === 'src/unrelated.ts' || f === 'src/other.ts')).toEqual([]);
  });

  it("finds a folder index's importer that imports it as '.' from inside the folder", () => {
    const { tree } = spied({
      'src/zq/index.ts': 'export const X = 1;\n',
      'src/zq/user.ts': "import { X } from '.';\nexport const y = X;\n",
      'src/agent.ts': "import { y } from './zq/user.js';\n",
    });
    const changes: Change[] = [
      { path: 'src/zq/index.ts', head: tree.read('src/zq/index.ts'), base: null },
    ];
    expect(unusedExports(changes, tree, NO_RULES)).toEqual([]);
  });
});

describe('new-exports-check: parsing', () => {
  it('reads default, named, aliased, namespace and re-export edges', () => {
    const edges = edgesOf(
      "import D, { a, b as c } from './x.js';\nimport * as ns from './y.js';\nexport { e as f } from './z.js';\nexport * from './w.js';\n"
    );
    expect(
      edges.map((e) => [e.spec, e.reexport, e.names.map((n) => `${n.imported}>${n.local}`)])
    ).toEqual([
      ['./x.js', false, ['a>a', 'b>c', 'default>D']],
      ['./y.js', false, ['*>ns']],
      ['./z.js', true, ['e>f']],
      ['./w.js', true, ['*>*']],
    ]);
  });

  it('turns knip globs into anchored patterns', () => {
    expect(
      globToRegExp('src/tools/domains/*/index.ts').test('src/tools/domains/memory/index.ts')
    ).toBe(true);
    expect(
      globToRegExp('src/tools/domains/*/index.ts').test('src/tools/domains/a/b/index.ts')
    ).toBe(false);
    expect(globToRegExp('scripts/**/*.{ts,mjs}').test('scripts/ci/x.mjs')).toBe(true);
    expect(globToRegExp('scripts/**/*.{ts,mjs}').test('scripts/x.ts')).toBe(true);
  });
});
