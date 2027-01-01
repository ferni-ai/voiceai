/**
 * The two napi bindings (apps/rust-perf, apps/rust-audio) ready in every checkout, without
 * a manual build and without touching a tracked file (#4649 part B).
 *
 * Each binding is keyed by a hash of its crate's sources (Cargo.toml, Cargo.lock, build.rs,
 * src/**). rust-native.yml builds linux-x64-gnu and darwin-arm64 on every push to main that
 * changes a crate, and uploads them to the `native-bindings` release as
 * `<name>.<hash>.<platform>.node` with a `.sha256` beside each. `ensure` puts the binding for
 * this platform next to the crate:
 *   0. a binding tracked in git is never replaced (rust-audio's darwin one, until a filled
 *      release lets a follow-up untrack it);
 *   1. already there, with a stamp for this hash: nothing to do;
 *   2. else this machine's cache, ~/.cache/ferni-native/<name>.<hash>.<platform>.node, which
 *      only ever holds bindings built here: a second worktree copies in a second;
 *   3. else, only with FERNI_FETCH_NATIVE=1 (CI), the release asset for this hash;
 *   4. else, with --build, a local `napi build --no-js` into a scratch dir, copying only the
 *      .node back (napi's index.js and index.d.ts never land on the tracked ones) and into the
 *      cache. Cargo writes to one shared target dir, ~/.cache/ferni-native/target (or
 *      CARGO_TARGET_DIR), never per worktree, and only builds with 10 GiB free there.
 *
 * Trust: the .sha256 sits in the same release as the asset, so it only catches a broken
 * download; it is not provenance. Anyone who can replace a release asset can already push to
 * main, but postinstall still never runs a downloaded binary on a dev machine: locally it
 * builds from source, and only CI opts in to fetching.
 *
 * postinstall runs `ensure --build --skip-in-ci`: CI's own steps run ensure with --require.
 * Without --require it never fails `pnpm install`: no cargo, too little disk, a failed build
 * or any error warns with the command to run and exits 0. `check` exits non-zero if either
 * binding won't load or install changed a tracked file under apps/rust-*.
 *
 *   node --experimental-strip-types scripts/ci/native-bindings.ts ensure [--build] [--require] [--skip-in-ci]
 *   node --experimental-strip-types scripts/ci/native-bindings.ts check
 *   node --experimental-strip-types scripts/ci/native-bindings.ts stage <outDir> <file.node>...
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statfsSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const RELEASE_URL = 'https://github.com/ferni-ai/voiceai/releases/download/native-bindings';
export const CRATES = [
  { dir: 'apps/rust-perf', name: 'ferni-perf' },
  { dir: 'apps/rust-audio', name: 'ferni-audio' },
] as const;
const MIN_BUILD_BYTES = 10 * 1024 ** 3;
const STAMP = '.native-hash';
export const BUILD_CMD =
  'node --experimental-strip-types scripts/ci/native-bindings.ts ensure --build';

type Crate = (typeof CRATES)[number];

export interface Io {
  root: string;
  platform: string | null;
  /** Tracked files under a crate dir, relative to root. */
  tracked: (dir: string) => string[];
  read: (path: string) => Buffer;
  download: (url: string) => Promise<Buffer | null>;
  /** This machine's cache of bindings built here, by asset name. */
  cacheDir: string;
  /** Where cargo writes: one shared dir, gated on free space before a build. */
  targetDir: string;
  /** Builds into outDir; false when no toolchain or the build failed. */
  build: (crateDir: string, outDir: string) => boolean;
  freeBytes: (path: string) => number;
  log: (line: string) => void;
}

/** The napi platform suffix the loaders look for; null where nothing is prebuilt. */
export function platformOf(platform: string, arch: string): string | null {
  if (platform === 'darwin' && arch === 'arm64') return 'darwin-arm64';
  if (platform === 'linux' && arch === 'x64') return 'linux-x64-gnu';
  return null;
}

