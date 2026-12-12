/**
 * Regression tests for Wave 2B: closing UnifiedActionGate outbound send/write bypasses
 * on live voice tools (Class A OUTBOUND_TOOLS + Class B external writers), chat dispatch,
 * and calendar provider writes.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  gateOutboundTool,
  outboundDispatchRefusal,
} from '../../../tools/registry/outbound-gate.js';
import type { ToolContext, ToolDefinition } from '../../../tools/registry/types.js';
import { classifyActionTier } from '../action-tiers.js';
import { bridgeOutboundToolCheck } from '../action-gate-bridge.js';

function makeToolDef(id: string, executeImpl = vi.fn(async () => 'EXECUTED')): ToolDefinition {
  return {
    id,
    name: id,
    description: `test ${id}`,
    domain: 'communication',
    create: () => ({
      description: `test ${id}`,
      parameters: {},
      execute: executeImpl,
    }),
  };
}

const dummyCtx: ToolContext = {
  userId: 'user-sam-rivera',
  sessionId: 'sess-action-gate',
  agentId: 'ferni',
  agentDisplayName: 'Ferni',
};

describe('UnifiedActionGate outbound bypass closure', () => {
  const prevFlag = process.env.UNIFIED_ACTION_GATE;
  const prevConfirm = process.env.OUTREACH_CONFIRM_FIRST;

  afterEach(() => {
    if (prevFlag === undefined) delete process.env.UNIFIED_ACTION_GATE;
    else process.env.UNIFIED_ACTION_GATE = prevFlag;
    if (prevConfirm === undefined) delete process.env.OUTREACH_CONFIRM_FIRST;
    else process.env.OUTREACH_CONFIRM_FIRST = prevConfirm;
  });

  it('classifies all newly gated Class B external send/write tools as T2 fail-closed', () => {
    const expectedT2 = [
      'createCalendarEvent',
      'updateCalendarEvent',
      'deleteCalendarEvent',
      'scheduleEventNatural',
      'sendMeetingInvite',
      'scheduleFamilyCheckin',
      'triggerAutomation',
      'sendWhatsApp',
      'sendTelegram',
      'sendDiscord',
      'sendSlack',
      'sendMessageNow',
      'sendImmediateOutreach',
      'callUser',
      'scheduleMessage',
      'scheduleCall',
      'scheduleEmail',
      'controlLock',
    ];
    for (const toolId of expectedT2) {
      expect(classifyActionTier(toolId, 'sms'), toolId).toBe('T2_EXTERNAL_COMM_OR_WRITE');
    }
  });

  it('preserves byte-identical legacy execution when UNIFIED_ACTION_GATE is off', async () => {
    process.env.UNIFIED_ACTION_GATE = 'off';
    process.env.OUTREACH_CONFIRM_FIRST = 'off';

    for (const toolId of [
      'createCalendarEvent',
      'deleteCalendarEvent',
      'scheduleFamilyCheckin',
      'triggerAutomation',
      'sendMessageNow',
      'controlLock',
    ]) {
      const exec = vi.fn(async () => 'OK');
      const gated = gateOutboundTool(makeToolDef(toolId, exec));
      const res = await gated.create(dummyCtx).execute({ title: 'Test' });
      expect(res).toBe('OK');
      expect(exec).toHaveBeenCalledTimes(1);
    }

    expect(outboundDispatchRefusal('createCalendarEvent', 'user-sam-rivera', {})).toBeNull();
  });

  it('blocks Class A and Class B live tools fail-closed when UNIFIED_ACTION_GATE=on', async () => {
    process.env.UNIFIED_ACTION_GATE = 'on';
    process.env.OUTREACH_CONFIRM_FIRST = 'off';

    const toolIds = [
      'callOnBehalf',
      'reachOut',
      'triggerWebhook',
      'createCalendarEvent',
      'updateCalendarEvent',
      'deleteCalendarEvent',
      'scheduleFamilyCheckin',
      'triggerAutomation',
      'sendMessageNow',
      'sendImmediateOutreach',
      'callUser',
      'sendWhatsApp',
      'controlLock',
    ];

    for (const toolId of toolIds) {
      const exec = vi.fn(async () => 'SHOULD_NOT_RUN');
      const gated = gateOutboundTool(makeToolDef(toolId, exec));
      const res = await gated.create(dummyCtx).execute({ target: 'Mia' });
      expect(typeof res, toolId).toBe('string');
      expect(String(res), toolId).toMatch(/^Nothing was sent:/);
      expect(exec, toolId).not.toHaveBeenCalled();
    }
  });

  it('blocks callee speaker on live session and gates Class B chat dispatch when UNIFIED_ACTION_GATE=on', async () => {
    process.env.UNIFIED_ACTION_GATE = 'on';

    const exec = vi.fn(async () => 'SHOULD_NOT_RUN');
    const gated = gateOutboundTool(makeToolDef('deleteCalendarEvent', exec));
    const res = await gated.create(dummyCtx).execute(
      { eventId: 'evt-1' },
      {
        ctx: {
          userData: {
            userId: 'user-sam-rivera',
            ownerKnown: true,
            speakerIsNotOwner: true,
          },
        },
      }
    );
    expect(String(res)).toContain('only the account owner can authorize actions');
    expect(exec).not.toHaveBeenCalled();

    const dispatchRefusal = outboundDispatchRefusal('createCalendarEvent', 'user-sam-rivera', {
      title: 'Dentist',
    });
    expect(dispatchRefusal).toMatch(/^Nothing was sent:/);
  });

  it('routes calendar and automation tools to their proper channels in bridgeOutboundToolCheck', () => {
    const cal = bridgeOutboundToolCheck({
      toolId: 'createCalendarEvent',
      userId: 'user-sam-rivera',
      args: { title: 'Sync' },
      env: { UNIFIED_ACTION_GATE: 'on' },
    });
    expect(cal.delegated).toBe(true);
    expect(cal.tier).toBe('T2_EXTERNAL_COMM_OR_WRITE');
    expect(cal.refusal).toMatch(/^Nothing was sent:/);

    const lock = bridgeOutboundToolCheck({
      toolId: 'controlLock',
      userId: 'user-sam-rivera',
      args: { action: 'unlock' },
      env: { UNIFIED_ACTION_GATE: 'on' },
    });
    expect(lock.delegated).toBe(true);
    expect(lock.tier).toBe('T2_EXTERNAL_COMM_OR_WRITE');
    expect(lock.refusal).toMatch(/^Nothing was sent:/);
  });
});
