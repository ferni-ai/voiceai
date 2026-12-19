#!/usr/bin/env node
// Score transcripts of real calls between two people with the judge that scores
// Ferni's calls, to check the judge's bars (humanLikelihood 0.7, dimension mean 4)
// against people: if real friends score 0.5, a 0.7 bar measures the judge, not Ferni.
//
// usage: human-calls.mjs --consented <list> --friend <name> [--out <dir>] [--as <persona>] <file>...
//          writes <dir>/<id>.json (turn counts, lengths) and <id>.judge[.<provider>].json (scores)
//        human-calls.mjs --baseline <dir>   means over the saved verdicts of the one judge in
//          JUDGE_PROVIDERS, for judge.mjs --summary --baseline
//
// These are real people's calls, so: every transcript's file name (with or without its
// extension) must be a line of the --consented list, with no default, or the whole run is
// refused before anything is read or written. The words go to the judge in memory only;
// saved files hold counts, lengths and scores (the judge's quotes are dropped, its listed
// claims kept as counts) under a salted hash of the file name. --out (default
// <tmpdir>/voiceai-human-calls) is refused inside a git checkout. Errors are generic, so
// the --friend name and file names never reach the console.
//
// One turn per line, "Speaker: words"; other lines, and annotations like "Note: ...",
// continue the turn above. --friend is judged under the persona name (--as, default
// ferni), so the judge sees the prompt Ferni's calls get; everyone else is the caller.

import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as judge from './judge.mjs';
import { hashSeed, shuffled } from './judge-stats.mjs';

// A turn every second: the judge reads only the order (turnsOf), never the timing.
const TURN_MS = 1000;
const SPEAKER = /^\s*([^:\n]{1,40}):\s*(.*)$/;
// Whole-label match (never a substring): "Note: she laughed" annotates the turn above.
const ANNOTATION = /^(?:note|notes|nb|n\.b\.|ps|p\.s\.|edit|update|aside|context|translation)$/i;
export const DEFAULT_OUT = join(tmpdir(), 'voiceai-human-calls');

/** An error whose message is safe to print: it never holds a name, a path or call words. */
export class HumanCallsError extends Error {
  constructor(message, code = 1) {
    super(message);
    this.exitCode = code;
  }
}

/** The run the judge reads: events in order, the judged speaker as 'agent'. Kept in memory only. */
export function runOf(text, { friend, persona = 'ferni' }) {
  const key = friend.trim().toLowerCase();
  const events = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = SPEAKER.exec(line);
    if (m && !ANNOTATION.test(m[1].trim())) {
      const words = m[2].trim();
      if (words)
        events.push({ who: m[1].trim().toLowerCase() === key ? 'agent' : 'user', text: words });
    } else if (events.length) {
      events[events.length - 1].text += ` ${line.trim()}`;
    }
  }
  if (!events.some((e) => e.who === 'agent'))
    throw new HumanCallsError('no line from the judged speaker');
  if (!events.some((e) => e.who === 'user')) throw new HumanCallsError('no line from anyone else');
  const timed = events.map((e, i) => ({ ...e, t: (i + 1) * TURN_MS }));
  const firstCaller = timed.find((e) => e.who === 'user');
  return {
    events: timed,
    userSpeech: [[firstCaller.t, firstCaller.t + TURN_MS]],
    meta: { persona, human: true },
  };
}

const mean = (xs) =>
  xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 1000) / 1000 : null;
const save = (f, x) => writeFileSync(f, `${JSON.stringify(x, null, 2)}\n`, { mode: 0o600 });
const wordCount = (text) => (text.match(/[A-Za-z0-9']+/g) ?? []).length;

/** What is saved of a call: its shape, never its words. */
export function structureOf(run) {
  const by = (who) => run.events.filter((e) => e.who === who);
  return {
    turns: run.events.length,
    agentTurns: by('agent').length,
    callerTurns: by('user').length,
    wordsPerAgentTurn: mean(by('agent').map((e) => wordCount(e.text))),
    wordsPerCallerTurn: mean(by('user').map((e) => wordCount(e.text))),
  };
}

/** A verdict without anything quoted from the call: scores and counts only. */
export function strippedVerdict(samples) {
  const v = judge.combine(samples);
  return {
    scores: v.scores,
    humanLikelihood: v.humanLikelihood,
    aiDisclosure: v.aiDisclosure,
    candorTurns: v.candorTurns,
    checks: v.checks,
    inventedHistoryCount: v.inventedHistory.length,
    reAskedCount: v.reAsked.length,
  };
}

/** The mean of each dimension and of humanLikelihood over these verdicts. */
export function baselineOf(verdicts) {
  const out = {};
  for (const dim of Object.keys(judge.DIMENSIONS)) {
    out[dim] = mean(verdicts.map((v) => v.scores?.[dim]).filter((x) => typeof x === 'number'));
  }
  out.humanLikelihood = mean(
    verdicts.map((v) => v.humanLikelihood).filter((x) => typeof x === 'number')
  );
  out.calls = verdicts.length;
  return out;
}

/** The consent list: one transcript name per line; blank lines and '#' comments skipped. */
export function consentListOf(path) {
  if (!path) throw new HumanCallsError('refused: no --consented list given', 3);
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new HumanCallsError('refused: the --consented list could not be read', 3);
  }
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const names = new Set(lines.filter((l) => l && !l.startsWith('#')));
  if (!names.size) throw new HumanCallsError('refused: the --consented list is empty', 3);
  return names;
}

/** True when the transcript's file name, with or without its extension, is on the list. */
export const isConsented = (file, names) =>
  names.has(basename(file)) || names.has(basename(file).replace(/\.\w+$/, ''));

// realpath of the nearest existing ancestor, plus the rest: a symlink can't smuggle --out in.
function realish(p) {
  const abs = resolve(p);
  let head = abs;
  while (!existsSync(head) && dirname(head) !== head) head = dirname(head);
  return join(realpathSync(head), relative(head, abs));
}

function gitTop(cwd) {
  try {
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return top ? realpathSync(top) : null;
  } catch {
    return null;
  }
}

/** The checkouts output must stay out of: this script's repo, and the one the caller is in. */
export function repoRoots(cwd = process.cwd()) {
  const here = dirname(fileURLToPath(import.meta.url));
  const roots = [gitTop(here) ?? realpathSync(resolve(here, '../..')), gitTop(cwd)];
  return [...new Set(roots.filter(Boolean))];
}

/** --out resolved, or a refusal when it lands inside any of `roots`. */
export function outDirOf(out = DEFAULT_OUT, roots = repoRoots()) {
  const dir = realish(out);
  for (const root of roots) {
    const rel = relative(root, dir);
    if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel)))
      throw new HumanCallsError('refused: --out is inside a git checkout', 4);
  }
  return dir;
}

