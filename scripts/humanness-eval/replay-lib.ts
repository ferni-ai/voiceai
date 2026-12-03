/**
 * The replay pieces: conversation moments, the prompting a tree's code gives a
 * reply, and one model call. replay.ts uses them; the per-PR humanness change
 * (#4650) will use them to replay a PR's head and base the same way.
 *
 * `promptingFor(root)` loads the prompt code from `root`, so a harness from one
 * tree can ask for replies the way another tree (a PR's base) would, and score
 * both with one scorer. Call it once per process: the prompt loader keeps
 * module state, so head and base run as separate processes.
 */
import { fileURLToPath } from 'node:url';
import { GoogleAuth } from 'google-auth-library';

import { withBillingLabels } from '../lib/gemini-billing-labels.mjs';

export interface Turn {
  who: 'agent' | 'user';
  text: string;
}
export interface Run {
  userSpeech?: number[][];
  events: Array<{ t: number; who: string; text: string }>;
}

// Typed by this tree's modules; at run time they come from `root`.
type PromptLoader = typeof import('../../src/agents/personas/prompt-loader.js');
type TurnStyle = typeof import('../../src/agents/personas/turn-style.js');
type TurnShape = typeof import('../../src/agents/personas/turn-shape.js');

/** This tree's root. */
export const HERE_ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** A recorded call as turns; the greeting is left out (a Gemini conversation starts with the user). */
export function turnsOf(run: Run): Turn[] {
  const firstUserAt = run.userSpeech?.[0]?.[0] ?? 0;
  const turns: Turn[] = [];
  for (const e of run.events) {
    const who = e.who === 'agent' ? 'agent' : 'user';
    const last = turns[turns.length - 1];
    if (last !== undefined && last.who === who)
      last.text = who === 'user' ? e.text : `${last.text} ${e.text}`;
    else if (who === 'user' || e.t > firstUserAt) turns.push({ who, text: e.text });
  }
  return turns;
}

/** Every Ferni reply that follows a caller turn, as the conversation up to that caller turn. */
export function momentsOf(turns: Turn[]): Turn[][] {
  const out: Turn[][] = [];
  turns.forEach((t, i) => {
    if (t.who === 'agent' && i > 0 && turns[i - 1].who === 'user') out.push(turns.slice(0, i));
  });
  return out;
}

export type Variant = 'current' | 'shaped';

export interface Prompting {
  system: string;
  /**
   * With a seed, the shape is drawn the way a live call draws it (seeded by the
   * call and the caller's words), so two trees asked with one seed draw alike.
   */
  reminder: (history: Turn[], seed?: number) => string;
}

/**
 * Ferni's system instruction (base instructions + the character prompt) and the
 * per-turn reminder, from the code under `root`: `current` is the single style
 * reminder, `shaped` the per-turn shape (turn-shape.ts, the live default).
 */
export async function promptingFor(root: string, variant: Variant): Promise<Prompting> {
  process.env.PROMPT_MODE = 'character';
  const personas = `${root.replace(/\/$/, '')}/src/agents/personas`;
  const loader = (await import(`${personas}/prompt-loader.js`)) as PromptLoader;
  const persona = await loader.loadSystemPrompt('ferni', 'voice_agent');
  const base = await loader.loadModelBaseInstructions();
  const system = `${base.trim()}\n\n---\n\n${persona}`;
  if (variant === 'current') {
    const { TURN_STYLE_REMINDER } = (await import(`${personas}/turn-style.js`)) as TurnStyle;
    return { system, reminder: () => TURN_STYLE_REMINDER };
  }
  const shape = (await import(`${personas}/turn-shape.js`)) as TurnShape;
  return {
    system,
    reminder: (history, seed) => {
      const said = history[history.length - 1]?.text ?? '';
      return seed === undefined
        ? shape.reminderForTurn(said)
        : shape.turnShapeFor(said, shape.rngFor(`${seed}:${said}`)).reminder;
    },
  };
}

export type Generate = (
  system: string,
  history: Turn[],
  reminder: string,
  seed?: number
) => Promise<string>;

/**
 * One reply per call, the way the cascade asks: thinking MINIMAL, temperature
 * 0.8, the reminder on the last caller message. `seed` makes a repeat of the
 * same request return the same reply where the model honours it. A reply that
 * never comes back (four tries) is ''.
 */
export function vertexGenerate(
  project: string,
  model = process.env.CASCADE_LLM_MODEL ?? 'gemini-3.5-flash'
): Generate {
  const auth = new GoogleAuth({ scopes: 'https://www.googleapis.com/auth/cloud-platform' });
  const url = `https://aiplatform.googleapis.com/v1/projects/${project}/locations/global/publishers/google/models/${model}:generateContent`;
  return async (system, history, reminder, seed) => {
    const contents = history.map((t, i) => ({
      role: t.who === 'agent' ? 'model' : 'user',
      parts: [{ text: i === history.length - 1 ? `${t.text}\n\n(${reminder})` : t.text }],
    }));
    const body = JSON.stringify(
      withBillingLabels({
        systemInstruction: { parts: [{ text: system }] },
        contents,
        generationConfig: {
          temperature: 0.8,
          maxOutputTokens: 400,
          thinkingConfig: { thinkingLevel: 'MINIMAL' },
          ...(seed === undefined ? {} : { seed }),
        },
      })
    );
    for (let attempt = 0; attempt < 4; attempt++) {
      const token = await auth.getAccessToken();
      const res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body,
      }).catch(() => null);
      if (!res || res.status === 429 || res.status >= 500) {
        await new Promise((r) => {
          setTimeout(r, 1500 * (attempt + 1));
        });
        continue;
      }
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      return (json.candidates?.[0]?.content?.parts ?? [])
        .map((p) => p.text ?? '')
        .join('')
        .trim();
    }
    return '';
  };
}

/** Runs `jobs` with at most `width` in flight; results keep the jobs' order. */
export async function pooled<T>(jobs: Array<() => Promise<T>>, width = 6): Promise<T[]> {
  const out: T[] = new Array(jobs.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(width, jobs.length) }, async () => {
      for (let i = next++; i < jobs.length; i = next++) out[i] = await jobs[i]();
    })
  );
  return out;
}
