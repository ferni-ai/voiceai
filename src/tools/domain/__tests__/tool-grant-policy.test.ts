/**
 * Unit & ToolRegistry registeredCreate tests for Domain 2.3 T0-T3 side-effect tier grant policy
 * (AGENCY_TOOL_TIER_POLICY, #6048).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { classifyToolAutonomy } from '../../registry/autonomy-metadata.js';
import { registeredCreate } from '../../registry/registered-create.js';
import type { ToolContext, ToolDefinition } from '../../registry/types.js';
import { evaluateToolTierPolicy } from '../tool-grant-policy.js';

describe('evaluateToolTierPolicy (L3:agency domain)', () => {
  const readTool = classifyToolAutonomy({ id: 'getWeather', domain: 'information' });
  const localMoneyWrite = classifyToolAutonomy({ id: 'updateBudget', domain: 'finance' });
  const externalComm = classifyToolAutonomy({ id: 'sendEmail', domain: 'communication' });
  const financialT3 = classifyToolAutonomy({ id: 'payBill', domain: 'finance' });

  it('always allows T0 read-only tools even during crisis or guest turns', () => {
    const decision = evaluateToolTierPolicy(readTool, {
      crisisActive: true,
      speakerRole: 'guest',
      callerIsMinor: true,
    });
    expect(decision.allowed).toBe(true);
    expect(decision.tier).toBe('T0_READ_ONLY');
    expect(decision.requiresConfirmation).toBe(false);
  });

  it('blocks T2 external comm and T3 financial tools during active crisis', () => {
    expect(evaluateToolTierPolicy(externalComm, { crisisActive: true })).toMatchObject({
      allowed: false,
      reason: 'BLOCKED_CRISIS_ACTIVE',
    });
    expect(evaluateToolTierPolicy(financialT3, { crisisActive: true })).toMatchObject({
      allowed: false,
      reason: 'BLOCKED_CRISIS_ACTIVE',
    });
  });

  it('blocks T2/T3 and local finance writes for unverified guest speakers', () => {
    expect(evaluateToolTierPolicy(externalComm, { speakerRole: 'guest' })).toMatchObject({
      allowed: false,
      reason: 'BLOCKED_UNVERIFIED_SPEAKER',
    });
    expect(evaluateToolTierPolicy(localMoneyWrite, { verifiedOwner: false })).toMatchObject({
      allowed: false,
      reason: 'BLOCKED_UNVERIFIED_SPEAKER',
    });
  });

  it('blocks T2/T3 tools on minor accounts and always permits crisis-support exempt tools', () => {
    expect(evaluateToolTierPolicy(financialT3, { callerIsMinor: true })).toMatchObject({
      allowed: false,
      reason: 'BLOCKED_MINOR_POLICY',
    });

    const exempt = evaluateToolTierPolicy(externalComm, {
      crisisActive: true,
      callerIsMinor: true,
      supportExempt: true,
    });
    expect(exempt.allowed).toBe(true);
    expect(exempt.reason).toBe('ALLOWED_SUPPORT_EXEMPT');
  });
});

describe('AGENCY_TOOL_TIER_POLICY live wiring in registeredCreate', () => {
  const prevFlag = process.env.AGENCY_TOOL_TIER_POLICY;
  const ctx: ToolContext = {
    userId: 'riley-test-01',
    agentId: 'ferni',
    agentDisplayName: 'Ferni',
    sessionId: 'sess-1',
  };

  afterEach(() => {
    if (prevFlag === undefined) delete process.env.AGENCY_TOOL_TIER_POLICY;
    else process.env.AGENCY_TOOL_TIER_POLICY = prevFlag;
  });

  function makeDef(
    id: string,
    domain: ToolDefinition['domain'],
    exec: () => Promise<unknown>
  ): ToolDefinition {
    return {
      id,
      name: id,
      description: 'Test tool',
      domain,
      create: () => ({ execute: exec }),
    };
  }

  it('leaves execution untouched when AGENCY_TOOL_TIER_POLICY is off (default)', async () => {
    delete process.env.AGENCY_TOOL_TIER_POLICY;
    const spy = vi.fn(async () => ({ success: true }));
    const create = registeredCreate(makeDef('payBill', 'finance', spy));
    const tool = create(ctx) as { execute: (...args: unknown[]) => Promise<unknown> };

    const result = await tool.execute({}, { ctx: { userData: { crisisRiskThisCall: true } } });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ success: true });
  });

  it('blocks T3 payBill during active crisis when AGENCY_TOOL_TIER_POLICY is on', async () => {
    process.env.AGENCY_TOOL_TIER_POLICY = 'on';
    const spy = vi.fn(async () => ({ success: true }));
    const create = registeredCreate(makeDef('payBill', 'finance', spy));
    const tool = create(ctx) as { execute: (...args: unknown[]) => Promise<unknown> };

    const result = await tool.execute({}, { ctx: { userData: { crisisRiskThisCall: true } } });
    expect(spy).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      success: false,
      blocked: true,
      code: 'BLOCKED_CRISIS_ACTIVE',
    });
  });

  it('never blocks crisis-domain support tools even when AGENCY_TOOL_TIER_POLICY is on', async () => {
    process.env.AGENCY_TOOL_TIER_POLICY = 'on';
    const spy = vi.fn(async () => ({ success: true, connected: true }));
    const create = registeredCreate(makeDef('callCrisisHotline', 'crisis', spy));
    const tool = create(ctx) as { execute: (...args: unknown[]) => Promise<unknown> };

    const result = await tool.execute({}, { ctx: { userData: { crisisRiskThisCall: true } } });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ success: true, connected: true });
  });
});