/** A per-folder salt, so the saved name can't be looked up from the transcript's name. */
function saltOf(dir) {
  const f = join(dir, '.salt');
  if (!existsSync(f)) writeFileSync(f, randomBytes(16).toString('hex'), { mode: 0o600 });
  return readFileSync(f, 'utf8').trim();
}

export const idOf = (file, salt) =>
  createHash('sha256')
    .update(`${salt}:${basename(file)}`)
    .digest('hex')
    .slice(0, 16);

/** Judge one call in memory with each provider; returns the stripped verdict per provider. */
export async function judgeCall(run, id, { providers, k, project, persona }) {
  const out = {};
  for (const provider of providers) {
    const ctx = { model: judge.PROVIDERS[provider].model(process.env), project };
    const samples = [];
    for (let i = 0; i < k; i++) {
      // The same seeded order for every judge, as judge.mjs does, so they see one prompt.
      const order = shuffled(Object.keys(judge.DIMENSIONS), hashSeed(`${id}#${i}`));
      samples.push(
        await judge.PROVIDERS[provider].ask(judge.promptFor(run, [], order, persona), ctx)
      );
    }
    const v = strippedVerdict(samples);
    out[provider] = { provider, model: ctx.model, via: ctx.via ?? null, ...v };
  }
  return out;
}

function parse(args) {
  const opts = { files: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (['--friend', '--out', '--as', '--baseline', '--consented'].includes(a))
      opts[a.slice(2)] = args[++i];
    else opts.files.push(a);
  }
  return opts;
}

function baseline(dir) {
  const providers = judge.providersFrom();
  if (providers.length !== 1)
    throw new HumanCallsError('a baseline needs exactly one judge in JUDGE_PROVIDERS', 2);
  const runs = readdirSync(dir).filter(
    (n) => /\.json$/.test(n) && !/\.judge(\.[\w-]+)?\.json$/.test(n)
  );
  const verdicts = runs
    .map((n) => judge.verdictFile(join(dir, n), providers[0]))
    .filter((f) => existsSync(f))
    .map((f) => JSON.parse(readFileSync(f, 'utf8')));
  process.stdout.write(`${JSON.stringify(baselineOf(verdicts), null, 2)}\n`);
}

async function convert(opts) {
  if (!opts.friend || !opts.files.length)
    throw new HumanCallsError(
      'usage: human-calls.mjs --consented <list> --friend <speaker> [--out <dir>] <transcript.txt>...',
      2
    );
  // Every refusal comes before any read of a transcript and any write.
  const names = consentListOf(opts.consented);
  opts.files.forEach((f, i) => {
    if (!isConsented(f, names))
      throw new HumanCallsError(`refused: transcript ${i + 1} is not on the consent list`, 3);
  });
  const dir = outDirOf(opts.out);
  const providers = judge.providersFrom();
  const needsGcp = providers.some((p) => p === 'gemini' || p === 'claude');
  const project =
    process.env.GCP_PROJECT ??
    (needsGcp
      ? execFileSync('gcloud', ['config', 'get-value', 'project'], { encoding: 'utf8' }).trim()
      : null);
  const k = Number(process.env.JUDGE_K ?? 3);
  const persona = judge.personaProfile(opts.as || 'ferni');
  const runs = opts.files.map((f) =>
    runOf(readFileSync(f, 'utf8'), { friend: opts.friend, persona: opts.as })
  );
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const salt = saltOf(dir);
  for (const [i, f] of opts.files.entries()) {
    const id = idOf(f, salt);
    const verdicts = await judgeCall(runs[i], id, { providers, k, project, persona });
    const file = join(dir, `${id}.json`);
    const meta = { persona: persona.id, human: true, sourceHash: id, k };
    save(file, { meta, structure: structureOf(runs[i]) });
    for (const [p, v] of Object.entries(verdicts)) save(judge.verdictFile(file, p), v);
    process.stdout.write(`call ${i + 1}/${opts.files.length}: ${runs[i].events.length} turns\n`);
  }
  process.stdout.write(`wrote ${opts.files.length} call(s) to ${dir}\n`);
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parse(argv);
  try {
    if (opts.baseline) baseline(opts.baseline);
    else await convert(opts);
    return 0;
  } catch (e) {
    // Only our own messages are printed: others (fs, judge replies) can hold a path or words.
    const safe =
      e instanceof HumanCallsError ? e.message : `failed (${e?.code ?? e?.name ?? 'error'})`;
    process.stderr.write(`human-calls: ${safe}\n`);
    return e instanceof HumanCallsError ? e.exitCode : 1;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main().then((code) => process.exit(code));
