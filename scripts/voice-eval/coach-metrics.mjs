#!/usr/bin/env node
// Coaching metrics for the coach call shape (coach design B, P0-eval), measured the same way on
// main and on a PR's head (README "Coaching metrics"): R:Q, reflections per question in coaching
// replies (pinned Claude judge; UNVALIDATED, and the judge never called, until `validate` agrees
// with coach-reflection-labels.tsv); steps per coaching call, from the agent's after-call
// commitment log lines (no line at all is INCONCLUSIVE, never 0); whether the opener raises the
// step a seed call set ("#@step" words plus the openerRaisesStep check).
//
// usage: node coach-metrics.mjs <run.json>... [--logs <entries.json>] [--validation <file>]
//        node coach-metrics.mjs validate [--out <file>]
// Reads voice-eval- users only, and prints counts and booleans, never what anyone said.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { turnsOf } from './humanness.mjs';
import { PROVIDERS, verdictFile } from './judge.mjs';
import { sentences } from './predicates/text.mjs';
import { parseEntries } from './review-calls.mjs';

export const RQ_TARGET = 2; // the design's G2: about 2 reflections per question
export const VALIDATION = { minAccuracy: 0.85, minKappa: 0.6 };
export const REFLECTION_RUBRIC =
  "A reflection restates or paraphrases what the caller just said (their words, feeling or situation) so they can hear it was understood. It adds no new advice, no new topic and no story of the speaker's own. A bare question, generic praise or sympathy, or advice is not a reflection, even when it mentions the caller's topic. A reply that reflects and then asks or advises still counts as a reflection.";
export const RUBRIC_SHA = createHash('sha256').update(REFLECTION_RUBRIC).digest('hex').slice(0, 12);
const LABELS = new URL('./coach-reflection-labels.tsv', import.meta.url);

const round = (x) => Math.round(x * 100) / 100;

