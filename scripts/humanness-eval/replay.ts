/**
 * Replay recorded dev calls through Ferni's live model setup and score the
 * replies for humanness, so a change to what each turn asks for can be
 * compared offline before it goes to dev. Manual tool: calls Vertex AI.
 *
 *   GOOGLE_CLOUD_PROJECT=<p> npx tsx scripts/humanness-eval/replay.ts \
 *     --variant current|shaped [--samples 2] [--out file.json] <eval.json>...
 *
 * Each Ferni turn in a recording becomes one moment: the conversation up to
 * the caller's turn, the character prompt (PROMPT_MODE=character) as the
 * system instruction, and the per-turn reminder for the variant on the last
 * caller message. The model call matches the cascade: gemini-3.5-flash,
 * thinking MINIMAL, temperature 0.8. Context notes, recall and tools are not
 * replayed, so absolute numbers run a little short of live; compare variants.
 * The pieces (moments, prompting, the model call) live in replay-lib.ts.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

// @ts-expect-error plain .mjs script, no types
import { computeHumanness } from '../voice-eval/humanness.mjs';
import {
  HERE_ROOT,
  momentsOf,
  pooled,
  promptingFor,
  turnsOf,
  vertexGenerate,
  type Run,
  type Variant,
} from './replay-lib.js';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    variant: { type: 'string', default: 'current' },
    samples: { type: 'string', default: '1' },
    out: { type: 'string' },
  },
});
const project = process.env.GOOGLE_CLOUD_PROJECT;
if (!project) throw new Error('Set GOOGLE_CLOUD_PROJECT');
const generate = vertexGenerate(project);
const prompting = await promptingFor(HERE_ROOT, values.variant as Variant);

const moments = positionals.flatMap((f) =>
  momentsOf(turnsOf(JSON.parse(readFileSync(f, 'utf8')) as Run))
);
const samples = Number(values.samples);
const queue = moments.flatMap((m) => Array.from({ length: samples }, () => m));
const replies = (
  await pooled(
    queue.map((m) => async () => ({
      caller: m[m.length - 1].text,
      reply: await generate(prompting.system, m, prompting.reminder(m)),
    }))
  )
).filter((r) => r.reply);

// Score as one synthetic call: caller line, then the reply, per moment.
const events = replies.flatMap((r, i) => [
  { t: 1000 + i * 10, who: 'user', text: r.caller },
  { t: 1001 + i * 10, who: 'agent', text: r.reply },
]);
const metrics = computeHumanness([{ userSpeech: [[0, 1]], events }]);
console.log(
  JSON.stringify(
    { variant: values.variant, moments: moments.length, replies: replies.length, metrics },
    null,
    2
  )
);
if (values.out)
  writeFileSync(values.out, JSON.stringify({ variant: values.variant, metrics, replies }, null, 2));
