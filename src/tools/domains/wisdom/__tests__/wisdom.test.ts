/**
 * Wisdom Domain Tools Tests
 *
 * Tests for quotes, principles, and historical perspective tools.
 *
 * Run with: npx vitest run src/tools/domains/wisdom/__tests__/wisdom.test.ts
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../utils/safe-logger.js', () => ({
  getLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(() => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() })),
  }),
  safeLog: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(() => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() })),
  }),
}));

vi.mock('@livekit/agents', () => ({
  llm: {
    tool: vi.fn((config) => ({
      description: config.description,
      parameters: config.parameters,
      execute: config.execute,
    })),
  },
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import type { ToolContext, ToolDefinition } from '../../../registry/types.js';
import { getToolDefinitions } from '../index.js';
import { createWisdomTools } from '../wisdom.js';

function createMockContext(): ToolContext {
  return {
    userId: 'test-user-123',
    agentId: 'nayan',
    agentDisplayName: 'Nayan',
    services: {
      has: () => false,
      get: () => {
        throw new Error('Service not available');
      },
      getOptional: () => undefined,
    },
  };
}

describe('Wisdom Domain Tools', () => {
  let toolDefinitions: ToolDefinition[];
  let mockContext: ToolContext;

  beforeEach(async () => {
    vi.clearAllMocks();
    toolDefinitions = await getToolDefinitions();
    mockContext = createMockContext();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Tool Loading', () => {
    it('should load tool definitions', async () => {
      expect(toolDefinitions).toBeDefined();
      expect(Array.isArray(toolDefinitions)).toBe(true);
      expect(toolDefinitions.length).toBeGreaterThan(0);
    });
    it('should have correct domain', () => {
      for (const tool of toolDefinitions) {
        expect(tool.domain).toBe('wisdom');
      }
    });
  });

  describe('createWisdomTools', () => {
    it('returns the seven tools under keys its return type names', () => {
      const tools = createWisdomTools();
      expect(Object.keys(tools).sort()).toEqual([
        'getBogleQuote',
        'getCostImpact',
        'getCrashPerspective',
        'getLifeWisdom',
        'getResearchInsight',
        'getThisDayInHistory',
        'getWisdomQuote',
      ]);
      // Callers read tools by name, so a mistyped key must fail type-checking. A widened
      // Record<string, ...> return type would accept it and yield undefined at run time.
      // @ts-expect-error -- not a wisdom tool key
      expect(tools.getWisdomQuotes).toBeUndefined();
    });
  });

  describe('Tool Creation', () => {
    it('should create tool instances', () => {
      for (const toolDef of toolDefinitions) {
        const tool = toolDef.create(mockContext);
        expect(tool).toBeDefined();
        expect(typeof tool.execute).toBe('function');
      }
    });
  });
});
