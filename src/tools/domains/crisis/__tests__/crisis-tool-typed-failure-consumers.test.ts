/**
 * CRISIS_TOOL_TYPED_FAILURE (#4744) at the consumers that turn a routed result into speech: the
 * real startSemanticRouting and startIntelligentRouting (execute) → applyRoutingResult, and
 * runFTISRouting → convertToSemanticRoutingResult. With the flag on, a failing safety tool's words
 * (988 line kept) are what the caller hears, with success false, and both semantic routers mark the
 * tool done so the model's own call doesn't run it again. With the flag off, all are as on main.
 * The route, the decision and the classifier are stubs that pick the tool; the domain bridge, FTIS
 * executor and safety tools are real, each tool failing in its try. Any other tool's failure stays
 * on main's path at every consumer, flag on or off.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  convertToSemanticRoutingResult,
  runFTISRouting,
} from '../../../../agents/processors/tool-routing-integration.js';
import { toolRegistry } from '../../../registry/index.js';
import {
  executeDomainTool,
  registerMapping,
} from '../../../semantic-router/domain-bridge/index.js';
import {
  initializeIntelligentRouter,
  startIntelligentRouting,
} from '../../../semantic-router/integration/intelligent-router-integration.js';
import {
  applyRoutingResult,
  startSemanticRouting,
} from '../../../semantic-router/integration/turn-processor-integration.js';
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

const h = vi.hoisted(() => ({
  intent: '',
  args: {} as Record<string, unknown>,
  marks: [] as string[],
  throws: false,
}));

vi.mock('../../../semantic-router/integration/init.js', () => ({
  initializeSemanticRouter: async () => undefined,
}));
vi.mock('../../../semantic-router/config.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isSemanticRoutingEnabled: () => true,
}));
vi.mock('../../../semantic-router/router.js', () => ({
  createSemanticRouter: () => ({}),
  routeUserInput: async () => ({
    action: { type: 'execute' },
    matches: [
      { toolId: h.intent, confidence: 0.97, layerScores: { pattern: 1 }, extractedArgs: h.args },
    ],
  }),
}));
vi.mock('../../../semantic-router/integration/sota-integration.js', () => ({
  applySOTAPreRouting: async () => {
    throw new Error('not under test');
  },
  applySOTAConfidenceAdjustments: (matches: unknown) => matches,
  recordSOTAOutcome: () => undefined,
}));
vi.mock('../../../semantic-router/integration/routed-turn.js', () => {
  const metrics = new Proxy({}, { get: () => () => undefined });
  return { startRoutedTurn: () => metrics, recordRoutedTurn: () => 'event-1' };
});
vi.mock('../../../semantic-router/integration/routing-analytics.js', () => ({
  recordRoutingOutcome: () => undefined,
}));
vi.mock('../../../../agents/shared/sanitizer/index.js', () => ({
  markToolExecutedBySemanticRouter: (sessionId: string, toolId: string) => {
    h.marks.push(`${sessionId}:${toolId}`);
  },
}));
vi.mock('../../../semantic-router/registry.js', () => ({
  getToolRegistry: () => ({ getAll: () => [], get: () => undefined }),
}));
vi.mock('../../../../config/gemini-config.js', () => ({ isGeminiConfigured: () => false }));
vi.mock('../../../semantic-router/advanced/intelligent/index.js', () => ({
  initializeIntelligentOrchestrator: () => ({
    initialize: async () => undefined,
    route: async () => ({
      rawResults: {},
      timing: {},
      decidedBy: 'classifier',
      action: 'execute',
      toolId: h.intent,
      args: h.args,
      confidence: 0.97,
    }),
  }),
  getIntelligentOrchestrator: () => undefined,
  createGeminiProvider: () => undefined,
  createOpenAIProvider: () => undefined,
}));
vi.mock('../../../../config/tool-config.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isFtisEnabled: () => true,
}));
vi.mock('../../../semantic-router/advanced/intelligent/hierarchical-classifier.js', () => ({
  isHierarchicalClassifierAvailable: () => true,
  initializeHierarchicalClassifier: async () => undefined,
  classifyHierarchicalSafe: () => ({
    latencyMs: 1,
    predictions: [
      {
        domain: 'crisis',
        metaTool: h.intent,
        domainConfidence: 0.99,
        metaToolConfidence: 0.99,
        combinedConfidence: 0.98,
      },
    ],
  }),
}));

/** The router intents mapped to the three safety tools (mappings-core.ts). */
const ROUTED: ReadonlyArray<[intent: string, id: ToolId]> = [
  ['crisis_support', 'provideCrisisResources'],
  ['evaluate_human_transfer', 'evaluateHumanTransfer'],
  ['connect_to_human_expert', 'connectToHumanExpert'],
];

