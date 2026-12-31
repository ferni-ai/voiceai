/**
 * scripts/ci/native-bindings.ts (#4649 part B): bindings keyed by the crate's source hash,
 * fetched from the release and checked against their sha256, built only into a scratch dir
 * so no tracked file changes, a machine-wide cache of locally built ones and one shared
 * cargo target dir, postinstall that never fails install, and a check that fails when
 * install changed a tracked file.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BUILD_CMD,
  CRATES,
  RELEASE_URL,
  assetName,
  cargoTargetDir,
  changedTracked,
  crateHash,
  ensureAll,
  ensureOne,
  napiBuild,
  platformOf,
  stage,
  type Io,
} from '../native-bindings.js';

const PERF = CRATES[0];
const AUDIO = CRATES[1];
const GiB = 1024 ** 3;
const roots: string[] = [];

/** A checkout with both crates' sources, a tracked index.d.ts, and git. */
function checkout(): string {
  const root = mkdtempSync(join(tmpdir(), 'native-bindings-'));
  roots.push(root);
  for (const c of CRATES) {
    for (const [f, body] of [
      ['Cargo.toml', `[package]\nname="${c.name}"\n`],
      ['Cargo.lock', 'v1\n'],
      ['src/lib.rs', 'fn a() {}\n'],
      ['index.d.ts', 'export {}\n'],
      ['index.js', 'module.exports = {}\n'],
    ]) {
      mkdirSync(dirname(join(root, c.dir, f)), { recursive: true });
      writeFileSync(join(root, c.dir, f), body);
    }
  }
  const git = (...a: string[]) => execFileSync('git', a, { cwd: root, stdio: 'ignore' });
  git('init', '-q');
  git('-c', 'user.email=t@example.com', '-c', 'user.name=t', 'add', '.');
  git('-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-qm', 'init');
  return root;
}

/** One cache per test, shared by every checkout in it, like ~/.cache/ferni-native. */
let cache = '';
function sharedCache(): string {
  if (!cache) {
    cache = mkdtempSync(join(tmpdir(), 'native-cache-'));
    roots.push(cache);
  }
  return cache;
}

function io(root: string, over: Partial<Io> = {}): Io {
  return {
    root,
    cacheDir: sharedCache(),
    targetDir: join(sharedCache(), 'target'),
    platform: 'darwin-arm64',
    tracked: (dir) =>
      execFileSync('git', ['ls-files', '--', dir], {
        maxBuffer: 1 << 28,
        cwd: root,
        encoding: 'utf8',
      })
        .split('\n')
        .filter(Boolean),
    read: (p) => readFileSync(join(root, p)),
    download: vi.fn(async () => null),
    build: vi.fn(() => false),
    freeBytes: () => 50 * GiB,
    log: () => undefined,
    ...over,
  };
}

const BIN = Buffer.from('a binding');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const target = (root: string, c: (typeof CRATES)[number] = PERF) =>
  join(root, c.dir, `${c.name}.darwin-arm64.node`);
/** A release that has this binding at this hash, with `sum` as its .sha256. */
const release = (root: string, sum = sha(BIN)) =>
  vi.fn(async (url: string) => {
    const name = assetName(PERF, crateHash(PERF.dir, io(root)), 'darwin-arm64');
    if (url === `${RELEASE_URL}/${name}`) return BIN;
    if (url === `${RELEASE_URL}/${name}.sha256`) return Buffer.from(`${sum}\n`);
    return null;
  });

afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
  cache = '';
});

/** A build that writes the binding plus napi's regenerated loaders into its out dir. */
const building = () =>
  vi.fn((_crate: string, out: string) => {
    writeFileSync(join(out, `${PERF.name}.darwin-arm64.node`), BIN);
    writeFileSync(join(out, 'index.d.ts'), 'export declare const regenerated: 1\n');
    writeFileSync(join(out, 'index.js'), '// regenerated\n');
    return true;
  });
