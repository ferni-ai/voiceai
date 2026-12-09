/**
 * The Firestore database ratchet must fail a NEW client that ignores
 * FIRESTORE_DATABASE, pass the allowlisted ones, and skip the helpers and tests.
 * Runs measure() over a throwaway tree laid out like the repo.
 */
import { execFileSync, spawnSync } from 'child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { delimiter, dirname, join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  allowlistAt,
  allowlistRef,
  countByFile,
  lowered,
  measure,
  raised,
  regressions,
} from '../firestore-database-ratchet.js';
import { transformFile } from '../../codemods/firestore-database.js';

let root: string | undefined;

function tree(files: Record<string, string>): string {
  root = mkdtempSync(join(tmpdir(), 'fs-db-ratchet-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = undefined;
});

const VIOLATIONS = `
import admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { Firestore } from '@google-cloud/firestore';
export const a = new Firestore({ projectId: 'p' });
export const b = admin.firestore();
export const c = getFirestore();
export async function d() {
  const { getFirestore: getFs } = await import('firebase-admin/firestore');
  return getFs();
}
`;

const CLEAN = `
import { Firestore } from '@google-cloud/firestore';
import { getFirestore } from 'firebase-admin/firestore';
import { getFirestoreDatabase } from '../config/environment.js';
// A local wrapper with the same name is not firebase-admin's.
function getFirestoreLocal() { return null; }
export const a = new Firestore({ projectId: 'p', databaseId: getFirestoreDatabase() });
export const b = getFirestore(getFirestoreDatabase());
export const c = getFirestoreLocal();
`;

// The admin namespace reached through a dynamic import that is held, awaited
// or returned before `.firestore()` is called on it. The first shape is
// src/intelligence/user-knowledge/firestore.ts, which the ratchet missed while
// it read every aggregator from '(default)' on a ferni-dev process.
const DYNAMIC_ADMIN = `
let adminImport: Promise<typeof import('firebase-admin')> | null = null;
export async function held() {
  adminImport ??= import('firebase-admin').then((m) => m.default);
  const admin = await adminImport;
  return admin.firestore();
}
export async function awaitedLater() {
  const pending = import('firebase-admin');
  const fb = (await pending).default;
  return fb.firestore();
}
async function loadAdmin() {
  return (await import('firebase-admin')).default;
}
export async function returned() {
  const a = await loadAdmin();
  return a.firestore();
}
export async function returnedInline() {
  return (await loadAdmin()).firestore();
}
export async function direct() {
  const ns = await import('firebase-admin');
  return (await import('firebase-admin')).default.firestore() ?? ns.firestore();
}
async function loadCache() {
  return { firestore: () => null };
}
export async function notAdmin() {
  return (await loadCache()).firestore();
}
export async function parallel() {
  const [{ getApps }, { getFirestore }] = await Promise.all([
    import('firebase-admin/app'),
    import('firebase-admin/firestore'),
  ]);
  return getApps().length ? getFirestore() : null;
}
`;

/**
 * A ratchet run as CI runs it, with a stub git on PATH: the ref is fetched and lists the
 * allowlist, but `git show` of it fails, naming the `<ref>:<path>` asked for. The run stops
 * there, so its stderr says which ref the raised-allowlist check read. `base` sets
 * QUALITY_BASE and GITHUB_ACTIONS; both are cleared first, so the caller's shell can't
 * decide the row.
 */
function ratchetRun(script: string, base: Record<string, string>) {
  const bin = mkdtempSync(join(tmpdir(), 'fs-db-ratchet-git-'));
  writeFileSync(
    join(bin, 'git'),
    [
      '#!/bin/sh',
      'case "$1" in',
      '  rev-parse) echo 1111111111111111111111111111111111111111 ;;',
      '  ls-tree) printf \'100644 blob 2222222222222222222222222222222222222222\\t%s\\n\' "$4" ;;',
      '  *) echo "fatal: stub cannot read $2" >&2; exit 128 ;;',
      'esac',
      '',
    ].join('\n')
  );
  chmodSync(join(bin, 'git'), 0o755);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CI: '1',
    PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
  };
  delete env.QUALITY_BASE;
  delete env.GITHUB_ACTIONS;
  try {
    return spawnSync(process.execPath, ['--import', 'tsx', join(__dirname, '..', script)], {
      env: { ...env, ...base },
      encoding: 'utf8',
      // spawnSync blocks the worker, so vitest's timeout can't stop a hung run.
      timeout: 60_000,
      killSignal: 'SIGKILL',
    });
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
}

describe('firestore database ratchet', () => {
  it('follows firebase-admin through a held, awaited, returned or Promise.all dynamic import', () => {
    const found = measure(tree({ 'src/intelligence/k/firestore.ts': DYNAMIC_ADMIN }));
    expect(found.map((v) => `${v.site.kind}:${v.site.line}`)).toEqual([
      'admin-namespace:6', // held: x ??= import().then(m => m.default); await x
      'admin-namespace:11', // awaitedLater: (await pending).default
      'admin-namespace:18', // returned: const a = await loadAdmin()
      'admin-namespace:21', // returnedInline: (await loadAdmin()).firestore()
      'admin-namespace:25', // direct: (await import()).default.firestore()
      'admin-namespace:25', // direct: const ns = await import()
      'admin-get-firestore:38', // parallel: [, { getFirestore }] = await Promise.all([import()])
    ]);
  });

  it('fails a new violation in a file that is not allowlisted', () => {
    const r = tree({ 'src/services/new-store.ts': VIOLATIONS, 'src/services/ok-store.ts': CLEAN });
    const found = measure(r);
    expect(found.map((v) => v.site.kind).sort()).toEqual([
      'admin-get-firestore',
      'admin-get-firestore',
      'admin-namespace',
      'new-firestore',
    ]);
    const worse = regressions({}, found);
    expect(worse).toHaveLength(1);
    expect(worse[0]).toContain('src/services/new-store.ts');
  });

  it('passes allowlisted sites and fails one more than allowlisted', () => {
    const r = tree({ 'scripts/tool.ts': VIOLATIONS });
    const found = measure(r);
    expect(regressions({ 'scripts/tool.ts': 4 }, found)).toEqual([]);
    expect(regressions({ 'scripts/tool.ts': 3 }, found)).toHaveLength(1);
  });

  it('follows an aliased Firestore class, static or lazy', () => {
    const r = tree({
      'src/services/aliased.ts': `
        import { Firestore as Fz } from '@google-cloud/firestore';
        export const a = new Fz({ projectId: 'p' });
        export async function b() {
          const { Firestore: FirestoreClass } = await import('@google-cloud/firestore');
          return new FirestoreClass();
        }
        export async function c() {
          const Fc = (await import('@google-cloud/firestore')).Firestore;
          return new Fc({ databaseId: 'x' });
        }
      `,
    });
    const found = measure(r);
    expect(found.map((v) => v.site.text)).toEqual([
      "new Fz({ projectId: 'p' })",
      'new FirestoreClass()',
    ]);
    expect(regressions({}, found)).toHaveLength(1);
  });

  it("reads main's allowlist, and says when it can't", () => {
    const repo = tree({ 'scripts/ci/list.json': '{"src/a.ts": 2}\n' });
    const git = (...args: string[]): string =>
      execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: 'pipe' });
    git('init', '-q', '-b', 'main');
    expect(allowlistAt(repo, 'main', 'scripts/ci/list.json')).toBe('no-ref');
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'x');
    expect(allowlistAt(repo, 'main', 'scripts/ci/list.json')).toEqual({ 'src/a.ts': 2 });
    expect(allowlistAt(repo, 'main', 'scripts/ci/other.json')).toBe('no-file');
  });

  it("fails closed when main's allowlist is in the tree but unreadable or not JSON", () => {
    const repo = tree({
      'scripts/ci/list.json': '{"src/a.ts": 2}\n',
      'scripts/ci/bad.json': '{"src/a.ts": 2,\n',
    });
    const git = (...args: string[]): string =>
      execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: 'pipe' }).trim();
    git('init', '-q', '-b', 'main');
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'x');
    expect(() => allowlistAt(repo, 'main', 'scripts/ci/bad.json')).toThrow(/not valid JSON/);
    // A missing blob (a partial clone that could not fetch it): the tree still lists the path.
    const blob = git('rev-parse', 'main:scripts/ci/list.json');
    rmSync(join(repo, '.git', 'objects', blob.slice(0, 2), blob.slice(2)));
    expect(() => allowlistAt(repo, 'main', 'scripts/ci/list.json')).toThrow();
    expect(allowlistAt(repo, 'main', 'scripts/ci/other.json')).toBe('no-file');
  });

  it("exits 1 in CI when main's allowlist is listed but can't be read", () => {
    const run = ratchetRun('firestore-database-ratchet.ts', {});
    expect(run.stderr).toContain(
      "❌ Could not read origin/main's allowlist, so the raised-allowlist check cannot run:"
    );
    expect(run.stderr).toContain(
      'stub cannot read origin/main:scripts/ci/firestore-database-allowlist.generated.json'
    );
    expect(run.stdout).not.toContain('Firestore database ratchet:');
    expect(run.status).toBe(1);
  }, 60_000);

  it('does not count a local getFirestore() wrapper that shadows the import', () => {
    const r = tree({
      'scripts/tool.mjs': `
        async function getFirestore() {
          const { getFirestore } = require('firebase-admin/firestore');
          return getFirestore(undefined, process.env.FIRESTORE_DATABASE || '(default)');
        }
        export async function run() {
          return (await getFirestore()).collection('x');
        }
      `,
    });
    expect(measure(r)).toEqual([]);
  });

  it('ignores the two helpers and test files', () => {
    const r = tree({
      'src/utils/firebase-admin-app.ts': VIOLATIONS,
      'src/utils/firestore-utils.ts': VIOLATIONS,
      'src/services/__tests__/store.test.ts': VIOLATIONS,
      'apps/web/src/client.ts': VIOLATIONS,
    });
    expect(measure(r)).toEqual([]);
  });

  it('only lowers the allowlist, and flags an allowlist raised above main', () => {
    const r = tree({ 'src/a.ts': VIOLATIONS });
    const found = measure(r);
    expect(lowered({ 'src/a.ts': 9, 'src/gone.ts': 2 }, found)).toEqual({ 'src/a.ts': 4 });
    expect(countByFile(found)).toEqual({ 'src/a.ts': 4 });
    expect(raised({ 'src/a.ts': 4 }, { 'src/a.ts': 5 })).toHaveLength(1);
    expect(raised({ 'src/a.ts': 4 }, { 'src/a.ts': 3 })).toEqual([]);
  });
});

