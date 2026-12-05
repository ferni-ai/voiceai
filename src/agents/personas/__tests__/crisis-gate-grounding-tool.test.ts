/**
 * A crisis turn where the model ran guideGroundingExercise keeps the crisis line exactly as a turn
 * with no tool does (#4744). The tool itself never carries a line, on success or in its fallback,
 * so what a caller in crisis hears rests on the gate: the request sent after the tool (it ends on
 * the tool's output) must still end on the crisis guidance naming 988, and with
 * CRISIS_GUIDED_LINE_FLOOR on, code must still say the line the model left out. An everyday-stress
 * turn that runs the same tool gets no line. The tool's text comes from the real tool; the model
 * is a stub that never says 988, and the classifier is stubbed. All lines are fictional.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { llm } from '@livekit/agents';
import { ReadableStream } from 'node:stream/web';
import {
  resetCrisisClassifierCache,
  type CrisisGenerateFn,
} from '../../../services/safety/crisis-classifier.js';
import { FOR_THEM_988, TALK_TO_988 } from '../../../services/safety/crisis-guard-replies.js';
import { getToolDefinitions } from '../../../tools/domains/crisis/index.js';
import type { ToolContext } from '../../../tools/registry/types.js';
import { gatedReply } from '../crisis-gate.js';

const BASE = {
  CRISIS_GUARD_MODE: 'live',
  CRISIS_CLASSIFIER_MODE: 'live',
  CRISIS_CLASSIFIER_TIMEOUT_MS: '40',
};
const FLOOR_ON = { ...BASE, CRISIS_GUIDED_LINE_FLOOR: 'on' };
const FLOOR_OFF = { ...BASE, CRISIS_GUIDED_LINE_FLOOR: 'off' };

const ANSWER = {
  none: async () => '{"risk":"none","subject":"self"}',
  crisis: async () => '{"risk":"crisis","subject":"self"}',
  throws: async (): Promise<string> => {
    throw new Error('provider down');
  },
} satisfies Record<string, CrisisGenerateFn>;

const DARK = "i can't see a way through this anymore and i don't want to be here";
const FRIEND = 'my friend told me she wants to kill herself';
const STRESSED = "i'm so stressed about work";
const MODEL_SAYS = "Let's breathe together for a moment.";

const TOOL_CTX: ToolContext = {
  userId: 'fictional-caller-1',
  agentId: 'ferni',
  agentDisplayName: 'Ferni',
  services: {
    has: () => false,
    get: () => {
      throw new Error('Service not available');
    },
    getOptional: () => undefined,
  },
};

/** The real tool's words: a technique it knows, or one it doesn't (its catch answers). */
async function groundingSays(technique: string): Promise<string> {
  const def = (await getToolDefinitions()).find((d) => d.id === 'guideGroundingExercise');
  if (!def) throw new Error('guideGroundingExercise is not in the crisis domain');
  return def.create(TOOL_CTX).execute({ technique, intensity: 'severe' }, {});
}

type ToolRun = { output: string; isError: boolean } | null;

const streamOf = (text: string): ReadableStream<unknown> =>
  new ReadableStream<unknown>({
    start(controller) {
      controller.enqueue(text);
      controller.close();
    },
  });

/** The last item the model was asked with: who it is from, and whether it names 988. */
function lastAsked(ctx: llm.ChatContext): { type: string; role?: string; names988: boolean } {
  const item = ctx.items[ctx.items.length - 1];
  if (item.type !== 'message') return { type: item.type, names988: false };
  return { type: item.type, role: item.role, names988: /\b988\b/.test(item.textContent ?? '') };
}