const cached = (root: string) =>
  join(sharedCache(), assetName(PERF, crateHash(PERF.dir, io(root)), 'darwin-arm64'));

describe('platformOf', () => {
  it('names the two prebuilt platforms the way the napi loaders do, and nothing else', () => {
    expect(platformOf('darwin', 'arm64')).toBe('darwin-arm64');
    expect(platformOf('linux', 'x64')).toBe('linux-x64-gnu');
    expect(platformOf('darwin', 'x64')).toBeNull();
    expect(platformOf('win32', 'x64')).toBeNull();
  });
});

describe('crateHash', () => {
  it('changes with a source file and not with the bindings, loaders or docs', () => {
    const root = checkout();
    const before = crateHash(PERF.dir, io(root));
    expect(before).toMatch(/^[0-9a-f]{16}$/);
    writeFileSync(join(root, PERF.dir, 'index.d.ts'), 'export const x = 1\n');
    writeFileSync(join(root, PERF.dir, 'index.js'), '// regenerated\n');
    expect(crateHash(PERF.dir, io(root))).toBe(before);
    writeFileSync(join(root, PERF.dir, 'src/lib.rs'), 'fn b() {}\n');
    expect(crateHash(PERF.dir, io(root))).not.toBe(before);
  });

  it('is per crate', () => {
    const root = checkout();
    expect(crateHash(PERF.dir, io(root))).not.toBe(crateHash(AUDIO.dir, io(root)));
  });
});

describe('ensureOne', () => {
  it('downloads the binding for this hash, checked against its sha256, and stamps it', async () => {
    const root = checkout();
    const download = release(root);
    expect(await ensureOne(PERF, io(root, { download }), { build: false, fetch: true })).toBe(
      'downloaded'
    );
    expect(readFileSync(target(root))).toEqual(BIN);
    expect(await ensureOne(PERF, io(root, { download }), { build: false, fetch: true })).toBe(
      'present'
    );
    expect(download).toHaveBeenCalledTimes(2); // the second run asked nothing
  });

  it('a stamp for an older hash fetches again', async () => {
    const root = checkout();
    writeFileSync(target(root), 'old');
    writeFileSync(join(root, PERF.dir, '.native-hash'), 'feedfacefeedface\n');
    expect(
      await ensureOne(PERF, io(root, { download: release(root) }), { build: false, fetch: true })
    ).toBe('downloaded');
  });

  it('a binding whose sha256 does not match is never written', async () => {
    const root = checkout();
    const download = release(root, sha(Buffer.from('something else')));
    expect(await ensureOne(PERF, io(root, { download }), { build: false, fetch: true })).toBe(
      'missing'
    );
    expect(existsSync(target(root))).toBe(false);
  });

  it('a miss with --build builds in a scratch dir: only the .node lands, the tracked loaders stay', async () => {
    const root = checkout();
    const build = building();
    expect(await ensureOne(PERF, io(root, { build }), { build: true, fetch: true })).toBe('built');
    expect(readFileSync(target(root))).toEqual(BIN);
    expect(relative(join(root, PERF.dir), build.mock.calls[0][1]).startsWith('..')).toBe(true);
    expect(changedTracked(root)).toEqual([]);
  });

  it('an unstamped binding already there is kept when nothing newer can be had', async () => {
    const root = checkout();
    writeFileSync(target(root), 'from an older checkout');
    expect(await ensureOne(PERF, io(root), { build: false, fetch: true })).toBe('kept');
    expect(readFileSync(target(root), 'utf8')).toBe('from an older checkout');
  });

  it('without fetch (every dev machine) nothing is downloaded: a miss builds from source', async () => {
    const root = checkout();
    const download = release(root);
    const build = vi.fn((_crate: string, out: string) => {
      writeFileSync(join(out, `${PERF.name}.darwin-arm64.node`), BIN);
      return true;
    });
    expect(
      await ensureOne(PERF, io(root, { download, build }), { build: true, fetch: false })
    ).toBe('built');
    expect(download).not.toHaveBeenCalled();
  });

  it('a binding tracked in git is never replaced, fetched or built over', async () => {
    const root = checkout();
    writeFileSync(target(root, AUDIO), 'committed');
    execFileSync('git', ['add', '-f', relative(root, target(root, AUDIO))], { cwd: root });
    const download = release(root);
    const build = vi.fn(() => true);
    expect(
      await ensureOne(AUDIO, io(root, { download, build }), { build: true, fetch: true })
    ).toBe('tracked');
    expect(download).not.toHaveBeenCalled();
    expect(build).not.toHaveBeenCalled();
    expect(readFileSync(target(root, AUDIO), 'utf8')).toBe('committed');
  });

  it('a miss without --build does not build', async () => {
    const root = checkout();
    const build = vi.fn(() => true);
    expect(await ensureOne(PERF, io(root, { build }), { build: false, fetch: true })).toBe(
      'missing'
    );
    expect(build).not.toHaveBeenCalled();
  });

  it('the free-space gate reads the shared target dir, where cargo writes', async () => {
    const root = checkout();
    const target = '/elsewhere/target';
    const freeBytes = vi.fn((p: string) => (p === target ? 50 * GiB : 1 * GiB));
    const build = vi.fn(() => false);
    await ensureOne(PERF, io(root, { build, freeBytes, targetDir: target }), {
      build: true,
      fetch: true,
    });
    expect(freeBytes).toHaveBeenCalledWith(target);
    expect(build).toHaveBeenCalled();
  });

  it('under 10 GiB free where cargo writes, no build starts', async () => {
    const root = checkout();
    const build = vi.fn(() => true);
    const low = io(root, { build, freeBytes: () => 9 * GiB });
    expect(await ensureOne(PERF, low, { build: true, fetch: true })).toBe('missing');
    expect(build).not.toHaveBeenCalled();
  });

  it('skips a checkout without the crate sources (Docker stages) or a platform with no prebuilt', async () => {
    const root = checkout();
    rmSync(join(root, PERF.dir, 'Cargo.toml'));
    const download = vi.fn(async () => null);
    expect(await ensureOne(PERF, io(root, { download }), { build: true, fetch: true })).toBe(
      'skipped'
    );
    expect(
      await ensureOne(AUDIO, io(root, { download, platform: null }), { build: true, fetch: true })
    ).toBe('skipped');
    expect(download).not.toHaveBeenCalled();
  });
});

