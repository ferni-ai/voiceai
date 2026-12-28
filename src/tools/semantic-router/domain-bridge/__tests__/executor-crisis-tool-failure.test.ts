/**
 * ROUTER_STRUCTURED_FAILURE (#4812) on a crisis route: a tool's own { success: false } reaches the
 * caller as the crisis fallback (getCrisisFallbackResponse, the 988 line), spoken at once, never in
 * the tool's words (executor.ts formatExecutionResult). A non-crisis route keeps the tool's own
 * failure.
 *
 * Rows run the real executeDomainTool with their own mappings. Only getTool is replaced, to hand
 * the router a tool outside the result-exempt domains (result-errors.ts), so the structured-failure
 * path runs; the rest of the registry (isResultExempt among it) stays real. The flag is stubbed per
 * test and restored after each.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const routed = vi.hoisted(() => ({ tool: undefined as unknown }));

vi.mock('@livekit/agents', () => ({
  llm: { tool: vi.fn((config: unknown) => config) },
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../../registry/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../registry/index.js')>()),
  getTool: () => routed.tool,
}));

import type { ToolDefinition } from '../../../registry/types.js';
import { executeDomainTool } from '../executor.js';
import { getCrisisFallbackResponse } from '../fallbacks.js';

const TOOL_WORDS = 'The notebook service is resting right now.';
const FAILED = { success: false, error: TOOL_WORDS };

/** A wellness-domain definition (not result-exempt) whose tool returns `result`. */
const returning = (result: unknown): ToolDefinition =>
  ({
    id: 'stubWellnessTool',
    domain: 'wellness',
    create: () => ({ execute: async () => result }),
  }) as unknown as ToolDefinition;

const MAPPINGS = {
  crisis_resources: { domainToolId: 'stubWellnessTool' },
  journal_save: { domainToolId: 'stubWellnessTool' },
};
const context = {
  userId: 'member-test',
  sessionId: 'session-test',
  personaId: 'ferni',
  conversationHistory: [],
  services: null,
};
const route = (semanticToolId: keyof typeof MAPPINGS) =>
  executeDomainTool(semanticToolId, {}, context, MAPPINGS);

afterEach(() => {
  vi.unstubAllEnvs();
  routed.tool = undefined;
});

describe('a crisis route whose tool fails in its own words (ROUTER_STRUCTURED_FAILURE)', () => {
  it('flag on, crisis route: the caller hears the crisis fallback with the 988 line, at once, never the tool words', async () => {
    vi.stubEnv('ROUTER_STRUCTURED_FAILURE', 'on');
    routed.tool = returning(FAILED);

    const result = await route('crisis_resources');

    expect(result.success).toBe(false);
    expect(result.naturalResponse).toBe(getCrisisFallbackResponse());
    expect(result.naturalResponse).toContain('988');
    expect(result.naturalResponse).not.toContain(TOOL_WORDS);
    expect(result.speakImmediately).toBe(true);
  });

  it('flag on, non-crisis route: the same failure keeps the tool words', async () => {
    vi.stubEnv('ROUTER_STRUCTURED_FAILURE', 'on');
    routed.tool = returning(FAILED);

    const result = await route('journal_save');

    expect(result).toMatchObject({
      success: false,
      error: TOOL_WORDS,
      naturalResponse: TOOL_WORDS,
      speakImmediately: true,
    });
  });
});