/** sha256 of the crate's build inputs, path and content, first 16 hex. */
export function crateHash(dir: string, io: Pick<Io, 'tracked' | 'read'>): string {
  const inputs = io
    .tracked(dir)
    .filter((f) => /\/(Cargo\.toml|Cargo\.lock|build\.rs)$|\/src\//.test(f))
    .sort();
  const h = createHash('sha256');
  for (const f of inputs) h.update(f).update('\0').update(io.read(f)).update('\0');
  return h.digest('hex').slice(0, 16);
}

export const assetName = (c: Crate, hash: string, platform: string): string =>
  `${c.name}.${hash}.${platform}.node`;

export const cargoTargetDir = (env: NodeJS.ProcessEnv, cacheDir: string): string =>
  env.CARGO_TARGET_DIR || join(cacheDir, 'target');

/** Write via a temp name and rename, so a concurrent install never reads half a binding. */
function putFile(path: string, bin: Buffer): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, bin);
  renameSync(tmp, path);
}

/** kept: a binding from an older or unknown hash stays, since nothing newer could be had. */
type Outcome =
  'tracked' | 'present' | 'cached' | 'downloaded' | 'built' | 'kept' | 'missing' | 'skipped';

/** The release asset for this hash, or null when absent or its sha256 doesn't match. */
async function fetchAsset(
  c: Crate,
  io: Io,
  hash: string,
  platform: string
): Promise<Buffer | null> {
  const url = `${RELEASE_URL}/${assetName(c, hash, platform)}`;
  const [bin, sum] = await Promise.all([io.download(url), io.download(`${url}.sha256`)]);
  if (bin && sum && createHash('sha256').update(bin).digest('hex') === sum.toString().trim()) {
    return bin;
  }
  return null;
}

