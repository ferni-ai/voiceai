#!/usr/bin/env node
// How far the LLM judge can be trusted, dimension by dimension: its scores against blind human
// scores of the same calls. Judges rate empathy above what people do, so a judge dimension counts
// in a verdict only once people agree with it (move 1 of
// docs/plans/2026-12-28-intelligence-breakthrough.md). Reads only files; calls no model.
//
// usage:
//   judge-calibration.mjs --labels FILE --nights DIR [--judge MODEL] [--out DIR]
//     FILE: JSON [{ night, call, dim, score }], human 1-5 scores. It holds what people said about
//     real calls, so it lives with the evidence, never in the repo. DIR holds <night>/runs/
//     <call>.judge.json. MODEL is tonight's judge (scorecard.json "judge"). Writes
//     DIR/judge-calibration.json and JUDGE-CALIBRATION.md (numbers only) when --out is given.
//   judge-calibration.mjs --sample N --night DIR [--seed S]
//     Prints a TSV to label: N judged calls of that night, one row per scored dimension, the
//     score column empty. Raters fill it in without seeing the judge's scores.
// Exit: 0 ran, 2 bad input.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { agreement, hashSeed, shuffled, spearman } from '../judge-stats.mjs';

/** A dimension is trusted with this many labelled calls, rank agreement and scores in reach. */
export const TRUST = { minN: 20, minSpearman: 0.5, minAdjacent: 0.8 };

const round = (x) => (x === null || x === undefined ? null : Math.round(x * 1000) / 1000);
const modelOf = (v) => (v.thinking ? `${v.model}/${v.thinking}` : v.model);

/** Labels from a file's JSON, each checked: a bad row is an error, never skipped. */
export function parseLabels(rows) {
  if (!Array.isArray(rows)) throw new Error('labels must be a JSON array');
  return rows.map((r, i) => {
    const ok =
      r && typeof r.night === 'string' && typeof r.call === 'string' && typeof r.dim === 'string';
    if (!ok || typeof r.score !== 'number' || r.score < 1 || r.score > 5)
      throw new Error(`label ${i}: needs night, call, dim and a 1-5 score`);
    return r;
  });
}

/** Per judge model and dimension: how the judge's scores line up with the people's. */
export function calibrate(labels, readVerdict) {
  const pairs = new Map(); // model -> dim -> [[judge, human]]
  for (const l of labels) {
    const v = readVerdict(l.night, l.call);
    const j = v?.scores?.[l.dim];
    if (typeof j !== 'number' || !v.model) continue;
    const byDim = pairs.get(modelOf(v)) ?? new Map();
    byDim.set(l.dim, [...(byDim.get(l.dim) ?? []), [j, l.score]]);
    pairs.set(modelOf(v), byDim);
  }
  const out = {};
  for (const [model, byDim] of pairs) {
    out[model] = {};
    for (const [dim, ps] of byDim) {
      const [js, hs] = [ps.map((p) => p[0]), ps.map((p) => p[1])];
      const a = agreement(js, hs);
      const rho = spearman(js, hs);
      const bias = js.reduce((s, x, i) => s + x - hs[i], 0) / ps.length;
      const trusted =
        a.n >= TRUST.minN &&
        rho !== null &&
        rho >= TRUST.minSpearman &&
        a.adjacent >= TRUST.minAdjacent;
      out[model][dim] = {
        n: a.n,
        exact: round(a.exact),
        adjacent: round(a.adjacent),
        spearman: round(rho),
        bias: round(bias),
        trusted,
      };
    }
  }
  return out;
}

/** The report: tonight's judge first; a judge nobody has labelled is said to be uncalibrated. */
export function renderCalibration(card, judge) {
  const lines = ['## Judge calibration (judge vs blind human scores)', ''];
  const models = Object.keys(card);
  if (judge && !card[judge])
    lines.push(
      `Tonight's judge \`${judge}\` has no human labels: every judge dimension is uncalibrated.`,
      ''
    );
  for (const m of models.sort((a, b) => (b === judge) - (a === judge))) {
    const dims = Object.entries(card[m]);
    const ok = dims.filter(([, d]) => d.trusted).map(([k]) => k);
    lines.push(
      `### \`${m}\`${m === judge ? " (tonight's judge)" : ''}: trusted on ${ok.length}/${dims.length}`
    );
    lines.push('', '| dimension | n | exact | within 1 | Spearman | judge minus human | trusted |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- |');
    for (const [k, d] of dims)
      lines.push(
        `| ${k} | ${d.n} | ${d.exact} | ${d.adjacent} | ${d.spearman ?? '-'} | ${d.bias} | ${d.trusted ? 'yes' : 'no'} |`
      );
    lines.push('');
  }
  if (!models.length) lines.push('No labelled call has a verdict on disk yet.', '');
  lines.push(
    `Trusted: at least ${TRUST.minN} labelled calls, Spearman >= ${TRUST.minSpearman}, ` +
      `within one point on >= ${TRUST.minAdjacent * 100}%.`
  );
  return `${lines.join('\n')}\n`;
}

/** Rows to label: n judged calls of one night, blind (no judge scores), one per scored dim. */
export function sampleRows(nightDir, n, seed = 1) {
  const runs = join(nightDir, 'runs');
  const night = basename(nightDir);
  const judged = readdirSync(runs).filter((f) => f.endsWith('.judge.json'));
  const picked = shuffled(judged, hashSeed(`${night}:${seed}`)).slice(0, n);
  const rows = ['night\tcall\tdim\tscore'];
  for (const f of picked.sort()) {
    const v = JSON.parse(readFileSync(join(runs, f), 'utf8'));
    const call = f.slice(0, -'.judge.json'.length);
    for (const [dim, s] of Object.entries(v.scores ?? {}))
      if (typeof s === 'number') rows.push(`${night}\t${call}\t${dim}\t`);
  }
  return rows;
}

function main(argv) {
  const { values: o } = parseArgs({
    args: argv,
    options: {
      labels: { type: 'string' },
      nights: { type: 'string' },
      judge: { type: 'string' },
      out: { type: 'string' },
      sample: { type: 'string' },
      night: { type: 'string' },
      seed: { type: 'string' },
    },
  });
  if (o.sample) {
    if (!o.night) throw new Error('--sample needs --night DIR');
    console.log(sampleRows(o.night, Number(o.sample), Number(o.seed ?? 1)).join('\n'));
    return 0;
  }
  if (!o.labels || !o.nights)
    throw new Error('usage: --labels FILE --nights DIR [--judge M] [--out DIR]');
  const labels = parseLabels(JSON.parse(readFileSync(o.labels, 'utf8')));
  const read = (night, call) => {
    const f = join(o.nights, night, 'runs', `${call}.judge.json`);
    return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
  };
  const card = calibrate(labels, read);
  const md = renderCalibration(card, o.judge);
  if (o.out) {
    mkdirSync(o.out, { recursive: true });
    const json = { judge: o.judge ?? null, labels: labels.length, trust: TRUST, models: card };
    writeFileSync(join(o.out, 'judge-calibration.json'), `${JSON.stringify(json, null, 2)}\n`);
    writeFileSync(join(o.out, 'JUDGE-CALIBRATION.md'), md);
  }
  console.log(md);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (e) {
    console.error(`judge-calibration: ${e.message}`);
    process.exit(2);
  }
}
