/**
 * Crisis Domain-Bridge Mappings & Safety Fallback Tests (VT-01)
 *
 * Verifies:
 * 1. Every `crisis_*` mapping in TOOL_MAPPINGS resolves to a real registered
 *    crisis domain tool in `toolRegistry` (no dead/phantom tool IDs).
 * 2. Every remapped `crisis_*` tool executes cleanly end-to-end with default
 *    and custom arguments.
 * 3. `executeDomainTool` NEVER returns `success: true` when a crisis tool fails
 *    to resolve or execute, and always surfaces 988 Suicide & Crisis Lifeline guidance.
 * 4. `fallbacks.ts` provides explicit 988 Suicide & Crisis Lifeline fallback
 *    handling with precedence over generic categories.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@livekit/agents', () => ({
  llm: { tool: vi.fn((config: unknown) => config) },
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { getToolDefinitions as getCrisisToolDefinitions } from '../../../domains/crisis/index.js';
import { getTool as getDomainTool, toolRegistry } from '../../../registry/index.js';
import type { ToolDefinition } from '../../../registry/types.js';
import { executeDomainTool as executeDomainToolWithMap } from '../executor.js';
import {
  FALLBACK_RESPONSES,
  generateFallbackResponse,
  getCrisisFallbackResponse,
} from '../fallbacks.js';
import { executeDomainTool, getAllMappings, transformArguments } from '../index.js';
import { PRODUCTIVITY_MAPPINGS } from '../mappings-productivity.js';

const CONTEXT = {
  userId: 'user-crisis-test',
  sessionId: 'session-crisis-test',
  personaId: 'ferni',
  conversationHistory: [],
  services: null,
};

const SIX_PRODUCTIVITY_CRISIS_IDS = [
  'crisis_detect',
  'crisis_resources',
  'crisis_safety_plan',
  'crisis_grounding',
  'crisis_check_in',
  'crisis_professional',
] as const;

const DEAD_CRISIS_TOOL_IDS = [
  'detectCrisis',
  'getCrisisResources',
  'getSafetyPlan',
  'crisisGrounding',
  'crisisCheckIn',
  'findProfessionalHelp',
];

async function registerRealCrisisDomain(): Promise<void> {
  toolRegistry.clear();
  toolRegistry.registerAll(await getCrisisToolDefinitions());
}

describe('crisis domain-bridge mappings (VT-01)', () => {
  beforeEach(async () => {
    await registerRealCrisisDomain();
  });

  afterEach(() => {
    toolRegistry.clear();
  });

  describe('registry resolution', () => {
    it('maps every crisis_* entry in TOOL_MAPPINGS to a real registered crisis domain tool', () => {
      const mappings = getAllMappings();
      const crisisEntries = Object.entries(mappings).filter(([id]) => id.startsWith('crisis_'));

      expect(crisisEntries.length).toBeGreaterThanOrEqual(SIX_PRODUCTIVITY_CRISIS_IDS.length);

      for (const [semanticToolId, mapping] of crisisEntries) {
        const registered = getDomainTool(mapping.domainToolId);
        expect(registered, `${semanticToolId} -> ${mapping.domainToolId}`).toBeDefined();
        expect(registered?.domain, semanticToolId).toBe('crisis');
        expect(DEAD_CRISIS_TOOL_IDS).not.toContain(mapping.domainToolId);
      }
    });

    it('remaps all 6 productivity crisis_* keys to concrete registered crisis tool IDs', () => {
      expect(PRODUCTIVITY_MAPPINGS.crisis_detect.domainToolId).toBe('provideCrisisResources');
      expect(PRODUCTIVITY_MAPPINGS.crisis_resources.domainToolId).toBe('provideCrisisResources');
      expect(PRODUCTIVITY_MAPPINGS.crisis_safety_plan.domainToolId).toBe('createSafetyPlan');
      expect(PRODUCTIVITY_MAPPINGS.crisis_grounding.domainToolId).toBe('guideGroundingExercise');
      expect(PRODUCTIVITY_MAPPINGS.crisis_check_in.domainToolId).toBe('deEscalateAnxiety');
      expect(PRODUCTIVITY_MAPPINGS.crisis_professional.domainToolId).toBe('findSafeResources');
    });
  });

  describe('argument normalization and live tool execution', () => {
    it.each(SIX_PRODUCTIVITY_CRISIS_IDS)(
      'executes %s end-to-end with empty arguments without failing',
      async (semanticToolId) => {
        const result = await executeDomainTool(semanticToolId, {}, CONTEXT);

        expect(result.success).toBe(true);
        expect(result.speakImmediately).toBe(true);
        expect(result.naturalResponse).toBeTruthy();
        expect(result.naturalResponse?.trim().length).toBeGreaterThan(20);
      }
    );

    it('surfaces 988 Suicide & Crisis Lifeline for crisis_detect and crisis_resources', async () => {
      const detectResult = await executeDomainTool(
        'crisis_detect',
        { text: 'I feel hopeless', urgencyLevel: 'high' },
        CONTEXT
      );
      expect(detectResult.success).toBe(true);
      expect(detectResult.naturalResponse).toContain('988 Suicide & Crisis Lifeline');
      expect(detectResult.naturalResponse).toContain('988');

      const resourcesResult = await executeDomainTool(
        'crisis_resources',
        { situation: 'suicidal-thoughts', urgency: 'soon' },
        CONTEXT
      );
      expect(resourcesResult.success).toBe(true);
      expect(resourcesResult.naturalResponse).toContain('988 Suicide & Crisis Lifeline');
      expect(resourcesResult.naturalResponse).toContain('741741');
    });

    it('transforms crisis_safety_plan, crisis_grounding, crisis_check_in, and crisis_professional args safely', async () => {
      expect(transformArguments('crisis_safety_plan', {})).toEqual({
        context: 'general',
        step: 'overview',
      });
      const safetyPlan = await executeDomainTool(
        'crisis_safety_plan',
        { context: 'mental-health', step: 'professional-contacts' },
        CONTEXT
      );
      expect(safetyPlan.success).toBe(true);
      expect(safetyPlan.naturalResponse).toContain('988 Suicide & Crisis Lifeline');

      expect(transformArguments('crisis_grounding', { intensity: 'severe' })).toEqual({
        technique: '5-4-3-2-1',
        intensity: 'severe',
      });
      const grounding = await executeDomainTool(
        'crisis_grounding',
        { technique: 'box-breathing', intensity: 'severe' },
        CONTEXT
      );
      expect(grounding.success).toBe(true);
      expect(grounding.naturalResponse).toContain('Box Breathing');

      expect(
        transformArguments('crisis_check_in', {
          symptoms: ['racing-heart', 'not-a-symptom'],
          duration: 'recurring',
        })
      ).toEqual({
        symptoms: ['racing-heart'],
        duration: 'recurring',
      });
      const checkIn = await executeDomainTool(
        'crisis_check_in',
        { symptoms: ['racing-heart'], duration: 'just-started' },
        CONTEXT
      );
      expect(checkIn.success).toBe(true);
      expect(checkIn.naturalResponse).toContain('survival mode');

      expect(transformArguments('crisis_professional', { need: 'domestic violence' })).toEqual({
        needType: 'domestic-violence-shelter',
        urgency: 'soon',
      });
      expect(transformArguments('crisis_professional', { need: 'therapy' })).toEqual({
        needType: 'mental-health-services',
        urgency: 'soon',
      });
      const professional = await executeDomainTool(
        'crisis_professional',
        { need: 'counseling', urgency: 'immediate' },
        CONTEXT
      );
      expect(professional.success).toBe(true);
      expect(professional.naturalResponse).toContain('Mental Health Services');
    });
  });

  describe('executor failure handling for crisis tools', () => {
    it.each([...SIX_PRODUCTIVITY_CRISIS_IDS, 'crisis_support', 'quick_crisis_resources'])(
      'returns success: false with 988 Suicide & Crisis Lifeline guidance when %s is missing from registry',
      async (semanticToolId) => {
        toolRegistry.clear();

        const result = await executeDomainTool(semanticToolId, {}, CONTEXT);

        expect(result.success).toBe(false);
        expect(result.error).toBeTruthy();
        expect(result.speakImmediately).toBe(true);
        expect(result.naturalResponse).toContain('988 Suicide & Crisis Lifeline');
        expect(result.naturalResponse).toContain('988');
        expect(result.naturalResponse).toContain('741741');
        expect(result.data).toMatchObject({
          fallback: true,
          crisisFallback: true,
          semanticToolId,
        });
      }
    );

    it('returns success: false with 988 guidance when a crisis_* tool has no mapping', async () => {
      const result = await executeDomainTool('crisis_unmapped_tool', {}, CONTEXT);

      expect(result.success).toBe(false);
      expect(result.speakImmediately).toBe(true);
      expect(result.naturalResponse).toContain('988 Suicide & Crisis Lifeline');
      expect(result.naturalResponse).toContain('988');
    });

    it('returns success: false with 988 guidance when a crisis domain tool throws during execution', async () => {
      toolRegistry.clear();
      const throwingTool: ToolDefinition = {
        id: 'provideCrisisResources',
        name: 'Throwing Crisis Tool',
        description: 'Simulates runtime failure',
        domain: 'crisis',
        create: () => ({
          description: 'throws',
          execute: async () => {
            throw new Error('upstream failure');
          },
        }),
      };
      toolRegistry.register(throwingTool);

      const result = await executeDomainTool('crisis_resources', {}, CONTEXT);

      expect(result.success).toBe(false);
      expect(result.error).toContain('upstream failure');
      expect(result.speakImmediately).toBe(true);
      expect(result.naturalResponse).toContain('988 Suicide & Crisis Lifeline');
      expect(result.naturalResponse).toContain('988');
    });

    it('returns success: false with 988 guidance when a crisis domain tool returns an empty string', async () => {
      toolRegistry.clear();
      const emptyTool: ToolDefinition = {
        id: 'createSafetyPlan',
        name: 'Empty Crisis Tool',
        description: 'Simulates empty response',
        domain: 'crisis',
        create: () => ({
          description: 'empty',
          execute: async () => '   ',
        }),
      };
      toolRegistry.register(emptyTool);

      const result = await executeDomainTool('crisis_safety_plan', {}, CONTEXT);

      expect(result.success).toBe(false);
      expect(result.speakImmediately).toBe(true);
      expect(result.naturalResponse).toContain('988 Suicide & Crisis Lifeline');
      expect(result.naturalResponse).toContain('988');
    });

    it('returns success: false with 988 guidance when a crisis tool instance has no execute method', async () => {
      toolRegistry.clear();
      const brokenInstance = { description: 'missing execute' } as unknown as ReturnType<
        ToolDefinition['create']
      >;
      const brokenTool: ToolDefinition = {
        id: 'provideCrisisResources',
        name: 'Broken Crisis Tool',
        description: 'Missing execute',
        domain: 'crisis',
        create: () => brokenInstance,
      };
      toolRegistry.register(brokenTool);

      const result = await executeDomainTool('crisis_resources', {}, CONTEXT);

      expect(result.success).toBe(false);
      expect(result.speakImmediately).toBe(true);
      expect(result.naturalResponse).toContain('988 Suicide & Crisis Lifeline');
    });

    it('keeps graceful fallback behavior unchanged for missing non-crisis tools', async () => {
      toolRegistry.clear();

      const result = await executeDomainToolWithMap('coaching_motivation', {}, CONTEXT, {
        coaching_motivation: { domainToolId: 'nonexistentCoachingTool' },
      });

      expect(result.success).toBe(true);
      expect(result.naturalResponse).toContain('help with that');
      expect(result.naturalResponse).not.toContain('988');
    });
  });

  describe('fallbacks.ts crisis handling', () => {
    it('defines an explicit crisis fallback entry with 988 Suicide & Crisis Lifeline details', () => {
      expect(FALLBACK_RESPONSES.crisis).toBeTypeOf('function');
      const guidance = getCrisisFallbackResponse();
      expect(guidance).toContain('988 Suicide & Crisis Lifeline');
      expect(guidance).toContain('988');
      expect(guidance).toContain('24/7');
      expect(guidance).toContain('Crisis Text Line');
      expect(guidance).toContain('741741');
    });

    it.each([
      'crisis_detect',
      'crisis_resources',
      'crisis_support',
      'quick_crisis_resources',
      'human_crisis',
      'support_crisis',
      'self_crisis',
    ])('prioritizes 988 crisis fallback for %s over generic categories', (toolId) => {
      const response = generateFallbackResponse(toolId, {});
      expect(response).toContain('988 Suicide & Crisis Lifeline');
      expect(response).toContain('988');
      expect(response).toContain('741741');
    });

    it('retains non-crisis fallbacks for non-crisis tools', () => {
      expect(generateFallbackResponse('coaching_motivation', {})).toBe(
        FALLBACK_RESPONSES.coaching({})
      );
      expect(generateFallbackResponse('unrecognized_tool', {})).toBe(
        FALLBACK_RESPONSES.default({})
      );
    });
  });
});