// The raised-allowlist check reads main's allowlist at this ref.
describe('allowlist ref', () => {
  const PINNED = 'c'.repeat(40);

  it('is origin/main when unset, QUALITY_BASE on a local run, origin/main in GitHub Actions', () => {
    expect(allowlistRef({})).toBe('origin/main');
    expect(allowlistRef({ QUALITY_BASE: ` ${PINNED}\n` })).toBe(PINNED);
    expect(allowlistRef({ QUALITY_BASE: PINNED, GITHUB_ACTIONS: 'true' })).toBe('origin/main');
  });

  it.each([
    ['firestore-database-ratchet.ts', 'scripts/ci/firestore-database-allowlist.generated.json'],
    ['crisis-readers-ratchet.ts', 'scripts/ci/crisis-readers-allowlist.generated.json'],
  ])(
    '%s reads the allowlist at QUALITY_BASE when set, else at origin/main',
    (script, list) => {
      const unset = ratchetRun(script, {});
      expect(unset.stderr).toContain(`stub cannot read origin/main:${list}`);
      expect(unset.status).toBe(1);
      const pinned = ratchetRun(script, { QUALITY_BASE: PINNED });
      expect(pinned.stderr).toContain(`stub cannot read ${PINNED}:${list}`);
      expect(pinned.stderr).not.toContain('origin/main');
      expect(pinned.status).toBe(1);
    },
    120_000
  );
});

