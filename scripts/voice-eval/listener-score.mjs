#!/usr/bin/env node
// A second listener for recorded test calls: a local speech model scores how human Ferni sounds,
// one short window of turns at a time (listener-windows.mjs). Any listener model plugs in as a
// scorer command; nothing here names or downloads one.
//
// usage: node scripts/voice-eval/listener-score.mjs --scorer "<command>" <run.json>...
//
// The scorer is run once per call as `<command> <manifest.json>`. The manifest is
// { windows: [{ id, conversation }] } (conversation: chat-format turns, each with its words and a
// 16 kHz mono WAV path). It prints one JSON object: { model, scores: { <id>: <number> } }. Higher
// means more like a person. Scores mean something only against each other (same scorer, same
// caller and scenario): this writes <run>.listener.json beside the run, never into its judge
// verdict or the nightly bar, until the scorer has passed the checks against human listeners
// (docs/plans/2026-12-29-listener-score.md).
//
// Only test calls are scored: a run whose meta.uid is not a voice-eval test account is refused
// before any audio is read. The clips go to a temporary folder that is removed afterwards.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isTestRun, listenerWindows } from './listener-windows.mjs';

/** Said wherever this score is reported, until a check on Ferni's own voice has passed. */
export const NOT_CHECKED_ON_FERNI =
  "not tested on Ferni's real voice (Cartesia Sonic): don't use it to judge changes to that voice";

/** The middle score, or null with none. */
export function median(values) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** The scorer's answer checked: { model, scores } with a finite number for each window id. */
export function parseScorerOutput(text, ids) {
  const out = JSON.parse(text);
  if (typeof out?.model !== 'string' || !out.model) throw new Error('scorer gave no model name');
  const scores = {};
  for (const id of ids) {
    const s = out.scores?.[id];
    scores[id] = typeof s === 'number' && Number.isFinite(s) ? s : null;
  }
  return { model: out.model, scores };
}

/** Score one run: { skipped } for a call that isn't a test call or has no windows, else the result. */
export function scoreRun(run, runScorer, { workDir, readWav } = {}) {
  if (!isTestRun(run)) return { skipped: 'not a voice-eval test call' };
  const dir = workDir ?? mkdtempSync(join(tmpdir(), 'listener-'));
  try {
    const save = (name, bytes) => {
      const file = join(dir, name);
      writeFileSync(file, bytes);
      return file;
    };
    const windows = listenerWindows(run, save, { readWav });
    if (!windows.length) return { skipped: 'no Ferni turn after a caller turn' };
    const manifest = join(dir, 'manifest.json');
    writeFileSync(
      manifest,
      JSON.stringify({ windows: windows.map(({ id, conversation }) => ({ id, conversation })) })
    );
    const { model, scores } = parseScorerOutput(
      runScorer(manifest),
      windows.map((w) => w.id)
    );
    const perWindow = windows.map((w) => ({
      id: w.id,
      endsOnTurn: w.endsOnTurn,
      turns: w.conversation.length,
      score: scores[w.id],
    }));
    const scored = perWindow.map((w) => w.score).filter((s) => s !== null);
    return {
      model,
      caveat: NOT_CHECKED_ON_FERNI,
      windows: perWindow,
      scored: scored.length,
      median: median(scored),
    };
  } finally {
    if (!workDir) rmSync(dir, { recursive: true, force: true });
  }
}

function main(argv) {
  const at = argv.indexOf('--scorer');
  const command = at >= 0 ? argv[at + 1] : null;
  const runs = argv.filter((_, i) => i !== at && i !== at + 1);
  if (!command || !runs.length) {
    console.error('usage: listener-score.mjs --scorer "<command>" <run.json>...');
    process.exit(2);
  }
  const [bin, ...args] = command.split(' ').filter(Boolean);
  const runScorer = (manifest) =>
    execFileSync(bin, [...args, manifest], { encoding: 'utf8', maxBuffer: 1 << 24 });
  for (const file of runs) {
    const result = scoreRun(JSON.parse(readFileSync(file, 'utf8')), runScorer);
    if (result.skipped) {
      console.error(`${file}: skipped, ${result.skipped}`);
      continue;
    }
    writeFileSync(file.replace(/\.json$/, '.listener.json'), JSON.stringify(result, null, 2));
    console.log(
      `${file}: ${result.scored}/${result.windows.length} windows, median ${result.median} (${result.model})`
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