describe('the local cache of bindings built on this machine', () => {
  it('a cached binding for this hash is copied in: no download, no build', async () => {
    const root = checkout();
    mkdirSync(sharedCache(), { recursive: true });
    writeFileSync(cached(root), BIN);
    writeFileSync(join(sharedCache(), assetName(PERF, 'feedfacefeedface', 'darwin-arm64')), 'old');
    const download = release(root);
    const build = vi.fn(() => true);
    const opts = { build: true, fetch: true };
    expect(await ensureOne(PERF, io(root, { download, build }), opts)).toBe('cached');
    expect(readFileSync(target(root))).toEqual(BIN);
    expect(download).not.toHaveBeenCalled();
    expect(build).not.toHaveBeenCalled();
    expect(await ensureOne(PERF, io(root, { download, build }), opts)).toBe('present');
  });

  it('the first checkout builds once and fills the cache; the next one copies it in', async () => {
    const first = checkout();
    const build = building();
    const opts = { build: true, fetch: false };
    expect(await ensureOne(PERF, io(first, { build }), opts)).toBe('built');
    expect(readFileSync(cached(first))).toEqual(BIN);
    const second = checkout();
    expect(await ensureOne(PERF, io(second, { build }), opts)).toBe('cached');
    expect(readFileSync(target(second))).toEqual(BIN);
    expect(build).toHaveBeenCalledTimes(1);
  });

  it('a downloaded binding is not put in the cache: it only holds bytes built here', async () => {
    const root = checkout();
    const download = release(root);
    expect(await ensureOne(PERF, io(root, { download }), { build: false, fetch: true })).toBe(
      'downloaded'
    );
    expect(existsSync(cached(root))).toBe(false);
  });

  it('cargo writes to one shared target dir: CARGO_TARGET_DIR, else <cache>/target', () => {
    expect(cargoTargetDir({}, '/c')).toBe('/c/target');
    expect(cargoTargetDir({ CARGO_TARGET_DIR: '/t' }, '/c')).toBe('/t');
    const run = vi.fn();
    expect(napiBuild('/repo/apps/rust-perf', '/scratch', '/c/target', run)).toBe(true);
    const [cmd, args, opts] = run.mock.calls[0];
    expect(cmd).toBe('/repo/apps/rust-perf/node_modules/.bin/napi');
    expect(args).toEqual(expect.arrayContaining(['--output-dir', '/scratch']));
    expect(opts).toMatchObject({
      cwd: '/repo/apps/rust-perf',
      env: { CARGO_TARGET_DIR: '/c/target' },
    });
  });
});