describe('firestore-database codemod', () => {
  it('rewrites every banned shape, and a second run changes nothing', async () => {
    const file = 'src/services/new-store.ts';
    const once = await transformFile(file, VIOLATIONS);
    expect(once.outcomes.filter((o) => o.skipped)).toEqual([]);
    expect(once.text).toContain(
      "new Firestore({ projectId: 'p', databaseId: getFirestoreDatabase() })"
    );
    expect(once.text).toContain(
      "import { getAdminFirestore } from '../utils/firebase-admin-app.js';"
    );
    expect(once.text).toContain("import { getFirestoreDatabase } from '../config/environment.js';");
    expect(once.text).toContain("await import('../utils/firebase-admin-app.js')");
    expect(once.text).not.toMatch(/admin\.firestore\(\)|getFirestore\(\)|getFs\(\)/);

    const r = tree({ [file]: once.text });
    expect(measure(r)).toEqual([]);
    const twice = await transformFile(file, once.text);
    expect(twice.text).toBe(once.text);
  });

  it('moves the inline FIRESTORE_DATABASE copy onto getFirestoreDatabase()', async () => {
    const text = `import { Firestore } from '@google-cloud/firestore';\nexport const db = new Firestore({ databaseId: process.env.FIRESTORE_DATABASE || '(default)' });\n`;
    const { text: next } = await transformFile('src/a.ts', text);
    expect(next).toContain('new Firestore({ databaseId: getFirestoreDatabase() })');
  });
});
