/**
 * Regression tests for Wave 2B: closing UnifiedActionGate outbound send/write bypasses
 * on live voice tools (Class A OUTBOUND_TOOLS + Class B external writers) and chat dispatch,
 * while preserving the full verified-owner spoken-confirmation lifecycle (no deadlock).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('../live-safety.js', () => import('./no-live-holds.js')); // no live holds
import {
  outreachConfirmListeners,
  withOutreachConfirmation,
} from '../../../tools/domains/communication/outreach/outreach-confirm.js';
import {
  gateOutboundTool,
  outboundDispatchRefusal,
} from '../../../tools/registry/outbound-gate.js';
import type { ToolContext, ToolDefinition } from '../../../tools/registry/types.js';
import { getUnifiedActionGate } from '../action-gate.js';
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
  const prevConfirm = process.env.OUTBOUND_CONFIRM;
  const prevServerConfirm = process.env.OUTREACH_SERVER_CONFIRM;
  const prevConsent = process.env.OUTREACH_CONSENT_CLASSIFIER;

  afterEach(() => {
    if (prevFlag === undefined) delete process.env.UNIFIED_ACTION_GATE;
    else process.env.UNIFIED_ACTION_GATE = prevFlag;
    if (prevConfirm === undefined) delete process.env.OUTBOUND_CONFIRM;
    else process.env.OUTBOUND_CONFIRM = prevConfirm;
    if (prevServerConfirm === undefined) delete process.env.OUTREACH_SERVER_CONFIRM;
    else process.env.OUTREACH_SERVER_CONFIRM = prevServerConfirm;
    if (prevConsent === undefined) delete process.env.OUTREACH_CONSENT_CLASSIFIER;
    else process.env.OUTREACH_CONSENT_CLASSIFIER = prevConsent;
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
    expect(classifyActionTier('setReminder', 'reminder')).toBe('T2_EXTERNAL_COMM_OR_WRITE');
    for (const toolId of expectedT2) {
      expect(classifyActionTier(toolId, 'sms'), toolId).toBe('T2_EXTERNAL_COMM_OR_WRITE');
    }
  });

  it('preserves byte-identical legacy execution without double def.create when UNIFIED_ACTION_GATE is off', async () => {
    process.env.UNIFIED_ACTION_GATE = 'off';
    process.env.OUTBOUND_CONFIRM = 'off';

    for (const toolId of [
      'createCalendarEvent',
      'deleteCalendarEvent',
      'scheduleFamilyCheckin',
      'triggerAutomation',
      'sendMessageNow',
      'controlLock',
    ]) {
      const exec = vi.fn(async () => 'OK');
      const rawDef = makeToolDef(toolId, exec);
      const createSpy = vi.spyOn(rawDef, 'create');
      const gated = gateOutboundTool(rawDef);
      const res = await gated.create(dummyCtx).execute({ title: 'Test' });
      expect(res).toBe('OK');
      expect(exec).toHaveBeenCalledTimes(1);
      expect(createSpy).toHaveBeenCalledTimes(1);
    }

    expect(await outboundDispatchRefusal('createCalendarEvent', 'user-sam-rivera', {})).toBeNull();
  });

  it('does not invoke UnifiedActionGate during preview on pre-wrapped outreach tools (reachOut)', async () => {
    process.env.UNIFIED_ACTION_GATE = 'on';
    process.env.OUTBOUND_CONFIRM = 'on';
    process.env.OUTREACH_SERVER_CONFIRM = 'off';
    process.env.OUTREACH_CONSENT_CLASSIFIER = 'off';

    const session = { agentState: 'listening' };
    const listeners = outreachConfirmListeners(session, () => true);

    const exec = vi.fn(async () => 'REACHED_OUT');
    // Pre-wrap with withOutreachConfirmation exactly as outreach/index.ts exports reachOut
    const preWrapped = withOutreachConfirmation(makeToolDef('reachOut', exec), {
      prepare: async (args) => ({ args, readBack: 'text Mom' }),
    });
    const gated = gateOutboundTool(preWrapped);
    const tool = gated.create(dummyCtx);

    const auditBefore = getUnifiedActionGate().getAuditRecords().length;
    const preview = await tool.execute(
      { target: 'Mom', message: 'Hi!' },
      {
        ctx: { session, userData: { userId: 'user-sam-rivera' } },
        toolCallId: 'call-prewrap-1',
      }
    );
    expect(String(preview)).toContain('text Mom');
    expect(exec).not.toHaveBeenCalled();
    // Zero ActionGate audit records or tokens minted during unconfirmed preview
    expect(getUnifiedActionGate().getAuditRecords().length).toBe(auditBefore);

    // After verified owner confirms, UnifiedActionGate authorizes and executes exactly once
    listeners.onToolsExecuted({ functionCalls: [{ callId: 'call-prewrap-1' }] });
    listeners.onTranscript({ transcript: 'Yes, send it', isFinal: true });

    const sent = await tool.execute(
      { target: 'Mom', message: 'Hi!' },
      {
        ctx: { session, userData: { userId: 'user-sam-rivera' } },
        toolCallId: 'call-prewrap-2',
      }
    );
    expect(sent).toBe('REACHED_OUT');
    expect(exec).toHaveBeenCalledTimes(1);
    expect(getUnifiedActionGate().getAuditRecords().length).toBeGreaterThan(auditBefore);
  });

  it('allows verified owner to confirm and execute Class B tools when UNIFIED_ACTION_GATE=on', async () => {
    process.env.UNIFIED_ACTION_GATE = 'on';
    process.env.OUTBOUND_CONFIRM = 'on';
    process.env.OUTREACH_SERVER_CONFIRM = 'off';
    process.env.OUTREACH_CONSENT_CLASSIFIER = 'off';

    const session = { agentState: 'listening' };
    const listeners = outreachConfirmListeners(session, () => true);

    const exec = vi.fn(async () => 'EVENT_CREATED');
    const gated = gateOutboundTool(makeToolDef('createCalendarEvent', exec));
    const tool = gated.create(dummyCtx);
    const args = { title: 'Dentist appointment' };

    // Step 1: initial call returns read-back prompt and does not execute yet
    const preview = await tool.execute(args, {
      ctx: { session, userData: { userId: 'user-sam-rivera' } },
      toolCallId: 'call-1',
    });
    expect(String(preview)).toContain('Dentist appointment');
    expect(exec).not.toHaveBeenCalled();

    // Step 2: tool finishes and verified owner says yes
    listeners.onToolsExecuted({ functionCalls: [{ callId: 'call-1' }] });
    listeners.onTranscript({ transcript: 'Yes, go ahead', isFinal: true });

    // Step 3: model re-invokes tool -> UnifiedActionGate confirms & executes
    const result = await tool.execute(args, {
      ctx: { session, userData: { userId: 'user-sam-rivera' } },
      toolCallId: 'call-2',
    });
    expect(result).toBe('EVENT_CREATED');
    expect(exec).toHaveBeenCalledTimes(1);
  });

  it('blocks unverified speaker even after spoken yes when UNIFIED_ACTION_GATE=on', async () => {
    process.env.UNIFIED_ACTION_GATE = 'on';
    process.env.OUTBOUND_CONFIRM = 'on';
    process.env.OUTREACH_SERVER_CONFIRM = 'off';
    process.env.OUTREACH_CONSENT_CLASSIFIER = 'off';

    // No speakerIsOwner verifier registered -> ownerKnown(session) is false
    const session = { agentState: 'listening' };
    const listeners = outreachConfirmListeners(session);

    const exec = vi.fn(async () => 'SHOULD_NOT_RUN');
    const gated = gateOutboundTool(makeToolDef('controlLock', exec));
    const tool = gated.create(dummyCtx);
    const args = { title: 'Front door unlock' };

    await tool.execute(args, {
      ctx: { session, userData: { userId: 'user-sam-rivera' } },
      toolCallId: 'call-u1',
    });
    listeners.onToolsExecuted({ functionCalls: [{ callId: 'call-u1' }] });
    listeners.onTranscript({ transcript: 'Yes', isFinal: true });

    const res = await tool.execute(args, {
      ctx: { session, userData: { userId: 'user-sam-rivera' } },
      toolCallId: 'call-u2',
    });
    expect(String(res)).toMatch(/^Nothing was sent:/);
    expect(exec).not.toHaveBeenCalled();
  });

  it('blocks callee speaker via real speakerIsNotOwner(session) and blocks unconfirmed OUTBOUND_CONFIRM=off', async () => {
    process.env.UNIFIED_ACTION_GATE = 'on';
    process.env.OUTBOUND_CONFIRM = 'on';

    const calleeSession = { agentState: 'listening' };
    outreachConfirmListeners(calleeSession, () => false);

    const exec = vi.fn(async () => 'SHOULD_NOT_RUN');
    const gated = gateOutboundTool(makeToolDef('deleteCalendarEvent', exec));
    const calleeRes = await gated.create(dummyCtx).execute(
      { eventId: 'evt-1' },
      {
        ctx: { session: calleeSession, userData: { userId: 'user-sam-rivera' } },
        toolCallId: 'call-c1',
      }
    );
    expect(String(calleeRes)).toContain('only the account owner');
    expect(exec).not.toHaveBeenCalled();

    // With OUTBOUND_CONFIRM=off, UNIFIED_ACTION_GATE=on still fails closed on T2
    process.env.OUTBOUND_CONFIRM = 'off';
    const ownerSession = { agentState: 'listening' };
    outreachConfirmListeners(ownerSession, () => true);
    const unconfirmedRes = await gated.create(dummyCtx).execute(
      { eventId: 'evt-1' },
      {
        ctx: { session: ownerSession, userData: { userId: 'user-sam-rivera' } },
        toolCallId: 'call-c2',
      }
    );
    expect(String(unconfirmedRes)).toMatch(/^Nothing was sent:/);
    expect(exec).not.toHaveBeenCalled();

    const dispatchRefusal = await outboundDispatchRefusal(
      'createCalendarEvent',
      'user-sam-rivera',
      {
        title: 'Dentist',
      }
    );
    expect(dispatchRefusal).toMatch(/^Nothing was sent:/);
  });

  it('respects spec.applies(args) for owner-only reminders while blocking third-party setReminder in chat dispatch', async () => {
    process.env.UNIFIED_ACTION_GATE = 'on';
    process.env.OUTBOUND_CONFIRM = 'on';

    for (const toolId of ['scheduleReminder', 'setReminder']) {
      const exec = vi.fn(async () => 'REMINDER_SET');
      const gated = gateOutboundTool(makeToolDef(toolId, exec));
      // No `target` / third-party recipient -> reminderConfirm.applies returns false
      const res = await gated.create(dummyCtx).execute({ message: 'Take vitamins', time: '8am' });
      expect(res, toolId).toBe('REMINDER_SET');
      expect(exec, toolId).toHaveBeenCalledTimes(1);
    }

    // Third-party email delivery via setReminder MUST fail closed in chat dispatch
    expect(
      await outboundDispatchRefusal('setReminder', 'user-sam-rivera', {
        deliveryAddress: 'bob@example.com',
        deliveryMethod: 'email',
        message: 'Check in',
      })
    ).toMatch(/^Nothing was sent:/);
  });

  it('routes calendar and automation tools to their proper channels in bridgeOutboundToolCheck', async () => {
    const cal = await bridgeOutboundToolCheck({
      toolId: 'createCalendarEvent',
      userId: 'user-sam-rivera',
      args: { title: 'Sync' },
      env: { UNIFIED_ACTION_GATE: 'on' },
    });
    expect(cal.delegated).toBe(true);
    expect(cal.tier).toBe('T2_EXTERNAL_COMM_OR_WRITE');
    expect(cal.refusal).toMatch(/^Nothing was sent:/);

    const lock = await bridgeOutboundToolCheck({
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
