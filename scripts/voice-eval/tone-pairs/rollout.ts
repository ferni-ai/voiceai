/**
 * Roll out the same-words tone pairs (fixtures/pairs.json) through Ferni's live
 * per-turn setup. Manual tool: calls Vertex AI.
 *
 *   GOOGLE_CLOUD_PROJECT=<p> npx tsx scripts/voice-eval/tone-pairs/rollout.ts \
 *     --arm <label> [--set FLAG=value ...] [--samples 3] [--pairs file.json]
 *
 * --pairs takes a held-out file from the eval holder (held-out sets stay off the repo). [--out file.json]
 *
 * Each pair's line is sent twice, once per delivery, in three voice arms:
 *   none   no voice note: both requests are the same (the 0.5 floor)
 *   live   the [AUDIO ANALYSIS] block Ferni ships today, built by the real
 *          buildAudioNativeContextForLLM from the delivery's voice_emotion
 *   owner  the proposed caller-prosody note (match.mjs ownerNote)
 * The note goes after the caller's words in their turn, where withTurnReminder
 * puts its reminders; live, the [AUDIO ANALYSIS] block is a pushed context note,
 * so placement is an approximation. Every request goes through the real
 * withTurnReminder with the character prompt (PROMPT_MODE=character) as the
 * system instruction; the model call is the cascade's: gemini-3.5-flash,
 * thinking MINIMAL, temperature 0.8. Earlier caller lines get a fixed short
 * reply ("Oh yeah?") so only the last turn varies.
 *
 * Writes { arm, flags, rows: [{ pair, sample, voice, side, tone, reply, note }] };
 * judge.mjs reads it.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { llm } from '@livekit/agents';

// @ts-expect-error plain .mjs, no types
import { gemini, pool } from '../next-turn/models.mjs';
// @ts-expect-error plain .mjs, no types
import { ARMS, ownerNote } from './match.mjs';

const { values } = parseArgs({
  options: {
    arm: { type: 'string', default: 'arm' },
    set: { type: 'string', multiple: true, default: [] },
    samples: { type: 'string', default: '3' },
    pairs: { type: 'string' },
    out: { type: 'string' },
  },
});

const flags: Record<string, string> = {};
for (const kv of values.set ?? []) {
  const [k, v] = kv.split('=');
  flags[k] = v;
}
Object.assign(process.env, flags, { PROMPT_MODE: 'character' });
const MODEL = process.env.CASCADE_LLM_MODEL ?? 'gemini-3.5-flash';

interface Owner {
  label: string;
  pitch: number;
  loud: number;
  pace: number;
}
interface Delivery {
  side: 'a' | 'b';
  tone: string;
  say: string;
  live: { primary: string; confidence: number; arousal: number; valence: number };
  owner: Owner | null;
}
interface Pair {
  id: string;
  history: string[];
  words: string;
  deliveries: Delivery[];
}

const { loadSystemPrompt, loadModelBaseInstructions } =
  await import('../../../src/agents/personas/prompt-loader.js');
const { withTurnReminder } = await import('../../../src/agents/personas/turn-request.js');
const { buildAudioNativeContextForLLM } =
  await import('../../../src/intelligence/context-builders/audio-native-context.js');

const system = `${(await loadModelBaseInstructions()).trim()}\n\n---\n\n${await loadSystemPrompt('ferni', 'voice_agent')}`;

function noteFor(voice: string, d: Delivery): string {
  if (voice === 'live') return buildAudioNativeContextForLLM({ voiceEmotion: d.live });
  if (voice === 'owner') return ownerNote(d.owner) as string;
  return '';
}

/** The request as Vertex contents, the voice note after the caller's last words. */
function contentsOf(ctx: llm.ChatContext, note: string) {
  const out: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
  for (const item of ctx.items) {
    if (item.type !== 'message' || (item.role !== 'user' && item.role !== 'assistant')) continue;
    const role = item.role === 'user' ? 'user' : 'model';
    out.push({ role, parts: [{ text: item.textContent ?? '' }] });
  }
  const last = out[out.length - 1];
  if (note && last?.role === 'user') last.parts[0].text += `\n\n${note}`;
  return out;
}

async function rollOut(p: Pair, sample: number, voice: string, d: Delivery) {
  const sessionId = `voice-eval-tone-${values.arm}-${p.id}-${voice}-${d.side}-${sample}`;
  const session = {
    userData: { personaId: 'ferni', services: { sessionId, sessionStartTime: Date.now() } },
  };
  const ctx = llm.ChatContext.empty();
  for (const line of p.history) {
    ctx.addMessage({ role: 'user', content: line });
    ctx.addMessage({ role: 'assistant', content: 'Oh yeah?' });
  }
  ctx.addMessage({ role: 'user', content: p.words });
  const note = noteFor(voice, d);
  const reply = (await gemini(MODEL, {
    systemInstruction: { parts: [{ text: system }] },
    contents: contentsOf(withTurnReminder(ctx, session), note),
    generationConfig: {
      temperature: 0.8,
      maxOutputTokens: 400,
      thinkingConfig: { thinkingLevel: 'MINIMAL' },
    },
  })) as string;
  return { pair: p.id, sample, voice, side: d.side, tone: d.tone, reply, note };
}

const pairs = (
  JSON.parse(
    readFileSync(values.pairs ?? new URL('./fixtures/pairs.json', import.meta.url), 'utf8')
  ) as { pairs: Pair[] }
).pairs;
const jobs = pairs.flatMap((p) =>
  Array.from({ length: Number(values.samples) }, (_, s) =>
    (ARMS as string[]).flatMap((voice) => p.deliveries.map((d) => [p, s, voice, d] as const))
  ).flat()
);
const rows: Array<Awaited<ReturnType<typeof rollOut>>> = [];
await pool(jobs, 8, async ([p, s, voice, d]: (typeof jobs)[number]) => {
  rows.push(await rollOut(p, s, voice, d));
});
rows.sort(
  (a, b) =>
    a.pair.localeCompare(b.pair) ||
    a.sample - b.sample ||
    a.voice.localeCompare(b.voice) ||
    a.side.localeCompare(b.side)
);
const out = values.out ?? `scripts/voice-eval/out/tone-pairs-${values.arm}.json`;
writeFileSync(out, JSON.stringify({ arm: values.arm, flags, rows }, null, 2));
console.error(`${rows.length} replies -> ${out}`);
process.exit(0);
