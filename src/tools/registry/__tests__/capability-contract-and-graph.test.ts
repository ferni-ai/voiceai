import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ToolActionOntologyPayload } from '../../../memory/index.js';
import { classifyToolAutonomy } from '../autonomy-metadata.js';
import {
  isSpeculativelySafe,
  isToolResultEnvelope,
  resolveCapabilityContract,
  validateCapabilityContract,
  type CapabilityContract,
  type ToolResultEnvelope,
} from '../capability-contract.js';
import { ToolRegistry } from '../index.js';
import { setToolOntologyWritebackPort, withOntologyWriteback } from '../ontology-writeback.js';
import type { ToolDefinition } from '../types.js';

function makeDef(
  overrides: Partial<ToolDefinition> & Pick<ToolDefinition, 'id' | 'domain'>
): ToolDefinition {
  return {
    name: overrides.id,
    description: `Tool ${overrides.id}`,
    create: () => ({ description: `Tool ${overrides.id}`, execute: async () => 'ok' }),
    ...overrides,
  };
}

afterEach(() => {
  setToolOntologyWritebackPort(null);
  vi.unstubAllEnvs();
});

describe('CapabilityContract & ToolResultEnvelope', () => {
  it('prefers declared CapabilityContract over regex heuristics', () => {
    const contract: CapabilityContract = {
      effect: 'financial',
      riskTier: 'T3_IRREVERSIBLE_OR_FINANCIAL',
      autonomyCeiling: 'L3',
      idempotency: 'non_idempotent',
      reversible: false,
      voiceFloor: 'durable_errand',
      ontologyDomain: 'money',
      requires: { requiresVerifiedCaller: true, oauthProviders: ['plaid'] },
    };
    // Deliberately ambiguous verb ("settleTab") that regex heuristics would miss
    const def = makeDef({ id: 'settleTab', domain: 'finance', contract });

    expect(classifyToolAutonomy(def)).toEqual({
      toolId: 'settleTab',
      autonomyLevel: 'L3',
      actionTier: 'T3_IRREVERSIBLE_OR_FINANCIAL',
      reversible: false,
      ontologyDomain: 'money',
    });

    const resolved = resolveCapabilityContract(def);
    expect(resolved.source).toBe('declared');
    expect(resolved.effect).toBe('financial');
    expect(isSpeculativelySafe(resolved)).toBe(false);
  });

  it('infers safe defaults for legacy tools without a declared contract', () => {
    const readDef = makeDef({ id: 'getWeather', domain: 'information' });
    const resolved = resolveCapabilityContract(readDef);
    expect(resolved.source).toBe('inferred');
    expect(resolved.effect).toBe('read');
    expect(resolved.riskTier).toBe('T0_READ_ONLY');
    expect(resolved.voiceFloor).toBe('inline_read');
    expect(isSpeculativelySafe(resolved)).toBe(true);

    const writeDef = makeDef({ id: 'sendEmail', domain: 'communication' });
    const resolvedWrite = resolveCapabilityContract(writeDef);
    expect(resolvedWrite.source).toBe('inferred');
    expect(resolvedWrite.riskTier).toBe('T2_EXTERNAL_COMM_OR_WRITE');
    expect(isSpeculativelySafe(resolvedWrite)).toBe(false);
  });

  it('validates CapabilityContract safety invariants', () => {
    expect(
      validateCapabilityContract({
        effect: 'financial',
        riskTier: 'T1_REVERSIBLE_LOCAL',
        autonomyCeiling: 'L2',
        idempotency: 'non_idempotent',
        reversible: true,
        voiceFloor: 'inline_read',
      })
    ).toEqual([
      "effect 'financial' requires riskTier 'T3_IRREVERSIBLE_OR_FINANCIAL' (got 'T1_REVERSIBLE_LOCAL')",
    ]);

    expect(
      validateCapabilityContract({
        effect: 'read',
        riskTier: 'T2_EXTERNAL_COMM_OR_WRITE',
        autonomyCeiling: 'L1',
        idempotency: 'idempotent',
        reversible: true,
        voiceFloor: 'inline_read',
      })
    ).toEqual(["effect 'read' must use riskTier 'T0_READ_ONLY' (got 'T2_EXTERNAL_COMM_OR_WRITE')"]);

    expect(
      validateCapabilityContract({
        effect: 'irreversible',
        riskTier: 'T3_IRREVERSIBLE_OR_FINANCIAL',
        autonomyCeiling: 'L3',
        idempotency: 'non_idempotent',
        reversible: true,
        voiceFloor: 'durable_errand',
      })
    ).toEqual(['T3 contract marked reversible must specify a compensationToolId']);
  });

  it('detects typed ToolResultEnvelope and drives contract-based ontology writeback', async () => {
    const captured: Array<{ userId: string; payload: ToolActionOntologyPayload }> = [];
    setToolOntologyWritebackPort(async (userId, payload) => {
      captured.push({ userId, payload });
    });
    vi.stubEnv('ONTOLOGY_CORE', 'on');

    expect(isToolResultEnvelope({ status: 'ok', data: { title: 'Dentist' } })).toBe(true);
    expect(isToolResultEnvelope({ status: 'unknown' })).toBe(false);
    expect(isToolResultEnvelope('plain string')).toBe(false);

    const replies: ToolResultEnvelope[] = [
      { status: 'needs_confirmation', speechHint: 'Should I book this?' },
      { status: 'unavailable', error: 'Calendar disconnected' },
      { status: 'ok', data: { title: 'Annual Physical', date: '2027-03-10' } },
    ];
    let idx = 0;

    // Custom tool NOT in legacy TOOL_WRITEBACK_SPECS — driven purely by contract.ontologyBinding
    const def = withOntologyWriteback(
      makeDef({
        id: 'bookWellnessVisit',
        domain: 'health',
        contract: {
          effect: 'write_local',
          riskTier: 'T1_REVERSIBLE_LOCAL',
          autonomyCeiling: 'L2',
          idempotency: 'idempotency_key',
          reversible: true,
          compensationToolId: 'cancelWellnessVisit',
          voiceFloor: 'silent_sidecar',
          ontologyBinding: {
            entityType: 'event',
            predicate: 'commits_to',
            nameFields: ['title'],
            dateFields: ['date'],
          },
        },
        create: () => ({
          description: 'Book wellness visit',
          execute: async () => replies[idx++],
        }),
      })
    );

    const tool = def.create({ userId: 'u42', agentId: 'ferni', agentDisplayName: 'Ferni' });
    await tool.execute({});
    await tool.execute({});
    expect(captured).toHaveLength(0);

    await tool.execute({});
    expect(captured).toHaveLength(1);
    expect(captured[0].payload).toMatchObject({
      toolName: 'bookWellnessVisit',
      toolDomain: 'health',
      entityType: 'event',
      entityName: 'Annual Physical',
      predicate: 'commits_to',
      eventDate: '2027-03-10',
    });
  });
});

