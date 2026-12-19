/**
 * 211 is offered by calling 211. The text short code is state-specific, so a national reply
 * that tells everyone to text their ZIP to it sends some callers to a number that does not
 * answer them (#4911). These rows pin the contact in the crisis tool's table and in the three
 * replies that used to add the text route.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../../utils/safe-logger.js', () => {
  const log = (): Record<string, unknown> => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(() => log()),
  });
  return { getLogger: log, safeLog: log, createLogger: log };
});

vi.mock('@livekit/agents', () => ({
  llm: { tool: vi.fn((config) => ({ execute: config.execute })) },
}));

import type { ToolContext } from '../../../registry/types.js';
import { CRISIS_RESOURCES, getToolDefinitions } from '../index.js';

const TEXT_ROUTE = /898211|text (?:your )?zip/i;

const ctx: ToolContext = {
  userId: 'test-user-211',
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

async function reply(toolId: string, args: Record<string, string>): Promise<string> {
  const def = (await getToolDefinitions()).find((t) => t.id === toolId);
  if (!def) throw new Error(`no tool ${toolId}`);
  return String(await (def.create(ctx) as { execute: (a: unknown) => unknown }).execute(args));
}

describe('211 contact (#4911)', () => {
  it('the financial-crisis entry offers 211 by phone only', () => {
    const primary = CRISIS_RESOURCES['financial-crisis']?.primary;
    expect(primary?.name).toBe('211');
    expect(primary?.contact).toBe('Call 211');
  });

  it.each([
    ['findSafeResources', { needType: 'general', urgency: 'immediate' }],
    ['findSafeResources', { needType: 'shelter', urgency: 'soon' }],
    ['findFinancialAssistance', { needType: 'rent', urgency: 'this-week' }],
    ['provideCrisisResources', { crisisType: 'financial-crisis', urgency: 'immediate' }],
  ])('%s %j names 211 and no text route', async (toolId, args) => {
    const text = await reply(toolId, args);
    expect(text).toMatch(/\b211\b/);
    expect(text).not.toMatch(TEXT_ROUTE);
  });
});
