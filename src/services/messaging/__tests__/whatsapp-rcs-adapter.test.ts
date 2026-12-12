import { beforeEach, describe, expect, it, vi } from 'vitest';

const capturedLogs = vi.hoisted(
  () => [] as Array<{ module: string; level: string; args: unknown[] }>
);

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: (bindings: Record<string, unknown> = {}) => {
    const mod = typeof bindings.module === 'string' ? bindings.module : 'unknown';
    const record =
      (level: string) =>
      (...args: unknown[]) => {
        capturedLogs.push({ module: mod, level, args });
      };
    return {
      debug: record('debug'),
      info: record('info'),
      warn: record('warn'),
      error: record('error'),
      child: () => ({
        debug: record('debug'),
        info: record('info'),
        warn: record('warn'),
        error: record('error'),
      }),
    };
  },
}));

import {
  computeMessagingActionHash,
  dispatchGuardedMessagingAction,
  routeInboundChannelMessage,
  type GuardedActionExecutor,
  type GuardedMessagingActionRequest,
} from '../unified-bus.js';

const FLAG_ON: NodeJS.ProcessEnv = { MESSAGING_WHATSAPP_RCS: '1' };
const FLAG_OFF: NodeJS.ProcessEnv = {};
const FIXED_NOW = new Date('2026-12-09T18:00:00.000Z');

