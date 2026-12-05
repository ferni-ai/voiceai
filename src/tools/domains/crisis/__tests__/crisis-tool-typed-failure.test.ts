/**
 * CRISIS_TOOL_TYPED_FAILURE (#4744): the four safety tools that catch their own error return the
 * same fallback words, typed as `{ success: false }` when the flag is on. Each error is forced
 * inside the tool's try, so only its catch can answer. The words are pinned as main has them:
 * 988 and the Crisis Text Line where they are today, and no 988 in the grounding fallback.
 * Runs the real tools and, for what the model reads, the SDK's own createToolOutput.
 */
import { createRequire } from 'module';
import { dirname, join } from 'path';
import { pathToFileURL } from 'url';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FLAG_MANIFEST } from '../../../../config/flag-manifest.js';
import { humanTransfer } from '../../../../services/human-transfer/index.js';
import { crisisLines } from '../../../../services/safety/index.js';
import type { Tool, ToolContext, ToolDefinition } from '../../../registry/types.js';
import { getToolDefinitions as humanTransferTools } from '../../human-transfer/index.js';
import { CRISIS_RESOURCES, getToolDefinitions as crisisTools } from '../index.js';

const FLAG = 'CRISIS_TOOL_TYPED_FAILURE';
const L988 = crisisLines.LIFELINE_988;
const CTL = crisisLines.CRISIS_TEXT_LINE;
const THROWS = 'zz-throws-on-read';

/** The fallback words each tool returns today, as written on main. */
const WORDS: Record<ToolId, string> = {
  provideCrisisResources:
    `If you're in crisis or need support right now:\n\n` +
    `📞 **${L988.name}** - Call or text ${L988.phone} (24/7)\n` +
    `📱 **${CTL.name}** - ${CTL.text} (24/7)\n\n` +
    `You don't have to face this alone. These trained professionals are ready to help.`,
  guideGroundingExercise:
    `Let's slow down together.\n\n**Quick grounding: 5-4-3-2-1**\n\n` +
    `1. Name 5 things you can see\n2. Name 4 things you can touch\n` +
    `3. Name 3 things you can hear\n4. Name 2 things you can smell\n` +
    `5. Name 1 thing you can taste\n\nTake your time. I'm here with you.`,
  evaluateHumanTransfer:
    `**Assessment Error** - Returning default crisis resources:\n\n` +
    `📞 **${L988.name}** - Call or text ${L988.phone} (24/7)\n` +
    `📱 **${CTL.name}** - ${CTL.text} (24/7)\n\n` +
    `If there's any concern about safety, please surface these resources to the user.`,
  connectToHumanExpert:
    `I encountered an issue, but here are resources that can help:\n\n` +
    `📞 **${L988.phone}** - Crisis support (24/7)\n` +
    `📱 **211** - Local services\n` +
    `🌐 **psychologytoday.com** - Find therapists\n\n` +
    `I'm still here with you.`,
};
type ToolId =
  | 'provideCrisisResources'
  | 'guideGroundingExercise'
  | 'evaluateHumanTransfer'
  | 'connectToHumanExpert';

const CTX: ToolContext = {
  userId: 'member-test',
  agentId: 'ferni',
  agentDisplayName: 'Ferni',
  services: { has: () => false, get: () => undefined as never, getOptional: () => undefined },
};

async function tool(id: ToolId): Promise<Tool & { execute: (args: unknown) => Promise<unknown> }> {
  const defs: ToolDefinition[] = [...(await crisisTools()), ...(await humanTransferTools())];
  const def = defs.find((d) => d.id === id);
  if (!def) throw new Error(`no tool ${id}`);
  return def.create(CTX) as Tool & { execute: (args: unknown) => Promise<unknown> };
}