export async function ensureOne(
  c: Crate,
  io: Io,
  opts: { build: boolean; fetch: boolean }
): Promise<Outcome> {
  const dir = join(io.root, c.dir);
  if (!existsSync(join(dir, 'Cargo.toml')) || !io.platform) return 'skipped';
  const file = `${c.name}.${io.platform}.node`;
  if (io.tracked(c.dir).includes(`${c.dir}/${file}`)) return 'tracked';
  const hash = crateHash(c.dir, io);
  const target = join(dir, file);
  const stamp = join(dir, STAMP);
  if (existsSync(target) && existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === hash) {
    return 'present';
  }
  const fallback: Outcome = existsSync(target) ? 'kept' : 'missing';
  const cached = join(io.cacheDir, assetName(c, hash, io.platform));
  if (existsSync(cached)) {
    putFile(target, readFileSync(cached));
    writeFileSync(stamp, `${hash}\n`);
    return 'cached';
  }
  const bin = opts.fetch ? await fetchAsset(c, io, hash, io.platform) : null;
  if (bin) {
    writeFileSync(target, bin);
    writeFileSync(stamp, `${hash}\n`);
    return 'downloaded';
  }
  if (!opts.build) return fallback;
  if (io.freeBytes(io.targetDir) < MIN_BUILD_BYTES) {
    io.log(`${c.name}: under 10 GiB free at ${io.targetDir}, not building`);
    return fallback;
  }
  const out = mkdtempSync(join(tmpdir(), `${c.name}-`));
  try {
    if (!io.build(dir, out)) return fallback;
    const built = readFileSync(join(out, file));
    putFile(cached, built);
    putFile(target, built);
    writeFileSync(stamp, `${hash}\n`);
    return 'built';
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

/**
 * rust-native.yml's publish step: copies each built `<name>.<platform>.node` in `files` to
 * outDir as its release asset name for the current source hash, with a `.sha256` beside it.
 */
export function stage(
  files: readonly string[],
  outDir: string,
  io: Pick<Io, 'tracked' | 'read'>
): string[] {
  return files.map((file) => {
    const m = /([a-z-]+)\.([a-z0-9-]+)\.node$/.exec(file);
    const crate = CRATES.find((c) => c.name === m?.[1]);
    if (!m || !crate) throw new Error(`not a binding: ${file}`);
    const name = assetName(crate, crateHash(crate.dir, io), m[2]);
    const bin = readFileSync(file);
    writeFileSync(join(outDir, name), bin);
    writeFileSync(
      join(outDir, `${name}.sha256`),
      `${createHash('sha256').update(bin).digest('hex')}\n`
    );
    return name;
  });
}

/**
 * ensure for both crates. Without `require` (postinstall) it never fails: a miss or any error
 * warns with the command to run and returns 0.
 */
export async function ensureAll(
  io: Io,
  opts: { build: boolean; fetch: boolean; require: boolean }
): Promise<number> {
  try {
    const results = await Promise.all(
      CRATES.map(async (c) => [c.name, await ensureOne(c, io, opts)] as const)
    );
    for (const [name, outcome] of results) io.log(`${name}: ${outcome}`);
    if (!results.some(([, o]) => o === 'missing')) return 0;
    io.log(
      `a binding is missing (no cargo, under 10 GiB free, or the build failed); the memory suites need it. Build it with: ${BUILD_CMD}`
    );
  } catch (e) {
    io.log(
      `could not prepare the native bindings (${(e as Error).message}). Build them with: ${BUILD_CMD}`
    );
  }
  return opts.require ? 1 : 0;
}

/** Tracked files under apps/rust-* that differ from HEAD. */
export function changedTracked(root: string): string[] {
  const dirs = CRATES.map((c) => c.dir);
  const out = execFileSync(
    'git',
    ['status', '--porcelain', '--untracked-files=no', '--', ...dirs],
    { cwd: root, encoding: 'utf8' }
  );
  return out.split('\n').filter(Boolean);
}

type Run = (
  cmd: string,
  args: string[],
  opts: { cwd: string; stdio: 'inherit'; env: NodeJS.ProcessEnv }
) => unknown;

/** `napi build` for one crate into outDir, cargo writing to the shared targetDir. */
export function napiBuild(
  crateDir: string,
  outDir: string,
  targetDir: string,
  run: Run = (cmd, args, opts) => execFileSync(cmd, args, opts)
): boolean {
  try {
    run(
      join(crateDir, 'node_modules', '.bin', 'napi'),
      ['build', '--platform', '--no-js', '--output-dir', outDir, '--dts', 'index.d.ts'],
      { cwd: crateDir, stdio: 'inherit', env: { ...process.env, CARGO_TARGET_DIR: targetDir } }
    );
    return true;
  } catch {
    return false; // no cargo, or the build failed: the caller falls back and warns
  }
}

function realIo(root: string): Io {
  const cacheDir = join(homedir(), '.cache', 'ferni-native');
  const targetDir = cargoTargetDir(process.env, cacheDir);
  return {
    root,
    cacheDir,
    targetDir,
    platform: platformOf(process.platform, process.arch),
    tracked: (dir) =>
      execFileSync('git', ['ls-files', '--', dir], {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 1 << 28,
      })
        .split('\n')
        .filter(Boolean),
    read: (p) => readFileSync(join(root, p)),
    download: async (url) => {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
        return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
      } catch {
        return null;
      }
    },
    build: (crateDir, outDir) => napiBuild(crateDir, outDir, targetDir),
    freeBytes: (p) => {
      let at = p; // the nearest existing dir: the target dir may not exist yet
      while (!existsSync(at) && dirname(at) !== at) at = dirname(at);
      const s = statfsSync(at);
      return s.bavail * s.bsize;
    },
    log: (line) => console.log(`native-bindings: ${line}`),
  };
}

async function main(): Promise<void> {
  const [cmd, ...flags] = process.argv.slice(2);
  const root = process.cwd();
  if (process.env.FERNI_NATIVE_BINDINGS === 'skip') return;
  if (cmd === 'ensure') {
    if (flags.includes('--skip-in-ci') && process.env.CI) return;
    const code = await ensureAll(realIo(root), {
      build: flags.includes('--build'),
      fetch: process.env.FERNI_FETCH_NATIVE === '1',
      require: flags.includes('--require'),
    });
    if (code) process.exit(code);
    return;
  }
  if (cmd === 'check') {
    const changed = changedTracked(root);
    if (changed.length) {
      console.error(`native-bindings: install changed tracked files:\n${changed.join('\n')}`);
      process.exit(1);
    }
    const load = createRequire(join(root, 'package.json'));
    for (const c of CRATES) load(`./${c.dir}`);
    console.log('native-bindings: both bindings load, no tracked file changed');
    return;
  }
  if (cmd === 'stage') {
    const [outDir, ...files] = flags;
    for (const name of stage(files, outDir, realIo(root))) console.log(name);
    return;
  }
  console.error(
    'usage: native-bindings.ts ensure [--build] [--require] [--skip-in-ci] | check | stage <out> <file.node>...'
  );
  process.exit(2);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
