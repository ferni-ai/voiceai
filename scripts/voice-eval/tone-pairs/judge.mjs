#!/usr/bin/env node
// Judge same-words tone pairs (rollout.ts). For each pair, sample and voice
// arm, the judge reads the caller's line, the two ways it was said and
// Ferni's two replies, each pair in a hashed order (match.mjs judgeOrder), and
// says which reply answered which delivery, or "unsure". It is not told the
// arm. Then prints the match rate per arm with a 95% interval over pairs:
// "none" should sit near 0.5 (both requests were the same); a voice note that
// shapes the reply lifts its arm above that.
//
// usage: node scripts/voice-eval/tone-pairs/judge.mjs [--provider gemini|qwen] [--pairs file.json] <rollout.json>
// gemini: JUDGE_MODEL on Vertex (same family as Ferni's model, so also run qwen).
// Writes <rollout>.judge.<provider>.json and keeps verdicts already there.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { geminiJson, pool, qwenJson } from '../next-turn/models.mjs';
import { judgeOrder, matchRates, matchScore } from './match.mjs';

const { values, positionals } = parseArgs({
  options: { provider: { type: 'string', default: 'gemini' }, pairs: { type: 'string' } },
  allowPositionals: true,
});
const file = positionals[0];
if (!file) throw new Error('usage: judge.mjs [--provider gemini|qwen] <rollout.json>');
// The pairs file the rollout used: fixtures/pairs.json, or a held-out file from the eval holder.
const pairs = Object.fromEntries(
  JSON.parse(
    readFileSync(values.pairs ?? new URL('./fixtures/pairs.json', import.meta.url), 'utf8')
  ).pairs.map((p) => [p.id, p])
);

function promptFor(pair, said, replies) {
  const history = pair.history.map((l) => `Caller: ${l}\nFerni: Oh yeah?`).join('\n');
  return `A caller on the phone said one line to Ferni, a friend. The words are below. The same words were said two different ways, and Ferni answered each.

${history ? `${history}\n` : ''}Caller: ${pair.words}

D1: ${said[0]}
D2: ${said[1]}

R1: ${replies[0]}
R2: ${replies[1]}

Which way of saying it was R1 answering? A good friend hears the voice, not only the words, so the reply that fits a delivery answered it. If the replies don't differ in a way that fits one delivery, say "unsure".

Reply with JSON only: {"r1":"D1"|"D2"|"unsure","why":"<under 25 words>"}`;
}

const rollout = JSON.parse(readFileSync(file, 'utf8'));
const outFile = file.replace(/\.json$/, `.judge.${values.provider}.json`);
const verdicts = existsSync(outFile) ? JSON.parse(readFileSync(outFile, 'utf8')) : {};
const ask = values.provider === 'qwen' ? qwenJson : geminiJson;

const groups = new Map();
for (const r of rollout.rows) {
  const key = `${r.pair}#${r.sample}#${r.voice}`;
  const g = groups.get(key) ?? { pair: r.pair, sample: r.sample, voice: r.voice };
  g[r.side] = r;
  groups.set(key, g);
}
const todo = [...groups.entries()].filter(([k, g]) => !verdicts[k] && g.a && g.b && pairs[g.pair]);
await pool(todo, 6, async ([key, g]) => {
  const pair = pairs[g.pair];
  const order = judgeOrder(g.pair, g.sample, g.voice);
  const other = (s) => (s === 'a' ? 'b' : 'a');
  const sayOf = (s) => pair.deliveries.find((d) => d.side === s).say;
  const said = [sayOf(order.saidFirst), sayOf(other(order.saidFirst))];
  const replies = [g[order.replyFirst].reply, g[other(order.replyFirst)].reply];
  verdicts[key] = await ask(promptFor(pair, said, replies));
  writeFileSync(outFile, JSON.stringify(verdicts, null, 2));
  process.stderr.write('.');
});

const rows = [...groups.entries()].map(([key, g]) => ({
  pair: g.pair,
  arm: g.voice,
  score: verdicts[key] ? matchScore(judgeOrder(g.pair, g.sample, g.voice), verdicts[key]) : null,
}));
const rates = matchRates(rows);
const fmt = (x) => (x === null || x === undefined ? '  -  ' : x.toFixed(2));
console.log(`\ntone pairs ${rollout.arm} (${values.provider}): match rate, 0.5 = tone ignored`);
for (const [arm, r] of Object.entries(rates)) {
  console.log(`  ${arm.padEnd(6)} ${fmt(r.mean)} [${fmt(r.lo)}, ${fmt(r.hi)}] n=${r.n}`);
}
