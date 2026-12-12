import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CANONICAL_HELPERS,
  kernelHelperDeclarations,
  lowerKernelHelperBaseline,
  newHelperDuplicates,
  toKernelHelperBaseline,
  type KernelHelperBaseline,
} from '../kernel-helper-duplicates.js';

let root: string;
function repo(files: Record<string, string>): { root: string; files: string[] } {
  root = mkdtempSync(join(tmpdir(), 'kernel-helper-dupes-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return { root, files: Object.keys(files) };
}

const decls = (files: Record<string, string>) => {
  const r = repo(files);
  return kernelHelperDeclarations(r.root, r.files);
};

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

describe('kernel-helper-duplicates: detection', () => {
  it('finds function declarations (top-level or nested) and top-level const declarations', () => {
    const found = decls({
      'src/a.ts': 'export function normalizeName(s: string): string { return s.toLowerCase(); }\n',
      'src/b.ts': '\nexport const isForgotten = (t: string): boolean => t.length === 0;\n',
      'src/c.ts':
        'export function wrap(): void { function hasContactData(s: string): boolean { return Boolean(s); } wrap(); }\n',
    });
    expect(found.map((d) => `${d.name} ${d.file}:${d.line}`).sort()).toEqual([
      'hasContactData src/c.ts:1',
      'isForgotten src/b.ts:2',
      'normalizeName src/a.ts:1',
    ]);
  });

  it('ignores imports, re-exports, type properties, and local callback variables', () => {
    expect(
      decls({
        'src/a.ts':
          "import { normalizeName, isForgotten, hasContactData } from './memory/index.js';\nexport { normalizeName, isForgotten, hasContactData };\n",
        'src/b.ts':
          "export { isForgotten } from './memory/domain/forgotten.js';\nexport interface Port { isForgotten(t: string): boolean }\n",
        'src/c.ts':
          'export function run(fn: (s: string) => boolean): boolean { const isForgotten = fn; return isForgotten("x"); }\n',
      })
    ).toEqual([]);
  });
});

describe('kernel-helper-duplicates: canonical exemption and ratchet', () => {
  const canonicalFiles = {
    [CANONICAL_HELPERS.normalizeName]:
      'export function normalizeName(s: string): string { return s; }\n',
    [CANONICAL_HELPERS.isForgotten]: 'export function isForgotten(): boolean { return false; }\n',
    [CANONICAL_HELPERS.hasContactData]:
      'export function hasContactData(): boolean { return false; }\n',
  };

  it('allows canonical implementations and grandfathered baseline files', () => {
    const now = decls({
      ...canonicalFiles,
      'src/legacy/old.ts': 'function normalizeName(s: string): string { return s; }\n',
    });
    const base = toKernelHelperBaseline(now);
    expect(base).toEqual({
      normalizeName: ['src/legacy/old.ts'],
      isForgotten: [],
      hasContactData: [],
    });
    expect(newHelperDuplicates(base, now)).toEqual([]);
  });

  it('fails on any new duplicate implementation outside the canonical module', () => {
    const emptyBase: KernelHelperBaseline = {
      normalizeName: [],
      isForgotten: [],
      hasContactData: [],
    };
    const now = decls({
      ...canonicalFiles,
      'src/services/bad.ts':
        'export function isForgotten(text: string): boolean { return text === ""; }\n',
    });
    expect(newHelperDuplicates(emptyBase, now).map((d) => `${d.name} ${d.file}`)).toEqual([
      'isForgotten src/services/bad.ts',
    ]);
  });

  it('lowers the baseline when a legacy duplicate is deleted and never adds new ones', () => {
    const base: KernelHelperBaseline = {
      normalizeName: ['src/legacy/removed.ts', 'src/legacy/kept.ts'],
      isForgotten: [],
      hasContactData: [],
    };
    const now = decls({
      ...canonicalFiles,
      'src/legacy/kept.ts': 'function normalizeName(s: string): string { return s; }\n',
      'src/new/added.ts': 'function normalizeName(s: string): string { return s; }\n',
    });
    expect(lowerKernelHelperBaseline(base, now)).toEqual({
      normalizeName: ['src/legacy/kept.ts'],
      isForgotten: [],
      hasContactData: [],
    });
  });
});