describe('ensureAll: postinstall never fails install', () => {
  const opts = (require: boolean) => ({ build: true, fetch: false, require });
  const noCargo = () =>
    napiBuild('/nowhere', '/scratch', '/t', () => {
      throw new Error('spawn cargo ENOENT');
    });

  it.each([
    ['no cargo', { build: noCargo }],
    ['under 10 GiB free', { freeBytes: () => 1 * GiB }],
    ['a failed build', { build: () => false }],
    [
      'an error',
      {
        tracked: () => {
          throw new Error('git broke');
        },
      },
    ],
  ])('%s: warns with the command to run and exits 0; --require exits 1', async (_why, over) => {
    const root = checkout();
    const lines: string[] = [];
    const log = (l: string) => void lines.push(l);
    expect(await ensureAll(io(root, { ...over, log }), opts(false))).toBe(0);
    expect(lines.join('\n')).toContain(BUILD_CMD);
    expect(await ensureAll(io(checkout(), over), opts(true))).toBe(1);
  });

  it('exits 0 with no warning when both bindings are ready', async () => {
    const root = checkout();
    const lines: string[] = [];
    const build = vi.fn((_crate: string, out: string) => {
      for (const c of CRATES) writeFileSync(join(out, `${c.name}.darwin-arm64.node`), BIN);
      return true;
    });
    const ready = io(root, { build, log: (l) => void lines.push(l) });
    expect(await ensureAll(ready, opts(true))).toBe(0);
    expect(lines.join('\n')).not.toContain(BUILD_CMD);
  });
});

describe('stage', () => {
  it('names each built binding for its crate source hash, with its sha256 beside it', () => {
    const root = checkout();
    const built = join(root, 'built');
    const out = join(root, 'out');
    mkdirSync(built);
    mkdirSync(out);
    writeFileSync(join(built, 'ferni-audio.linux-x64-gnu.node'), BIN);
    const [name] = stage([join(built, 'ferni-audio.linux-x64-gnu.node')], out, io(root));
    expect(name).toBe(`ferni-audio.${crateHash(AUDIO.dir, io(root))}.linux-x64-gnu.node`);
    expect(readFileSync(join(out, name))).toEqual(BIN);
    expect(readFileSync(join(out, `${name}.sha256`), 'utf8').trim()).toBe(sha(BIN));
    expect(() => stage([join(built, 'other.node')], out, io(root))).toThrow('not a binding');
  });
});

describe('changedTracked', () => {
  it('lists a tracked file install changed, and ignores an untracked binding', () => {
    const root = checkout();
    writeFileSync(target(root, AUDIO), BIN);
    expect(changedTracked(root)).toEqual([]);
    writeFileSync(join(root, AUDIO.dir, 'index.d.ts'), 'export declare const regenerated: 1\n');
    expect(changedTracked(root)).toEqual([` M ${AUDIO.dir}/index.d.ts`]);
  });
});
