#!/usr/bin/env node
// Who said it: can a judge tell which teammate is talking from the words alone?
//
// usage: node scripts/voice-eval/who-said-it.mjs [--per 10] [--dry] <run.json>...
// --dry prints the sample count and the first prompt and calls no model.
//
// The teammates' lives are different on paper; this checks whether that reaches what they
// say. Each sample is a few consecutive replies by one teammate on one recorded call (the
// persona the call ran as, meta.persona; a handoff mid-call keeps only that persona's own
// turns), with every teammate's name masked. A Flash Lite judge reads them beside the
// eight teammates' one-line roles and names the speaker. Accuracy is the share named right:
// chance is 1 in 8. Run the same caller scenarios for every persona (run.sh --persona) so a
// topic can't give the speaker away. Canon details (a pet's name, a hometown) are left in:
// they are part of being someone.
//
// Offline and cheap: it reads saved runs and makes one short judge call per sample.
// Env: WHO_SAID_IT_MODEL (default gemini-3.5-flash-lite), GCP_PROJECT (default: gcloud
// config), GEMINI_BILLING_JOB (default: this file's name).
// Output: who-said-it.json in the first run's directory, and a report on stdout.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { askGemini, personaOf, personaProfile } from './judge.mjs';
import { turnsOf } from './humanness.mjs';
import { withSpeakers } from './speakers.mjs';

export const TEAM = [
  'ferni',
  'maya-santos',
  'peter-john',
  'alex-chen',
  'jordan-taylor',
  'nayan-patel',
  'john-bogle',
  'joel-dickson',
];

const REPLIES_PER_SAMPLE = 3;
const MIN_WORDS = 12;

// Manifest aliases that describe a role rather than name the person ("habits-coach", "sage").
// Masking them would hide ordinary words; every other alias word is a name and is masked.
const ROLE_WORDS = new Set(
  'life coach habits the quant pattern finder insights guy admin assistant scheduler communication chief of staff event planner lifetime guru mystic spiritual guide advisor sage wisdom index investing mentor'.split(
    ' '
  )
);

/** Every teammate's names (display, full name and name-like aliases), longest first, for masking. */
export function teamNames(profiles) {
  const names = new Set(['Ferni']);
  for (const p of profiles) {
    names.add(p.label);
    const words = [(p.fullName ?? '').split(/\s+/), ...(p.aliases ?? []).map((a) => a.split('-'))];
    for (const w of words.flat())
      if (w.length > 2 && !ROLE_WORDS.has(w.toLowerCase())) names.add(w);
  }
  return [...names].sort((a, b) => b.length - a.length);
}

/** The text with every teammate name replaced by "[name]", whole words only. */
export function masked(text, names) {
  return names.reduce(
    (t, n) =>
      t.replace(new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), '[name]'),
    text
  );
}

/**
 * Samples from one run: runs of REPLIES_PER_SAMPLE consecutive replies by the call's own
 * persona, each with the caller line before it. Short replies ("Mm.") don't count toward
 * a sample; a turn by another speaker (a handoff) ends it.
 */
export function samplesOf(run, names) {
  const persona = personaOf(run);
  const turns = turnsOf(withSpeakers(run, persona));
  const samples = [];
  let cur = [];
  let caller = '';
  for (const t of turns) {
    if (t.who !== 'agent') {
      caller = t.text;
      continue;
    }
    if (t.speaker && t.speaker !== persona) {
      cur = [];
      continue;
    }
    if (t.text.split(/\s+/).length < MIN_WORDS) continue;
    cur.push({ caller: masked(caller, names), reply: masked(t.text, names) });
    if (cur.length === REPLIES_PER_SAMPLE) {
      samples.push({ persona, lines: cur });
      cur = [];
    }
  }
  return samples;
}

/** The report's headline: "no samples" rather than a 0% that was never measured. */
export function summaryLine({ n, accuracy }) {
  if (!n) return 'no samples';
  return `${n} samples, accuracy ${(accuracy * 100).toFixed(0)}% (chance 13%)`;
}