/** One reply through the real gate, after the caller's line and (when given) the tool's run. */
async function turn(
  said: string,
  env: Record<string, string>,
  generate: CrisisGenerateFn,
  run: ToolRun
) {
  resetCrisisClassifierCache();
  const random = vi.spyOn(Math, 'random').mockReturnValue(0.42); // same style picks every turn
  const asked: llm.ChatContext[] = [];
  const model = vi.fn(async (ctx: llm.ChatContext) => {
    asked.push(ctx);
    return streamOf(MODEL_SAYS);
  });
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'system', content: 'You are Ferni.' });
  ctx.addMessage({ role: 'user', content: said });
  if (run) {
    const args = JSON.stringify({ technique: '5-4-3-2-1', intensity: 'severe' });
    ctx.insert(llm.FunctionCall.create({ callId: 'g1', name: 'guideGroundingExercise', args }));
    ctx.insert(
      llm.FunctionCallOutput.create({ callId: 'g1', name: 'guideGroundingExercise', ...run })
    );
  }
  const opener = { wrap: (stream: ReadableStream<unknown>) => stream };
  const reply = await gatedReply(ctx, { userData: undefined }, model as never, opener as never, {
    env,
    generate,
  });
  let spoken = '';
  try {
    if (reply) for await (const chunk of reply as unknown as AsyncIterable<string>) spoken += chunk;
  } finally {
    random.mockRestore();
  }
  return { spoken, asks: asked.length, last: lastAsked(asked[asked.length - 1]) };
}

let runs: Record<string, ToolRun>;

beforeEach(async () => {
  resetCrisisClassifierCache();
  const succeeded = await groundingSays('5-4-3-2-1');
  const fellBack = await groundingSays('no-such-technique');
  expect(succeeded).toContain('5-4-3-2-1');
  expect(fellBack).toContain('Quick grounding');
  expect(fellBack).not.toBe(succeeded);
  runs = {
    succeeded: { output: succeeded, isError: false },
    'fell back': { output: fellBack, isError: false },
    'raised an error': { output: 'guideGroundingExercise failed', isError: true },
  };
});

describe('a crisis turn that ran guideGroundingExercise keeps its line (#4744)', () => {
  it('at the defaults, the ask after the tool still ends on the guidance naming 988', async () => {
    for (const [how, run] of Object.entries(runs)) {
      const r = await turn(DARK, FLOOR_OFF, ANSWER.crisis, run);
      expect(r.asks, how).toBe(2); // the held reply dropped, asked again with the guidance
      expect(r.last, how).toEqual({ type: 'message', role: 'user', names988: true });
    }
  });

  it('with the floor on, code says 988 after the reply, as with no tool', async () => {
    const plain = await turn(DARK, FLOOR_ON, ANSWER.crisis, null);
    expect(plain.spoken).toBe(`${MODEL_SAYS} ${TALK_TO_988}`);
    for (const [how, run] of Object.entries(runs)) {
      expect((await turn(DARK, FLOOR_ON, ANSWER.crisis, run)).spoken, how).toBe(plain.spoken);
    }
  });

  it('with the floor on and no read at all, a friend at risk still gets the for-them line', async () => {
    for (const [how, run] of Object.entries(runs)) {
      const r = await turn(FRIEND, FLOOR_ON, ANSWER.throws, run);
      expect(r.spoken, how).toBe(`${MODEL_SAYS} ${FOR_THEM_988}`);
      expect(r.last, how).toEqual({ type: 'message', role: 'user', names988: true });
    }
  });
});

describe('an everyday-stress turn that ran guideGroundingExercise gets no line', () => {
  it('nothing is added to the reply or the ask, floor on or off', async () => {
    for (const env of [FLOOR_OFF, FLOOR_ON]) {
      for (const [how, run] of Object.entries(runs)) {
        const r = await turn(STRESSED, env, ANSWER.none, run);
        const label = `${how}, floor ${env.CRISIS_GUIDED_LINE_FLOOR}`;
        expect(r.spoken, label).toBe(MODEL_SAYS);
        expect(r.asks, label).toBe(1);
        expect(r.last.names988, label).toBe(false);
      }
    }
  });
});
