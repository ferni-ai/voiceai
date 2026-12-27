#!/usr/bin/env node
// Which release sweep a candidate needs (run-nightly.sh NIGHTLY_RELEASE_BASE):
//   release  lanes/release, 20 calls: the default
//   full     lanes a + b, ~60 calls: the candidate changed a voice path (VOICE below) or a
//            crisis-lane path (scripts/ci/autonomy-policy.json lanes.crisis.paths)
// A release sweep ran the full ~60 calls before every prod deploy until 2026-12-27. Most releases
// change neither, and 20 calls still cover every gate, the missed-crisis check and release-check's
// 10-scenario minimum for its paired metrics.
//
// usage: release-scope.mjs <baseline-sha> [<candidate>]   (candidate defaults to HEAD)
// Prints `release` or `full` on stdout, the reason on stderr. Fails closed: when git can't
// diff the two (unknown sha, shallow clone) it prints `full`, a bigger sweep, never a smaller one.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** What Ferni hears and says, and how a turn is taken: audio, speech, the model providers, the
 *  voice agent and its turn processors, and the agent image and its patched dependencies. */
export const VOICE = [
  'src/agents/voice-agent/**',
  'src/agents/voice-agent-entry/**',
  'src/agents/model-provider/**',
  'src/agents/processors/**',
  'src/agents/realtime/**',
  'src/audio/**',
  'src/speech/**',
  'src/ssml/**',
  'src/services/tts/**',
  'src/services/voice/**',
  'docker/Dockerfile.agent',
  'patches/**',
];

/** Tests and notes, which no sweep call runs. */
const TEST_FILE = /(^|\/)__tests__\/|\.(test|spec)\.[cm]?[jt]sx?$|\.md$/;

const POLICY = new URL('../../ci/autonomy-policy.json', import.meta.url);

/** A policy glob as a regex, the way scripts/ci/autonomy-lanes.ts globPattern reads it. */
function globRegExp(glob) {
  const body = glob
    .split(/(\*\*\/|\*\*|\*|\?)/)
    .map((part) => {
      if (part === '**/') return '(.*/)?';
      if (part === '**') return '.*';
      if (part === '*') return '[^/]*';
      if (part === '?') return '[^/]';
      return part.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    })
    .join('');
  return new RegExp(`^${body}$`);
}

/** In at least one positive glob and no `!` glob (autonomy-lanes.ts inPaths). */
export function inPaths(path, globs) {
  const hit = (g) => globRegExp(g).test(path);
  return (
    !globs.some((g) => g.startsWith('!') && hit(g.slice(1))) &&
    globs.some((g) => !g.startsWith('!') && hit(g))
  );
}

/** The crisis lane's paths. Missing or empty would make every release `release`, so it throws. */
export function crisisPaths(policy = JSON.parse(readFileSync(POLICY, 'utf8'))) {
  const paths = policy?.lanes?.crisis?.paths;
  if (!Array.isArray(paths) || !paths.length)
    throw new Error(`no lanes.crisis.paths in ${POLICY.pathname}`);
  return paths;
}

/** `full` with the files that force it, or `release` when no changed file is voice or crisis. */
export function releaseScope(changed, crisis = crisisPaths()) {
  // Tests and notes change no call: a release whose only voice or crisis change is one stays `release`.
  const files = changed.filter((f) => !TEST_FILE.test(f));
  const voice = files.filter((f) => inPaths(f, VOICE));
  const risk = files.filter((f) => inPaths(f, crisis));
  if (!voice.length && !risk.length)
    return { scope: 'release', why: `${files.length} changed files, none voice or crisis` };
  const name = (list, kind) =>
    list.length
      ? [`${list.length} ${kind} (${list.slice(0, 3).join(', ')}${list.length > 3 ? ', ...' : ''})`]
      : [];
  return { scope: 'full', why: [...name(voice, 'voice'), ...name(risk, 'crisis')].join('; ') };
}

function main(argv) {
  const [base, candidate = 'HEAD'] = argv;
  if (!/^[0-9a-f]{7,40}$/i.test(base ?? ''))
    throw new Error('usage: release-scope.mjs <baseline-sha> [<candidate>]');
  // A rollback or a side branch shares history with prod, so base...candidate shows only the
  // candidate's own commits (often none) and would shrink the sweep: run it in full instead.
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', base, candidate], { stdio: 'ignore' });
  } catch (e) {
    if (e.status === 1)
      return { scope: 'full', why: `${candidate} does not descend from ${base} (a rollback or a side branch)` };
  }
  let files;
  try {
    files = execFileSync('git', ['diff', '--no-renames', '--name-only', `${base}...${candidate}`], {
      encoding: 'utf8',
    })
      .split('\n')
      .filter(Boolean);
  } catch (e) {
    return {
      scope: 'full',
      why: `git could not diff ${base}...${candidate}, so the full sweep (${String(e.message).split('\n')[0]})`,
    };
  }
  return releaseScope(files);
}

// Real paths: a symlinked argv[1] would skip main() and print nothing (as release-check.mjs).
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    const { scope, why } = main(process.argv.slice(2));
    console.error(`release-scope: ${scope}: ${why}`);
    console.log(scope);
  } catch (e) {
    console.error(`release-scope: ${e.message}`);
    process.exit(2);
  }
}