describe('ToolRegistry Affordance Graph, Compensation & Coverage', () => {
  it('prunes unsatisfied preconditions, enforces speculative safety, and ranks active entities', () => {
    const registry = new ToolRegistry();
    registry.registerAll([
      makeDef({
        id: 'getCalendarToday',
        domain: 'calendar',
        contract: {
          effect: 'read',
          riskTier: 'T0_READ_ONLY',
          autonomyCeiling: 'L1',
          idempotency: 'idempotent',
          reversible: true,
          voiceFloor: 'inline_read',
          entityTypes: ['event'],
          requires: { oauthProviders: ['google-calendar'] },
        },
      }),
      makeDef({
        id: 'createCalendarEvent',
        domain: 'calendar',
        contract: {
          effect: 'write_local',
          riskTier: 'T1_REVERSIBLE_LOCAL',
          autonomyCeiling: 'L2',
          idempotency: 'idempotency_key',
          reversible: true,
          compensationToolId: 'deleteCalendarEvent',
          voiceFloor: 'silent_sidecar',
          entityTypes: ['event'],
        },
      }),
      makeDef({
        id: 'wireFunds',
        domain: 'finance',
        contract: {
          effect: 'financial',
          riskTier: 'T3_IRREVERSIBLE_OR_FINANCIAL',
          autonomyCeiling: 'L3',
          idempotency: 'non_idempotent',
          reversible: false,
          voiceFloor: 'durable_errand',
          requires: { requiresVerifiedCaller: true, blockedDuringCrisisHold: true },
        },
      }),
      makeDef({ id: 'getWeather', domain: 'information' }),
    ]);

    // Rejects invalid contract on register
    expect(() =>
      registry.register(
        makeDef({
          id: 'badRead',
          domain: 'information',
          contract: {
            effect: 'read',
            riskTier: 'T3_IRREVERSIBLE_OR_FINANCIAL',
            autonomyCeiling: 'L1',
            idempotency: 'idempotent',
            reversible: true,
            voiceFloor: 'inline_read',
          },
        })
      )
    ).toThrow(/Invalid tool definition/);

    // Speculative-only + linked google-calendar + active 'event' entity
    const speculative = registry.selectAffordances({
      activeEntityTypes: ['event'],
      activeDomains: ['dates'],
      linkedOAuthProviders: new Set(['google-calendar']),
      speculativeOnly: true,
    });
    expect(speculative.eligible.map((m) => m.toolId)).toEqual(['getCalendarToday', 'getWeather']);
    expect(speculative.pruned.map((p) => p.toolId).sort()).toEqual([
      'createCalendarEvent',
      'wireFunds',
    ]);

    // Crisis hold & missing OAuth prunes both wireFunds and getCalendarToday
    const crisisView = registry.selectAffordances({
      linkedOAuthProviders: new Set(),
      inCrisisHold: true,
    });
    expect(crisisView.pruned).toEqual(
      expect.arrayContaining([
        { toolId: 'getCalendarToday', reason: 'missing_oauth:google-calendar' },
        { toolId: 'wireFunds', reason: 'blocked_during_crisis_hold' },
      ])
    );

    // Compensation plan returns reverse-order undo edges
    expect(registry.buildCompensationPlan(['getCalendarToday', 'createCalendarEvent'])).toEqual([
      { originalToolId: 'createCalendarEvent', compensationToolId: 'deleteCalendarEvent' },
    ]);

    // Coverage report tracks declared vs inferred accurately
    const coverage = registry.getCapabilityCoverage();
    expect(coverage).toMatchObject({
      total: 4,
      declared: 3,
      inferred: 1,
      declaredRatio: 0.75,
      speculativelySafeCount: 2,
    });
    expect(registry.isSpeculativelySafe('getCalendarToday')).toBe(true);
    expect(registry.isSpeculativelySafe('createCalendarEvent')).toBe(false);
  });
});
