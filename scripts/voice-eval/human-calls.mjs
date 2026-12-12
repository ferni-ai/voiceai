#!/usr/bin/env node
// Turn transcripts of real calls between two people into run files that
// judge.mjs scores exactly as it scores Ferni's calls. The judge's bars (a
// humanLikelihood of 0.7, a dimension mean of 4) were never checked against
// people: if real friends score 0.5, a 0.7 bar measures the judge, not Ferni.
//
// usage: node scripts/voice-eval/human-calls.mjs --friend <speaker> --out <dir> <transcript.txt>...
//          writes <dir>/<name>.json per transcript; then judge them as usual:
//          node scripts/voice-eval/judge.mjs <dir>/*.json
//        node scripts/voice-eval/human-calls.mjs --baseline <dir>
//          prints {"<dim>": mean, "humanLikelihood": mean, "calls": n} from the
//          saved verdicts, for judge.mjs --summary --baseline <file>
//
// A transcript is one turn per line, "Speaker: words". Lines without a
// "Speaker:" prefix continue the turn above. --friend names the speaker who is
// judged (shown to the judge where Ferni would be); everyone else is the caller.
// The judged speaker is shown under the persona name (default ferni, --as to
// change), so the judge sees the same prompt it gives Ferni's calls: told "this
// is a person", a judge scores differently, and the comparison would be void.
// Use only calls everyone on them agreed to share, with names changed.

import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { DIMENSIONS, verdictFile } from './judge.mjs';

// A turn every second: judge.mjs reads only the order (turnsOf), never the timing.
const TURN_MS = 1000;
const SPEAKER = /^\s*([^:\n]{1,40}):\s*(.*)$/;

/** The run judge.mjs reads: events in order, the judged speaker as 'agent'. */
export function runOf(text, { friend, persona = 'ferni', source = 'human-call' }) {
  const key = friend.trim().toLowerCase();
  const events = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = SPEAKER.exec(line);
    if (m) {
      const words = m[2].trim();
      if (words)
        events.push({ who: m[1].trim().toLowerCase() === key ? 'agent' : 'user', text: words });
    } else if (events.length) {
      events[events.length - 1].text += ` ${line.trim()}`;
    }
  }
  if (!events.some((e) => e.who === 'agent')) throw new Error(`no line from "${friend}"`);
  if (!events.some((e) => e.who === 'user')) throw new Error('no line from anyone else');
  const timed = events.map((e, i) => ({ ...e, t: (i + 1) * TURN_MS }));
  const firstCaller = timed.find((e) => e.who === 'user');
  return {
    events: timed,
    userSpeech: [[firstCaller.t, firstCaller.t + TURN_MS]],
    meta: { persona, human: true, source },
  };
}

const mean = (xs) =>
  xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 1000) / 1000 : null;

/** The mean of each dimension and of humanLikelihood over these verdicts (judge.json files). */
export function baselineOf(verdicts) {
  const out = {};
  for (const dim of Object.keys(DIMENSIONS)) {
    out[dim] = mean(verdicts.map((v) => v.scores?.[dim]).filter((x) => typeof x === 'number'));
  }
  out.humanLikelihood = mean(
    verdicts.map((v) => v.humanLikelihood).filter((x) => typeof x === 'number')
  );
  out.calls = verdicts.length;
  return out;
}

function parse(args) {
  const opts = { files: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--friend' || a === '--out' || a === '--as' || a === '--baseline')
      opts[a.slice(2)] = args[++i];
    else opts.files.push(a);
  }
  return opts;
}

function main() {
  const opts = parse(process.argv.slice(2));
  if (opts.baseline) {
    const runs = readdirSync(opts.baseline).filter(
      (n) => /\.json$/.test(n) && !/\.judge(\.[\w-]+)?\.json$/.test(n)
    );
    const verdicts = runs
      .map((n) => verdictFile(join(opts.baseline, n), process.env.JUDGE_PROVIDER ?? 'gemini'))
      .filter((f) => existsSync(f))
      .map((f) => JSON.parse(readFileSync(f, 'utf8')));
    process.stdout.write(`${JSON.stringify(baselineOf(verdicts), null, 2)}\n`);
    return;
  }
  if (!opts.friend || !opts.out || !opts.files.length) {
    process.stderr.write(
      'usage: human-calls.mjs --friend <speaker> --out <dir> <transcript.txt>...\n'
    );
    process.exit(2);
  }
  mkdirSync(opts.out, { recursive: true });
  for (const f of opts.files) {
    const run = runOf(readFileSync(f, 'utf8'), {
      friend: opts.friend,
      persona: opts.as,
      source: basename(f),
    });
    const out = join(opts.out, `${basename(f).replace(/\.\w+$/, '')}.json`);
    writeFileSync(out, `${JSON.stringify(run, null, 2)}\n`);
    process.stdout.write(`${out}: ${run.events.length} lines\n`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