const LINE = 'a fictional line';
const SESSION = { userId: 'member-test', sessionId: 'session-test-2', personaId: 'ferni' };

/** A fictional non-safety tool that fails: returns a typed failure, or throws when h.throws. */
const OTHER = { intent: 'fictional_failing_intent', id: 'fictionalFailingTool' };
const OTHER_FAILURE = { success: false, error: 'a fictional failure' };

beforeAll(async () => {
  toolRegistry.registerAll([...(await crisisTools()), ...(await humanTransferTools())]);
  toolRegistry.register({
    id: OTHER.id,
    name: OTHER.id,
    description: 'test only',
    domain: 'habits',
    create: () => ({
      execute: async () => {
        if (h.throws) throw new Error('a fictional throw');
        return { ...OTHER_FAILURE };
      },
    }),
  } as never);
  registerMapping(OTHER.intent, { domainToolId: OTHER.id });
  await initializeIntelligentRouter();
});

beforeEach(() => {
  h.marks.length = 0;
  h.throws = false;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Runs `route` with `id` failing in its try, picked by both stubs as `intent`. */
async function failing<T>(intent: string, id: ToolId, route: () => Promise<T>): Promise<T> {
  h.intent = intent;
  h.args = FAILING_ARGS[id];
  const restore = forceFailure(id);
  try {
    return await route();
  } finally {
    restore();
  }
}

const CTX = { ...SESSION, conversationHistory: [], recentTools: [], autoExecuteCheck: null };

/** Each semantic router on the turn path, as the turn reads its result. */
const SEMANTIC = [
  ['semantic router', startSemanticRouting],
  ['intelligent router', startIntelligentRouting],
] as const;

async function viaSemantic(start: (typeof SEMANTIC)[number][1], intent: string, id: ToolId) {
  const routed = await failing(intent, id, () => start(LINE, CTX));
  return { routed, spoken: applyRoutingResult(routed, { crisisDetected: false, latencyMs: 1 }) };
}

async function viaFtis(intent: string, id: ToolId) {
  const ftis = await failing(intent, id, () =>
    runFTISRouting(LINE, { ...SESSION, autoExecuteCheck: null })
  );
  return { ftis, spoken: convertToSemanticRoutingResult(ftis) };
}

describe.each(SEMANTIC)('a failing safety tool auto-executed by the %s', (_name, start) => {
  it('flag on: the turn speaks its fallback words with the 988 line, success false, marked done', async () => {
    vi.stubEnv(FLAG, 'on');
    for (const [intent, id] of ROUTED) {
      const { spoken } = await viaSemantic(start, intent, id);
      expect(spoken.bypassLLM, intent).toBe(true);
      expect(spoken.toolResult, intent).toEqual({
        toolId: intent,
        output: WORDS[id],
        success: false,
        speakableResponse: WORDS[id],
      });
      expect(spoken.toolResult?.speakableResponse, intent).toContain(L988.phone);
      expect(spoken.toolResult?.speakableResponse, intent).not.toContain('[object Object]');
    }
    expect(h.marks).toEqual(ROUTED.map(([intent]) => `${SESSION.sessionId}:${intent}`));
  });

  it('flag off: the turn speaks its fallback words with success true, as on main', async () => {
    vi.stubEnv(FLAG, 'off');
    for (const [intent, id] of ROUTED) {
      const { routed, spoken } = await viaSemantic(start, intent, id);
      expect(routed, intent).toMatchObject({ executed: true, output: WORDS[id] });
      expect(routed.spokenFailure, intent).toBeUndefined();
      expect(spoken.bypassLLM, intent).toBe(true);
      expect(spoken.toolResult, intent).toEqual({
        toolId: intent,
        output: WORDS[id],
        success: true,
        speakableResponse: WORDS[id],
      });
    }
    expect(h.marks).toEqual(ROUTED.map(([intent]) => `${SESSION.sessionId}:${intent}`));
  });
});

describe('a failing safety tool executed directly by FTIS', () => {
  it('flag on: the turn speaks its fallback words with the 988 line, success false', async () => {
    vi.stubEnv(FLAG, 'on');
    for (const [intent, id] of ROUTED) {
      const { ftis, spoken } = await viaFtis(intent, id);
      expect(ftis.error, intent).toBeUndefined();
      expect(spoken.bypassLLM, intent).toBe(true);
      expect(spoken.toolResult, intent).toEqual({
        toolId: id,
        output: WORDS[id],
        success: false,
        speakableResponse: WORDS[id],
      });
      expect(spoken.toolResult?.speakableResponse, intent).toContain(L988.phone);
      expect(spoken.toolResult?.speakableResponse, intent).not.toContain('Done!');
    }
  });

  it('flag off: the turn speaks its fallback words with success true, as on main', async () => {
    vi.stubEnv(FLAG, 'off');
    for (const [intent, id] of ROUTED) {
      const { ftis, spoken } = await viaFtis(intent, id);
      expect(ftis, intent).toMatchObject({ attempted: true, bypassLLM: true, error: undefined });
      expect(spoken.bypassLLM, intent).toBe(true);
      expect(spoken.toolResult, intent).toEqual({
        toolId: id,
        output: WORDS[id],
        success: true,
        speakableResponse: WORDS[id],
      });
    }
  });
});

/** The non-safety tool's failure through `route`, picked by every stub. */
async function otherFailing<T>(route: () => Promise<T>): Promise<T> {
  h.intent = OTHER.intent;
  h.args = {};
  return route();
}

describe.each(SEMANTIC)('a failing non-safety tool auto-executed by the %s', (_name, start) => {
  it('flag on or off: its returned failure is spoken as on main, with no spokenFailure', async () => {
    for (const flag of ['on', 'off']) {
      vi.stubEnv(FLAG, flag);
      h.marks.length = 0;
      const routed = await otherFailing(() => start(LINE, CTX));
      const spoken = applyRoutingResult(routed, { crisisDetected: false, latencyMs: 1 });
      // Main reads any object result as a success and says String(result) (#4812).
      expect(routed, flag).toMatchObject({ executed: true, output: '[object Object]' });
      expect(routed.spokenFailure, flag).toBeUndefined();
      expect(spoken.toolResult, flag).toEqual({
        toolId: OTHER.intent,
        output: '[object Object]',
        success: true,
        speakableResponse: '[object Object]',
      });
      expect(h.marks, flag).toEqual([`${SESSION.sessionId}:${OTHER.intent}`]);
    }
  });

  it('with ROUTER_STRUCTURED_FAILURE on too: its returned failure is not spoken and not marked done', async () => {
    vi.stubEnv(FLAG, 'on');
    vi.stubEnv('ROUTER_STRUCTURED_FAILURE', 'on');
    const bridged = await executeDomainTool(OTHER.intent, {}, { ...CTX, services: null });
    expect(bridged).toMatchObject({ success: false, error: OTHER_FAILURE.error });
    expect(bridged.spokenFailure).toBeUndefined();
    const routed = await otherFailing(() => start(LINE, CTX));
    const spoken = applyRoutingResult(routed, { crisisDetected: false, latencyMs: 1 });
    // A failure in its own words (#4812), never a safety tool's spokenFailure (#4744).
    expect(routed).toMatchObject({ executed: false });
    expect([routed.error, routed.output]).toContain(OTHER_FAILURE.error);
    expect(routed.spokenFailure).toBeUndefined();
    expect(spoken).toMatchObject({ bypassLLM: false });
    expect(spoken.toolResult).toBeUndefined();
    expect(h.marks).toEqual([]);
  });

  it('flag on or off: its thrown failure is not spoken and not marked done', async () => {
    h.throws = true;
    for (const flag of ['on', 'off']) {
      vi.stubEnv(FLAG, flag);
      const routed = await otherFailing(() => start(LINE, CTX));
      const spoken = applyRoutingResult(routed, { crisisDetected: false, latencyMs: 1 });
      expect(routed, flag).toMatchObject({ executed: false });
      expect(routed.spokenFailure, flag).toBeUndefined();
      expect(spoken, flag).toMatchObject({ bypassLLM: false });
      expect(spoken.toolResult, flag).toBeUndefined();
    }
    expect(h.marks).toEqual([]);
  });
});

describe('a failing non-safety tool executed directly by FTIS', () => {
  it('flag on or off: its returned failure goes back to the model, as on main', async () => {
    for (const flag of ['on', 'off']) {
      vi.stubEnv(FLAG, flag);
      const ftis = await otherFailing(() =>
        runFTISRouting(LINE, { ...SESSION, autoExecuteCheck: null })
      );
      expect(ftis, flag).toMatchObject({
        attempted: true,
        bypassLLM: false,
        toolResult: undefined,
        error: OTHER_FAILURE.error,
      });
      expect(convertToSemanticRoutingResult(ftis), flag).toMatchObject({
        routed: false,
        bypassLLM: false,
      });
    }
  });
});