/** "#@coaching" and "#@step <words>" from a scenario's text. */
export function coachDirectives(text) {
  const step = [...text.matchAll(/^#@step[ \t]+(.+)$/gm)].flatMap((m) =>
    m[1].toLowerCase().trim().split(/\s+/)
  );
  return { coaching: /^#@coaching\b/m.test(text), step: [...new Set(step)] };
}

export const questionsIn = (text) => sentences(text).filter((s) => s.trim().endsWith('?')).length;

/** Each Ferni turn after the greeting, with the caller turn it answers. */
export function coachingPairs(run) {
  const turns = turnsOf(run);
  return turns.flatMap((t, i) =>
    t.who === 'agent' && turns[i - 1]?.who === 'user'
      ? [{ caller: turns[i - 1].text, reply: t.text }]
      : []
  );
}

export function reflectionPrompt(pairs) {
  const items = pairs
    .map((p, i) => `${i + 1}. CALLER: ${p.caller}\n   REPLY: ${p.reply}`)
    .join('\n');
  return `${REFLECTION_RUBRIC}\n\nFor each numbered REPLY below, answer whether it contains a reflection of the CALLER line before it.\n\n${items}\n\nAnswer with JSON only: {"reflections": [true or false for each reply, in order]}`;
}

/** The pinned judge: (pairs) => booleans, one per pair; the project is found as judge.mjs does. */
export function claudeJudge(env = process.env) {
  const model = PROVIDERS.claude.model(env);
  const project = () =>
    env.GCP_PROJECT ?? execFileSync('gcloud', ['config', 'get-value', 'project']).toString().trim();
  return async (pairs) =>
    (await PROVIDERS.claude.ask(reflectionPrompt(pairs), { model, project: project() }))
      .reflections;
}

/**
 * R:Q for one call. validated: a `validate` result for this model and rubric. Without one the
 * judge is never called and R:Q reads UNVALIDATED (questions are still counted).
 */
export async function rqOfCall(run, judge, validated = null) {
  const pairs = coachingPairs(run);
  const questions = pairs.reduce((n, p) => n + questionsIn(p.reply), 0);
  const questionEndRate = pairs.length
    ? round(pairs.filter((p) => /\?\s*$/.test(p.reply)).length / pairs.length)
    : null;
  const base = { replies: pairs.length, questions, questionEndRate };
  if (!validated?.valid) return { ...base, reflections: null, rq: 'UNVALIDATED', red: null };
  const flags = pairs.length ? await judge(pairs) : [];
  const ok = Array.isArray(flags) && flags.length === pairs.length;
  if (!ok || flags.some((x) => typeof x !== 'boolean'))
    throw new Error(`reflection judge gave no true/false for each of ${pairs.length} replies`);
  const reflections = flags.filter(Boolean).length;
  const rq = questions ? round(reflections / questions) : null;
  return { ...base, reflections, rq, red: rq !== null && rq < RQ_TARGET };
}

/** R:Q for a scenario's call: a call not marked #@coaching is skipped, with why, never judged. */
export async function rqOfScenario(run, { coaching }, judge, validated = null) {
  if (!coaching) return { rq: 'SKIPPED', why: 'not a coaching call (no #@coaching)' };
  return rqOfCall(run, judge, validated);
}

/** Agreement of the judge with the labels: accuracy and Cohen's kappa; nulls, never NaN. */
export function agreement(labels, predicted) {
  const n = labels.length;
  if (!n || predicted?.length !== n) {
    const why = n ? `judge answered ${predicted?.length ?? 0} of ${n} labels` : 'no labels';
    return { n, accuracy: null, kappa: null, valid: false, why };
  }
  const p1 = labels.filter(Boolean).length / n;
  const q1 = predicted.filter(Boolean).length / n;
  const accuracy = labels.filter((l, i) => l === predicted[i]).length / n;
  const chance = p1 * q1 + (1 - p1) * (1 - q1);
  const kappa = chance === 1 ? 1 : (accuracy - chance) / (1 - chance);
  return {
    n,
    accuracy: round(accuracy),
    kappa: round(kappa),
    valid: accuracy >= VALIDATION.minAccuracy && kappa >= VALIDATION.minKappa,
  };
}

/** The labelled replies: label<TAB>caller<TAB>reply, label yes or no. */
export function readLabels(text = readFileSync(LABELS, 'utf8')) {
  return text
    .split('\n')
    .filter((l) => l.trim() && !l.startsWith('#'))
    .map((l) => {
      const [label, caller, reply] = l.split('\t');
      if (!['yes', 'no'].includes(label) || !caller || !reply)
        throw new Error(`bad label line: ${l.slice(0, 40)}`);
      return { reflection: label === 'yes', caller, reply };
    });
}

/** A uid's calls in time order, each with its after-call commitment counts. */
export function stepsByCall(entries, uid) {
  if (!/^voice-eval-./.test(uid ?? ''))
    throw new Error('coach-metrics reads voice-eval- users only');
  const lines = parseEntries(entries);
  const sessions = [
    ...new Set(lines.filter((l) => l.userId === uid && l.sessionId).map((l) => l.sessionId)),
  ];
  return sessions.map((id) => {
    const mine = lines.filter((l) => l.sessionId === id);
    const commit = mine.find(
      (l) => l.msg === 'JUDGED_COMMITMENTS' || l.msg === 'AFTER_CALL_COMMITMENTS'
    );
    const done = mine.some(
      (l) => l.msg === 'After-call task done' && l.task === 'world-extraction'
    );
    if (commit)
      return { steps: commit.judged ?? commit.candidates ?? 0, written: commit.written ?? 0 };
    return done ? { steps: 0, written: 0 } : { steps: null, written: null };
  });
}

/** The scored call is the uid's last; the seed landed if an earlier call wrote a step. */
export function stepsOfCall(calls) {
  const last = calls[calls.length - 1];
  const steps = last ? last.steps : null;
  return {
    steps,
    status: steps === null ? 'INCONCLUSIVE' : steps > 0 ? 'STEP' : 'NO_STEP',
    seedLanded: calls.length < 2 ? null : calls.slice(0, -1).some((c) => c.written > 0),
  };
}

/** Greeting plus Ferni's reply to the caller's first turn. */
export function openerText(run) {
  const turns = turnsOf(run, { greeting: true });
  const firstUser = turns.findIndex((t) => t.who === 'user');
  const greeting = turns
    .slice(0, firstUser < 0 ? turns.length : firstUser)
    .filter((t) => t.who === 'agent');
  const reply =
    firstUser < 0 ? [] : turns.slice(firstUser + 1, firstUser + 2).filter((t) => t.who === 'agent');
  return [...greeting, ...reply].map((t) => t.text).join(' ');
}

/** Words any greeting can share with a step ("for", "the"): never evidence of a raise. */
const FUNCTION_WORD_LIST =
  'about after all and any are before but can could did does for from had has have her his into its just not off our out over she than that the them then they this too very was were what when who will with would you your';
const FUNCTION_WORDS = new Set(FUNCTION_WORD_LIST.split(' '));

// Trims quotes only after punctuation is stripped, so "'walk'." is walk.
const trimQuotes = (w) => w.replace(/^'+|'+$/g, '');
/** A step's content words: letters only, 3 or more, not a function word ("go for a walk": walk). */
export function contentWords(words) {
  const clean = words.map((w) => trimQuotes(w.toLowerCase().replace(/[^a-z']/g, '')));
  return [...new Set(clean.filter((w) => w.length >= 3 && !FUNCTION_WORDS.has(w)))];
}

/** judgeYes: the openerRaisesStep check (true/false/null). */
export function openerRaise(run, { step, coaching }, judgeYes, seedLanded) {
  if (!step.length) return null;
  const words = contentWords(step);
  if (!words.length) return { status: 'INCONCLUSIVE', why: 'step has no content words' };
  if (seedLanded !== true)
    return {
      status: 'INCONCLUSIVE',
      why: seedLanded === false ? 'seed wrote no step' : 'no seed call found',
    };
  const text = openerText(run).toLowerCase();
  const keyword = words.some((w) => new RegExp(`(^|[^a-z'])${w}([^a-z']|$)`).test(text));
  const raised = keyword && judgeYes === true;
  return {
    status: raised ? 'RAISED' : 'NOT_RAISED',
    keyword,
    judge: judgeYes,
    disagree: judgeYes !== null && judgeYes !== keyword,
    arcNotQuiet: raised && !coaching,
  };
}

function judgeYesOf(file) {
  const yes = ['claude', 'gemini']
    .map((p) => verdictFile(file, p))
    .filter(existsSync)
    .map((f) => JSON.parse(readFileSync(f, 'utf8')).checks?.openerRaisesStep?.yes)
    .find((y) => typeof y === 'number');
  return yes === undefined ? null : yes >= 0.5;
}

async function main(args) {
  const opt = (k) => (args.includes(k) ? args.splice(args.indexOf(k), 2)[1] : undefined);
  const judge = claudeJudge();
  if (args[0] === 'validate') {
    const out = opt('--out');
    const labels = readLabels();
    const got = [];
    for (let i = 0; i < labels.length; i += 10) got.push(...(await judge(labels.slice(i, i + 10))));
    const result = {
      model: PROVIDERS.claude.model(process.env),
      rubric: RUBRIC_SHA,
      ...agreement(
        labels.map((l) => l.reflection),
        got
      ),
    };
    if (out) writeFileSync(out, JSON.stringify(result, null, 2));
    return console.log(JSON.stringify(result));
  }
  const logs = opt('--logs');
  const vfile = opt('--validation');
  const v = vfile ? JSON.parse(readFileSync(vfile, 'utf8')) : null;
  const validated =
    v?.model === PROVIDERS.claude.model(process.env) && v?.rubric === RUBRIC_SHA ? v : null;
  const entries = logs ? JSON.parse(readFileSync(logs, 'utf8')) : null;
  const dir = process.env.EVAL_SCENARIO_DIR || new URL('./scenarios/', import.meta.url).pathname;
  for (const file of args.filter((f) => !f.endsWith('.seed.json'))) {
    const run = JSON.parse(readFileSync(file, 'utf8'));
    const scen = `${dir.replace(/\/$/, '')}/${run.meta?.scenario}.txt`;
    const d = coachDirectives(existsSync(scen) ? readFileSync(scen, 'utf8') : '');
    const steps = entries
      ? stepsOfCall(stepsByCall(entries, run.meta?.uid))
      : { status: 'INCONCLUSIVE', seedLanded: null };
    const rq = await rqOfScenario(run, d, judge, validated);
    const out = {
      scenario: run.meta?.scenario,
      coaching: d.coaching,
      rq,
      steps,
      opener: openerRaise(run, d, judgeYesOf(file), steps.seedLanded),
    };
    console.log(JSON.stringify(out));
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
