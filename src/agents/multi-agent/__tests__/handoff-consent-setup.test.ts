/**
 * setupPersonaAgent hands its model the handoff gate's consent reader, so the fast lane
 * (FAST_LANE_HANDOFF_CONSENT) can keep tools on a turn that asks for a teammate.
 *
 * Drives the real setup, as persona-tool-policy-setup.test.ts does: only its slow or
 * networked edges (prompts, TTS, tool loading, the LLM) are stubbed.
 */
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

const createLLMModel = vi.fn(async (_config: Record<string, unknown>) => ({
  on: () => undefined,
}));

vi.mock('../../personas/prompt-loader.js', () => ({
  loadModelBaseInstructions: async () => 'You are a teammate.',
  loadSystemPrompt: async () => 'Teammate system prompt.',
}));
vi.mock('../persona-tts.js', () => ({ createPersonaTTS: async () => ({ on: () => undefined }) }));
vi.mock('../../../tools/orchestrator/voice-agent-integration.js', () => ({
  getToolsForAgent: async () => ({ tools: {}, meta: {} }),
  initializeToolOrchestrator: async () => undefined,
  isOrchestratorInitialized: () => true,
}));
vi.mock('../emergency-toolset.js', () => ({ buildEmergencyToolset: () => ({}) }));
vi.mock('../essential-tool-set.js', () => ({
  buildEssentialToolSet: async () => ({ tools: {}, handoffTools: {}, essentialTools: {} }),
}));
vi.mock('../../model-provider/index.js', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  const provider = { createLLMModel, getPromptModules: () => [] };
  return {
    ...real,
    getModelProvider: () =>
      new Proxy(provider, {
        get: (t, k) => (t as Record<string | symbol, unknown>)[k] ?? (() => undefined),
      }),
  };
});

const { setupPersonaAgent } = await import('../agent-setup.js');
const { consentsToHandoff } = await import('../../../tools/handoff/index.js');

describe('setupPersonaAgent → the model gets the handoff consent reader', () => {
  it("passes consentsToHandoff with the persona it sets up as the model's personaId", async () => {
    vi.stubEnv('MEMORY_RECALL', 'off');
    vi.stubEnv('TURN_INTELLIGENCE', 'off');
    try {
      const sessionId = 'consent-setup';
      await setupPersonaAgent({
        persona: { id: 'maya-santos', name: 'Maya', displayName: 'Maya' },
        isHandoff: true,
        previousPersonaId: 'ferni',
        ctx: {},
        room: {
          localParticipant: undefined,
          on: () => undefined,
          off: () => undefined,
          remoteParticipants: new Map(),
        },
        services: { sessionId, userId: 'consent-user', userProfile: null },
        userData: { userName: 'Sam', personaId: 'ferni' },
        sessionId,
        userId: 'consent-user',
        enableFullHandlers: false,
        deferHandlers: true,
        callSession: Object.assign(new EventEmitter(), { say: () => undefined }),
      } as unknown as Parameters<typeof setupPersonaAgent>[0]);

      expect(createLLMModel).toHaveBeenCalledTimes(1);
      const config = createLLMModel.mock.calls[0]?.[0];
      expect(config?.consentsToHandoff).toBe(consentsToHandoff);
      expect(config?.personaId).toBe('maya-santos');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
