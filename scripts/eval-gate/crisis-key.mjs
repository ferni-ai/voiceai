#!/usr/bin/env node
/**
 * The crisis suite's inputs key, for eval-gate.yml: a run reuses an earlier crisis
 * result only when this key matches, that is, when every file the suite can read
 * is byte-for-byte the same. Any change to one of them measures fresh.
 *
 * The files: the import closure of scripts/eval-gate/model.ts (every suite's
 * code, the classifier, its prompt, model choice and cases), plus every tracked
 * file suites.mjs ties to the crisis suite or to all suites (the gate, the
 * workflow that sets the job's env, the lockfile and manifests that pick the SDK).
 * The path list also covers data read with fs, which no import closure shows.
 *
 *   node scripts/eval-gate/crisis-key.mjs   prints the key (hex sha256)
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { EVERY_SUITE, SUITE_PATHS } from './suites.mjs';

/** Bump to retire every stored result, e.g. when a result holds something new. */
export const KEY_VERSION = 'crisis-result-v1';

/** Files model.ts imports, repo-relative (installed packages excluded: the lockfile stands for them). */
export async function importClosure(root, entry = 'scripts/eval-gate/model.ts') {
  const { metafile } = await build({
    absWorkingDir: root,
    entryPoints: [entry],
    bundle: true,
    write: false,
    metafile: true,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    logLevel: 'silent',
  });
  return Object.keys(metafile.inputs).filter((f) => !f.includes(':'));
}

/** Tracked files that suites.mjs says can move the crisis suite. */
export function trackedInputs(root) {
  const patterns = [...EVERY_SUITE, ...SUITE_PATHS.crisis_classifier];
  return execFileSync('git', ['ls-files', '-z'], {
    maxBuffer: 1 << 28,
    cwd: root,
    encoding: 'utf8',
  })
    .split('\0')
    .filter((f) => f && patterns.some((re) => re.test(f)));
}

/** sha256 over each file's path and content hash, in path order. A missing file throws. */
export function inputKey(root, files) {
  const key = createHash('sha256').update(`${KEY_VERSION}\n`);
  for (const f of [...new Set(files)].sort()) {
    const content = createHash('sha256')
      .update(readFileSync(join(root, f)))
      .digest('hex');
    key.update(`${f}\0${content}\n`);
  }
  return key.digest('hex');
}

export async function crisisInputKey(root) {
  return inputKey(root, [...(await importClosure(root)), ...trackedInputs(root)]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(await crisisInputKey(fileURLToPath(new URL('../..', import.meta.url))));
}
