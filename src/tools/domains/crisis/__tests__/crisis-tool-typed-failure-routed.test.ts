/**
 * CRISIS_TOOL_TYPED_FAILURE (#4744) on the two paths that speak a tool's result without the model:
 * the semantic router (executeDomainTool, real mappings) and FTIS (executeDirectFromClassification).
 * A failing safety tool's typed failure is spoken as its fallback words, 988 line included, with
 * success false: never "[object Object]" or "Done!". Flag off, both paths are as on main. The real
 * tool definitions are registered in the real registry, and each failure is forced in the tool's try.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { executeDirectFromClassification } from '../../../intelligence/tool-executor.js';
import { toolRegistry } from '../../../registry/index.js';
import { executeDomainTool } from '../../../semantic-router/domain-bridge/index.js';
import { getToolDefinitions as humanTransferTools } from '../../human-transfer/index.js';
import { getToolDefinitions as crisisTools } from '../index.js';
import {
  FAILING_ARGS,
  FLAG,
  forceFailure,
  L988,
  WORDS,
  type ToolId,
} from './safety-tool-failures.js';

/** The router intents mapped to the three safety tools (mappings-core.ts). */
const ROUTED: ReadonlyArray<[intent: string, id: ToolId]> = [
  ['crisis_support', 'provideCrisisResources'],
  ['evaluate_human_transfer', 'evaluateHumanTransfer'],
  ['connect_to_human_expert', 'connectToHumanExpert'],
];

const SESSION = { userId: 'member-test', sessionId: 'session-test-1', personaId: 'ferni' };

beforeAll(async () => {
  toolRegistry.registerAll([...(await crisisTools()), ...(await humanTransferTools())]);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function viaRouter(intent: string, id: ToolId) {
  const restore = forceFailure(id);
  try {
    const ctx = { ...SESSION, conversationHistory: [], services: null };
    return await executeDomainTool(intent, FAILING_ARGS[id], ctx);
  } finally {
    restore();
  }
}

async function viaFtis(intent: string, id: ToolId) {
  const restore = forceFailure(id);
  try {
    const classification = { fineCategory: intent, toolIds: [intent], combinedConfidence: 0.99 };
    return await executeDirectFromClassification(classification, 'a fictional line', SESSION);
  } finally {
    restore();
  }
}

describe('a failing safety tool reached through the semantic router', () => {
  it('flag on: each speaks its fallback words with the 988 line, success false', async () => {
    vi.stubEnv(FLAG, 'on');
    for (const [intent, id] of ROUTED) {
      const out = await viaRouter(intent, id);
      expect(out.naturalResponse, intent).toBe(WORDS[id]);
      expect(out.naturalResponse, intent).toContain(L988.phone);
      expect(out.naturalResponse, intent).not.toContain('[object Object]');
      expect(out.success, intent).toBe(false);
      expect(out.error, intent).toBe(WORDS[id]);
    }
  });

  it('flag off: each speaks its fallback words with success true, as on main', async () => {
    vi.stubEnv(FLAG, 'off');
    for (const [intent, id] of ROUTED) {
      const out = await viaRouter(intent, id);
      expect(out, intent).toEqual({
        success: true,
        naturalResponse: WORDS[id],
        speakImmediately: true,
        data: { result: WORDS[id] },
      });
    }
  });
});

describe('a failing safety tool reached through FTIS', () => {
  it('flag on: each carries its fallback words with the 988 line, success false', async () => {
    vi.stubEnv(FLAG, 'on');
    for (const [intent, id] of ROUTED) {
      const out = await viaFtis(intent, id);
      expect(out.toolId, intent).toBe(id);
      expect(out.naturalResponse, intent).toBe(WORDS[id]);
      expect(out.naturalResponse, intent).toContain(L988.phone);
      expect(out.naturalResponse, intent).not.toContain('Done!');
      expect(out.success, intent).toBe(false);
    }
  });

  it('flag off: each carries its fallback words with success true, as on main', async () => {
    vi.stubEnv(FLAG, 'off');
    for (const [intent, id] of ROUTED) {
      const out = await viaFtis(intent, id);
      expect(out, intent).toMatchObject({
        success: true,
        toolId: id,
        naturalResponse: WORDS[id],
        rawResult: WORDS[id],
        bypassLLM: true,
      });
    }
  });
});