export function promptFor(sample, roster) {
  const options = roster.map((p, i) => `${i + 1}. ${p.label}: ${p.role}`).join('\n');
  const talk = sample.lines.map((l) => `Caller: ${l.caller}\nSpeaker: ${l.reply}`).join('\n\n');
  return `One member of a team of voice companions is talking on a phone call. Names are masked as [name]. From how they talk (rhythm, word choice, humour, what they notice, how they push back) and anything they say about their own life, decide which team member it is.

Team:
${options}

Call:
${talk}

Return JSON: {"guess": <the team member's number>, "confidence": 1-5, "tell": "the phrase or habit that gave them away, or none"}`;
}

/** Accuracy overall and per persona, and the confusion counts (truth -> guess -> n). */
export function score(verdicts) {
  const byPersona = {};
  const confusion = {};
  let right = 0;
  for (const v of verdicts) {
    const p = (byPersona[v.persona] ??= { n: 0, right: 0 });
    p.n++;
    if (v.guess === v.persona) {
      p.right++;
      right++;
    }
    confusion[v.persona] ??= {};
    confusion[v.persona][v.guess] = (confusion[v.persona][v.guess] ?? 0) + 1;
  }
  const accuracy = verdicts.length ? right / verdicts.length : null;
  for (const p of Object.values(byPersona)) p.accuracy = p.right / p.n;
  return { n: verdicts.length, accuracy, chance: 1 / TEAM.length, byPersona, confusion };
}

/** At most `per` samples for each persona, spread across its runs in order. */
export function capPerPersona(samples, per) {
  const taken = {};
  return samples.filter((s) => (taken[s.persona] = (taken[s.persona] ?? 0) + 1) <= per);
}

/** The eight teammates with their display name, full name and the first sentence of their description. */
export function rosterOf() {
  const bundles = new URL('../../src/personas/bundles/', import.meta.url);
  return TEAM.map((id) => {
    const p = personaProfile(id, bundles);
    const identity =
      JSON.parse(readFileSync(new URL(`${id}/persona.manifest.json`, bundles), 'utf8')).identity ??
      {};
    const role = (identity.description || identity.tagline || '')
      .split(/(?<=\.)\s/)[0]
      .slice(0, 200);
    return {
      id,
      label: p.name,
      fullName: identity.name ?? p.name,
      aliases: identity.aliases ?? [],
      role,
    };
  });
}

async function main(argv) {
  const perAt = argv.indexOf('--per');
  const per = perAt >= 0 ? Number(argv[perAt + 1]) : 10;
  const files = argv.filter((a, i) => a.endsWith('.json') && argv[i - 1] !== '--per');
  if (files.length === 0)
    throw new Error('usage: who-said-it.mjs [--per 10] [--dry] <run.json>...');
  const roster = rosterOf();
  const names = teamNames(roster);
  const runs = files.map((f) => JSON.parse(readFileSync(f, 'utf8')));
  // A call with someone outside the eight can never be named right: leave it out and say so.
  const outside = runs.filter((r) => !TEAM.includes(personaOf(r))).length;
  if (outside)
    process.stderr.write(`who-said-it: skipped ${outside} runs with a persona outside the team\n`);
  const samples = capPerPersona(
    runs.filter((r) => TEAM.includes(personaOf(r))).flatMap((r) => samplesOf(r, names)),
    per
  );
  if (argv.includes('--dry')) {
    process.stdout.write(
      `${samples.length} samples\n\n${samples[0] ? promptFor(samples[0], roster) : ''}\n`
    );
    return;
  }
  const model = process.env.WHO_SAID_IT_MODEL || 'gemini-3.5-flash-lite';
  const project =
    process.env.GCP_PROJECT ||
    execFileSync('gcloud', ['config', 'get-value', 'project'], { encoding: 'utf8' }).trim();
  const verdicts = [];
  for (const s of samples) {
    const out = await askGemini(promptFor(s, roster), { model, project });
    const guess = roster[Number(out.guess) - 1]?.id ?? 'unknown';
    verdicts.push({ persona: s.persona, guess, confidence: out.confidence, tell: out.tell });
  }
  const report = { model, ...score(verdicts), verdicts };
  writeFileSync(join(dirname(files[0]), 'who-said-it.json'), JSON.stringify(report, null, 2));
  process.stdout.write(
    `who said it: ${summaryLine(report)}\n` +
      Object.entries(report.byPersona)
        .map(([id, p]) => `  ${id}: ${p.right}/${p.n}`)
        .join('\n') +
      '\n'
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`who-said-it: ${error.message}\n`);
    process.exit(1);
  });
}
