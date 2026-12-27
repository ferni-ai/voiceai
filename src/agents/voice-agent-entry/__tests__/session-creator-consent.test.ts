/**
 * createAgentSession hands its model the handoff gate's consent reader, so the fast lane
 * (FAST_LANE_HANDOFF_CONSENT) can keep tools on a turn that asks for a teammate.
 *
 * Drives the real createAgentSession up to its createLLMModel call. Only the slow or
 * networked edges before it (voice, TTS, tool loading, the agent class) are stubbed; the
 * stubbed model stops the run once it has its config, so nothing after it is faked.
 */
import { describe, expect, it, vi } from 'vitest';

const STOP = new Error('stop at the model');
const createLLMModel = vi.fn(async (_config: Record<string, unknown>) => {
  throw STOP;
});

vi.mock('../../model-provider/index.js', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  const provider = { id: 'cartesia-cascade', createLLMModel, getLogPrefix: () => '[test]' };
  return {
    ...real,
    createProviderSTT: () => undefined,
    getModelProvider: () =>
      new Proxy(provider, {
        get: (t, k) => (t as Record<string | symbol, unknown>)[k] ?? (() => undefined),
      }),
  };
});
vi.mock('../session-voice.js', () => ({
  resolveSessionVoice: async () => ({
    voiceConfig: {},
    effectiveVoiceId: 'voice',
    isLocalizedVoice: false,
  }),
}));
vi.mock('../../../speech/voice-manager.js', () => ({
  createPersonaAwareTTS: () => ({ on: () => undefined }),
  getSessionVoiceManager: () => ({ initialize: () => undefined }),
}));
vi.mock('../../../api/session-accent-routes.js', () => ({ registerSessionTTS: () => undefined }));
vi.mock('../../../tools/orchestrator/voice-agent-integration.js', () => ({
  getToolsForAgent: async () => ({
    tools: {},
    meta: { toolCount: 0, mode: 'test', selectionTimeMs: 0 },
  }),
  initializeToolOrchestrator: async () => undefined,
  isOrchestratorInitialized: () => true,
}));
vi.mock('../../personas/ferni-agent.js', () => ({
  FerniAgent: class {
    _instructions = '';
  },
}));
vi.mock('../../outbound-call/call-control.js', () => ({
  createEndCallTool: () => undefined,
  END_CALL: 'endCall',
}));
vi.mock('../constants.js', () => ({ USE_TOOL_GATEWAY: false }));

const { createAgentSession } = await import('../session-creator.js');
const { consentsToHandoff } = await import('../../../tools/handoff/index.js');

describe('createAgentSession → the model gets the handoff consent reader', () => {
  it("passes consentsToHandoff with the session persona as the model's personaId", async () => {
    vi.stubEnv('DISABLE_VAD', 'true');
    try {
      const run = createAgentSession({
        sessionId: 'consent-session',
        sessionPersona: { id: 'ferni', name: 'Ferni' },
        systemPrompt: 'system',
        modelBaseInstructions: 'base',
        userId: 'consent-user',
        userAccent: null,
        userData: {},
        services: { userProfile: null },
        voiceDeps: {},
        metadata: {},
        subscriptionTier: 'free',
        cleanupHandlers: [],
      } as unknown as Parameters<typeof createAgentSession>[0]);

      await expect(run).rejects.toBe(STOP);
      expect(createLLMModel).toHaveBeenCalledTimes(1);
      const config = createLLMModel.mock.calls[0]?.[0];
      expect(config?.consentsToHandoff).toBe(consentsToHandoff);
      expect(config?.personaId).toBe('ferni');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
