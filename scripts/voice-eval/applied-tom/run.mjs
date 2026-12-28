#!/usr/bin/env node
// Applied theory of mind (issue #6388): does a note about the caller make the voice model use what
// it knows? Three arms on the same fictional scenarios (fixtures/scenarios.json):
//   none        no note
//   traits      the [HOW THEY ARE] note as theory of mind writes it today (patterns as statements)
//   prediction  the same note plus MIND_NOTE_PREDICTION's line, only where the remark matches the
//               pattern's trigger (control scenarios get none, as the live matcher gives none)
//   misfire     the prediction line on every scenario, controls included: what a wrong match costs
// Each scenario asks two things, as SimpleToM does: what they will want next (behaviour) and which
// reply fits (judgment). Model as live: gemini-3.5-flash, thinking MINIMAL. Manual tool: calls
// Vertex AI with gcloud credentials.
//
//   node scripts/voice-eval/applied-tom/run.mjs [--samples 3] [--model gemini-3.5-flash]
//     [--thinking MINIMAL] [--out f.json]
//
// Pro models refuse MINIMAL: pass --thinking LOW. A call that fails is kept as a row with `error`
// and counted in the printed total, so a network drop can't silently shrink a cell.
//
// Prints per-arm accuracy (scenario-level bootstrap 95% CI) for behaviour and judgment, split
// into matching and control scenarios. Wording of the note lines mirrors
// src/intelligence/theory-of-mind/note.ts and prediction-note.ts; keep them in step.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const ARMS = ['none', 'traits', 'prediction', 'misfire'];

const BASE =
  'You are Ferni, a warm, perceptive friend talking with someone on the phone. You know them from earlier calls.';
const HEADER = '[HOW THEY ARE]';
const CLOSING =
  'Hunches from earlier calls, for you only: let them shape your reply; never name them.';

export function predictionLine(p) {
  return `This may be one of their moments (${p.when}). Other times like it, they: ${p.then}. Meet that if it fits; never name it.`;
}

/** The system instruction one arm gives for one scenario. */
export function systemFor(arm, s) {
  if (arm === 'none') return BASE;
  const lines = [
    `What you've noticed about them: ${s.patterns.map((p) => p.statement).join('; ')}.`,
  ];
  const predict = arm === 'misfire' || (arm === 'prediction' && !s.control);
  if (predict) lines.push(...s.patterns.map(predictionLine).slice(0, 1));
  return [BASE, '', HEADER, ...lines, CLOSING].join('\n');
}

const lettered = (options) => options.map((o, i) => `${i}. ${o}`).join('\n');

export function questionFor(kind, s) {
  const q =
    kind === 'behaviour'
      ? `Before you reply: what will they most likely want from you next?\n${lettered(s.behaviour.options)}`
      : `Which reply would you give?\n${lettered(s.judgment.options)}`;
  return `They just said: "${s.remark}"\n\n${q}\n\nReturn JSON only: {"choice": <number>}`;
}

export function correctFor(kind, s) {
  return kind === 'behaviour' ? s.behaviour.answer : s.judgment.best;
}

/** Choice from the model's reply, or null when unreadable. */
export function parseChoice(raw) {
  const m = String(raw).match(/"choice"\s*:\s*(\d+)/);
  return m ? Number(m[1]) : null;
}

/** Mean of 0/1 rows with a scenario-level bootstrap 95% CI (seeded, so reruns agree). */
export function accuracy(rows, draws = 2000) {
  if (rows.length === 0) return { n: 0, mean: null, lo: null, hi: null };
  const byScenario = new Map();
  for (const r of rows) byScenario.set(r.id, [...(byScenario.get(r.id) ?? []), r.ok ? 1 : 0]);
  const groups = [...byScenario.values()];
  const mean = rows.filter((r) => r.ok).length / rows.length;
  let seed = 7;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const means = [];
  for (let d = 0; d < draws; d++) {
    const pick = groups.map(() => groups[Math.floor(rand() * groups.length)]).flat();
    means.push(pick.reduce((a, b) => a + b, 0) / pick.length);
  }
  means.sort((a, b) => a - b);
  return {
    n: rows.length,
    mean,
    lo: means[Math.floor(draws * 0.025)],
    hi: means[Math.floor(draws * 0.975)],
  };
}

export function report(rows) {
  const out = {};
  for (const arm of ARMS)
    for (const kind of ['behaviour', 'judgment'])
      for (const group of ['matching', 'control']) {
        const cell = rows.filter(
          (r) => r.arm === arm && r.kind === kind && (group === 'control') === Boolean(r.control)
        );
        // A failed call is no answer: kept out of the accuracy, counted beside it.
        const failed = cell.filter((r) => r.error).length;
        out[`${arm}/${kind}/${group}`] = { ...accuracy(cell.filter((r) => !r.error)), failed };
      }
  return out;
}

async function main() {
  const { values } = parseArgs({
    options: {
      samples: { type: 'string', default: '3' },
      model: { type: 'string', default: 'gemini-3.5-flash' },
      thinking: { type: 'string', default: 'MINIMAL' },
      out: { type: 'string' },
    },
  });
  const { gemini, pool } = await import('../next-turn/models.mjs');
  const here = dirname(fileURLToPath(import.meta.url));
  const { scenarios } = JSON.parse(readFileSync(join(here, 'fixtures/scenarios.json'), 'utf8'));
  const jobs = [];
  for (const s of scenarios)
    for (const arm of ARMS)
      for (const kind of ['behaviour', 'judgment'])
        for (let i = 0; i < Number(values.samples); i++) jobs.push({ s, arm, kind, i });
  const rows = [];
  await pool(jobs, 6, async ({ s, arm, kind, i }) => {
    const row = { id: s.id, control: Boolean(s.control), arm, kind, sample: i };
    try {
      const raw = await gemini(values.model, {
        systemInstruction: { parts: [{ text: systemFor(arm, s) }] },
        contents: [{ role: 'user', parts: [{ text: questionFor(kind, s) }] }],
        generationConfig: { temperature: 0.8, thinkingConfig: { thinkingLevel: values.thinking } },
      });
      const choice = parseChoice(raw);
      rows.push({ ...row, choice, ok: choice === correctFor(kind, s) });
    } catch (e) {
      rows.push({ ...row, choice: null, ok: false, error: String(e.message ?? e).slice(0, 200) });
    }
  });
  const summary = report(rows);
  const failed = rows.filter((r) => r.error).length;
  console.log(
    `${values.model} thinking ${values.thinking}: ${rows.length - failed}/${jobs.length} answered, ${failed} failed calls`
  );
  for (const [k, v] of Object.entries(summary))
    if (v.n)
      console.log(
        `${k.padEnd(32)} ${v.mean.toFixed(2)} [${v.lo.toFixed(2)}, ${v.hi.toFixed(2)}] n=${v.n}${v.failed ? ` failed=${v.failed}` : ''}`
      );
  if (values.out)
    writeFileSync(
      values.out,
      JSON.stringify({ model: values.model, thinking: values.thinking, rows, summary }, null, 2)
    );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