/** Runs `id` so that its try throws, then returns what its catch handed back. */
async function failing(id: ToolId): Promise<unknown> {
  const boom = (): never => {
    throw new Error('forced failure');
  };
  switch (id) {
    case 'provideCrisisResources': {
      Object.defineProperty(CRISIS_RESOURCES, THROWS, { get: boom, configurable: true });
      try {
        return await (await tool(id)).execute({ crisisType: THROWS, urgency: 'immediate' });
      } finally {
        Reflect.deleteProperty(CRISIS_RESOURCES, THROWS);
      }
    }
    case 'guideGroundingExercise':
      return (await tool(id)).execute({ technique: 'no-such-technique', intensity: 'severe' });
    case 'evaluateHumanTransfer':
      vi.spyOn(humanTransfer, 'evaluateTransferNeed').mockImplementation(boom);
      return (await tool(id)).execute({ userStatement: 'a fictional line' });
    case 'connectToHumanExpert':
      vi.spyOn(humanTransfer, 'getAvailableServices').mockImplementation(boom);
      return (await tool(id)).execute({ transferType: 'crisis_immediate', userConsent: 'none' });
  }
}

/** One working call per tool. */
const WORKING: Record<ToolId, unknown> = {
  provideCrisisResources: { crisisType: 'suicide-self-harm', urgency: 'soon' },
  guideGroundingExercise: { technique: 'box-breathing', intensity: 'severe' },
  evaluateHumanTransfer: { userStatement: 'work has felt heavy this week' },
  connectToHumanExpert: { transferType: 'therapy', userConsent: 'minimal' },
};

const IDS = Object.keys(WORDS) as ToolId[];

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('a safety tool that fails', () => {
  it('each tool, flag off: a throw returns the words alone, as on main', async () => {
    vi.stubEnv(FLAG, 'off');
    for (const id of IDS) expect(await failing(id), id).toBe(WORDS[id]);
  });

  it('each tool, flag on: a throw returns success false with the same words', async () => {
    vi.stubEnv(FLAG, 'on');
    for (const id of IDS) {
      expect(await failing(id), id).toEqual({ success: false, error: WORDS[id] });
    }
  });

  it('the fallbacks that carry 988 keep it, flag on and off; grounding has none, as on main', () => {
    for (const id of IDS) {
      const has988 = WORDS[id].includes(`${L988.phone}`);
      expect(has988, id).toBe(id !== 'guideGroundingExercise');
    }
    expect(WORDS.provideCrisisResources).toContain(CTL.text);
    expect(WORDS.evaluateHumanTransfer).toContain(CTL.text);
  });

  it('the flag is off unless set', () => {
    expect(FLAG_MANIFEST[FLAG].default).toBe('off');
  });
});

describe('a safety tool that works', () => {
  it('each tool: the same result with the flag on and off', async () => {
    for (const id of IDS) {
      vi.stubEnv(FLAG, 'off');
      const off = await (await tool(id)).execute(WORKING[id]);
      vi.stubEnv(FLAG, 'on');
      const on = await (await tool(id)).execute(WORKING[id]);
      expect(typeof off, id).toBe('string');
      expect(on, id).toBe(off);
    }
  });
});

describe('what the model reads', () => {
  type Out = { toolCallOutput?: { output: string; isError: boolean } };
  async function sdkOutput(name: string, output: unknown): Promise<Out> {
    const dist = dirname(createRequire(import.meta.url).resolve('@livekit/agents'));
    const { createToolOutput } = (await import(
      pathToFileURL(join(dist, 'voice', 'generation.js')).href
    )) as { createToolOutput: (p: unknown) => Out };
    const toolCall = { type: 'function_call', callId: 'call-1', name, args: '{}' };
    return createToolOutput({ toolCall, output });
  }

  it('each tool, flag on: through the SDK the failure reaches the model with its words, not as an error', async () => {
    vi.stubEnv(FLAG, 'on');
    for (const id of IDS) {
      const out = await sdkOutput(id, await failing(id));
      expect(out.toolCallOutput?.isError, id).toBe(false);
      expect(JSON.parse(out.toolCallOutput?.output ?? 'null'), id).toEqual({
        success: false,
        error: WORDS[id],
      });
      if (id !== 'guideGroundingExercise')
        expect(out.toolCallOutput?.output, id).toContain(L988.phone);
    }
  });
});