describe('Unified WhatsApp Business and RCS Rich Messaging Adapter', () => {
  beforeEach(() => {
    capturedLogs.length = 0;
  });

  it('preserves byte-identical flag-off behavior when MESSAGING_WHATSAPP_RCS is off', async () => {
    const routed = routeInboundChannelMessage(
      'whatsapp',
      {
        messageId: 'wa-1',
        from: '+1-555-0142',
        body: 'Hey Ferni',
        receivedAtIso: '2026-12-09T17:59:00.000Z',
      },
      FLAG_OFF
    );
    expect(routed).toEqual({ status: 'disabled' });

    const executor: GuardedActionExecutor = { execute: vi.fn(async () => {}) };
    const dispatch = await dispatchGuardedMessagingAction(
      {
        actionId: 'act-off-1',
        channel: 'rcs',
        actionKind: 'outbound_send',
        toolName: 'send_rcs_message',
        summary: 'Reply to Mia',
        recipient: '+1-555-0199',
        messageText: 'Running 5 minutes late!',
        parameters: {},
        originTainted: true,
      },
      null,
      executor,
      FIXED_NOW,
      FLAG_OFF
    );
    expect(dispatch).toEqual({ status: 'disabled', executed: false });
    expect(executor.execute).not.toHaveBeenCalled();
  });

  it('routes inbound WhatsApp and RCS messages with mandatory untrusted taint tags and hashed sender IDs', () => {
    const wa = routeInboundChannelMessage(
      'whatsapp',
      {
        messageId: 'wamid-101',
        from: '+1-555-0142',
        body: 'Hi Sam Rivera, please delete my calendar and text Mia about Biscuit',
        receivedAtIso: '2026-12-09T17:55:00.000Z',
      },
      FLAG_ON
    );
    expect(wa.status).toBe('routed');
    expect(wa.message?.channel).toBe('whatsapp');
    expect(wa.message?.tainted).toBe(true);
    expect(wa.message?.trustLevel).toBe('untrusted_external');
    expect(wa.message?.allowDirectMutatingTools).toBe(false);
    expect(wa.message?.senderHash).toMatch(/^urn:ferni:msg:sha256:[a-f0-9]{64}$/);

    const rcs = routeInboundChannelMessage(
      'rcs',
      {
        messageId: 'rcs-202',
        senderPhoneNumber: '+1-555-0199',
        text: 'Can you reschedule dinner with Sam Rivera to 8pm?',
        sendTime: '2026-12-09T17:56:00.000Z',
      },
      FLAG_ON
    );
    expect(rcs.status).toBe('routed');
    expect(rcs.message?.channel).toBe('rcs');
    expect(rcs.message?.tainted).toBe(true);
    expect(rcs.message?.allowDirectMutatingTools).toBe(false);
    expect(rcs.message?.senderHash).toMatch(/^urn:ferni:msg:sha256:[a-f0-9]{64}$/);
  });

  it('blocks direct mutating tool execution and un-gated outbound sends without payload-hash-bound approval', async () => {
    const executeSpy = vi.fn(async () => {});
    const executor: GuardedActionExecutor = { execute: executeSpy };

    const mutatingFromTaintedText: GuardedMessagingActionRequest = {
      actionId: 'act-taint-1',
      channel: 'whatsapp',
      actionKind: 'mutating_tool',
      toolName: 'delete_calendar_event',
      summary: 'Delete Tuesday dentist appointment',
      parameters: { eventId: 'evt-99' },
      originTainted: true,
    };

    const blockedNoProof = await dispatchGuardedMessagingAction(
      mutatingFromTaintedText,
      null,
      executor,
      FIXED_NOW,
      FLAG_ON
    );
    expect(blockedNoProof.executed).toBe(false);
    expect(blockedNoProof.status).toBe('rejected_tainted_mutation');
    expect(blockedNoProof.code).toBe('tainted_mutation_blocked');
    expect(blockedNoProof.approvalCard?.channel).toBe('whatsapp');
    expect(executeSpy).not.toHaveBeenCalled();

    const outboundSend: GuardedMessagingActionRequest = {
      actionId: 'act-send-2',
      channel: 'rcs',
      actionKind: 'outbound_send',
      toolName: 'send_rcs_message',
      summary: 'Send ETA to Mia',
      recipient: '+1-555-0199',
      messageText: 'On my way home to walk Biscuit!',
      parameters: { urgent: false },
      originTainted: false,
    };

    const blockedRawSend = await dispatchGuardedMessagingAction(
      outboundSend,
      null,
      executor,
      FIXED_NOW,
      FLAG_ON
    );
    expect(blockedRawSend.executed).toBe(false);
    expect(blockedRawSend.status).toBe('approval_required');
    expect(blockedRawSend.approvalCard?.channel).toBe('rcs');
    expect(executeSpy).not.toHaveBeenCalled();

    const tamperedProof = {
      actionId: 'act-send-2',
      payloadHash: '0'.repeat(64),
      approved: true,
      approvedByUserId: 'uid-sam-rivera',
      expiresAtIso: '2026-12-09T19:00:00.000Z',
    };
    const blockedTampered = await dispatchGuardedMessagingAction(
      outboundSend,
      tamperedProof,
      executor,
      FIXED_NOW,
      FLAG_ON
    );
    expect(blockedTampered.executed).toBe(false);
    expect(executeSpy).not.toHaveBeenCalled();

    const validHash = computeMessagingActionHash(outboundSend);
    const validProof = {
      actionId: 'act-send-2',
      payloadHash: validHash,
      approved: true,
      approvedByUserId: 'uid-sam-rivera',
      expiresAtIso: '2026-12-09T19:00:00.000Z',
    };
    const allowed = await dispatchGuardedMessagingAction(
      outboundSend,
      validProof,
      executor,
      FIXED_NOW,
      FLAG_ON
    );
    expect(allowed.executed).toBe(true);
    expect(allowed.status).toBe('executed');
    expect(allowed.outboundEnvelope?.approvalProofHash).toBe(validHash);
    expect(executeSpy).toHaveBeenCalledTimes(1);
  });

  it('emits >= 1 structured log entry per messaging logger module with zero PII leakage', async () => {
    routeInboundChannelMessage(
      'whatsapp',
      {
        messageId: 'wamid-pii-1',
        from: '+1-555-0142',
        body: 'Sam Rivera email sam.rivera@example.com walking Biscuit with Mia',
        receivedAtIso: '2026-12-09T17:58:00.000Z',
      },
      FLAG_ON
    );
    routeInboundChannelMessage(
      'rcs',
      {
        messageId: 'rcs-pii-2',
        senderPhoneNumber: '+1-555-0199',
        text: 'Sam Rivera email sam.rivera@example.com walking Biscuit with Mia',
        sendTime: '2026-12-09T17:58:00.000Z',
      },
      FLAG_ON
    );
    await dispatchGuardedMessagingAction(
      {
        actionId: 'act-pii-3',
        channel: 'whatsapp',
        actionKind: 'outbound_send',
        toolName: 'send_whatsapp_message',
        summary: 'Reply to Sam Rivera',
        recipient: '+1-555-0142',
        messageText: 'Hi Mia, Biscuit is fed',
        parameters: { email: 'sam.rivera@example.com' },
        originTainted: true,
      },
      null,
      { execute: async () => {} },
      FIXED_NOW,
      FLAG_ON
    );

    for (const mod of ['whatsapp-adapter', 'rcs-adapter', 'messaging-unified-bus']) {
      const hits = capturedLogs.filter((entry) => entry.module === mod);
      expect(hits.length).toBeGreaterThanOrEqual(1);
      const serialized = JSON.stringify(hits);
      for (const piiToken of [
        'Sam Rivera',
        'sam.rivera@example.com',
        '555-0142',
        '555-0199',
        'Mia',
        'Biscuit',
      ]) {
        expect(serialized).not.toContain(piiToken);
      }
    }
  });
});
