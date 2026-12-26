import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../live-safety.js', () => import('./no-live-holds.js')); // no live holds

const capturedLogs: Array<{ module: string; level: string; args: unknown[] }> = [];

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  return {
    ...actual,
    createLogger: (opts: { module?: string } | string) => {
      const mod = typeof opts === 'string' ? opts : (opts?.module ?? 'unknown');
      return {
        debug: (...args: unknown[]) => capturedLogs.push({ module: mod, level: 'debug', args }),
        info: (...args: unknown[]) => capturedLogs.push({ module: mod, level: 'info', args }),
        warn: (...args: unknown[]) => capturedLogs.push({ module: mod, level: 'warn', args }),
        error: (...args: unknown[]) => capturedLogs.push({ module: mod, level: 'error', args }),
      };
    },
  };
});

import { UnifiedActionGate } from '../action-gate.js';
import {
  bridgeActionEngineConfirm,
  bridgeOutboundToolCheck,
  bridgeTrustLevelCheck,
  isUnifiedActionGateEnabled,
} from '../action-gate-bridge.js';
import { outboundDispatchRefusal } from '../../../tools/registry/outbound-gate.js';

const PII_SENTINELS = [
  '+15550199888',
  'morgan.fictional@example.invalid',
  'SECRET_MESSAGE_BODY_DO_NOT_LOG_9942',
  'Morgan Fictional',
];

describe('ActionGate bridges & zero-PII logger-spy proofs', () => {
  beforeEach(() => {
    capturedLogs.length = 0;
  });

  it('defaults UNIFIED_ACTION_GATE to off and leaves legacy paths byte-identical', async () => {
    expect(isUnifiedActionGateEnabled({})).toBe(false);

    const out = await bridgeOutboundToolCheck({
      toolId: 'reachOut',
      userId: 'user_fictional_01',
      args: { phoneNumber: '+15550199888', message: 'SECRET_MESSAGE_BODY_DO_NOT_LOG_9942' },
      env: {},
    });
    expect(out).toEqual({ delegated: false, refusal: null });

    const eng = await bridgeActionEngineConfirm({
      actionId: 'act_fictional_1',
      userId: 'user_fictional_01',
      actionType: 'send_sms',
      originalPayload: { to: '+15550199888' },
      modifiedPayload: { to: '+15550100000' },
      env: {},
    });
    expect(eng).toEqual({ delegated: false, allowed: true });

    const trust = await bridgeTrustLevelCheck({
      userId: 'user_fictional_01',
      actionType: 'send_email',
      payload: { to: 'morgan.fictional@example.invalid' },
      env: {},
    });
    expect(trust.delegated).toBe(false);
  });

  it('enforces ActionGate policy across outbound, ActionEngine, and trust bridges when flag is on', async () => {
    const env = { UNIFIED_ACTION_GATE: 'on' };
    const gate = new UnifiedActionGate();

    const calleeOut = await bridgeOutboundToolCheck({
      toolId: 'reachOut',
      userId: 'user_fictional_01',
      args: {
        contactName: 'Morgan Fictional',
        phoneNumber: '+15550199888',
        message: 'SECRET_MESSAGE_BODY_DO_NOT_LOG_9942',
      },
      safety: { speakerVerified: true, calleeSpeaker: true },
      gate,
      env,
    });
    expect(calleeOut.delegated).toBe(true);
    expect(calleeOut.reasonCode).toBe('BLOCKED_CALLEE_SPEAKER');
    expect(calleeOut.refusal).toContain('only the account owner');

    // ActionEngine TOCTOU payload mutation blocked
    const engBlocked = await bridgeActionEngineConfirm({
      actionId: 'act_fictional_toctou',
      userId: 'user_fictional_01',
      actionType: 'send_email',
      originalPayload: {
        to: 'morgan.fictional@example.invalid',
        body: 'SECRET_MESSAGE_BODY_DO_NOT_LOG_9942',
      },
      modifiedPayload: { to: 'attacker@example.invalid' },
      env,
    });
    expect(engBlocked.delegated).toBe(true);
    expect(engBlocked.allowed).toBe(false);
    expect(engBlocked.reasonCode).toBe('BLOCKED_HASH_MISMATCH');

    // ActionEngine identical payload allowed
    const engSame = await bridgeActionEngineConfirm({
      actionId: 'act_fictional_same',
      userId: 'user_fictional_01',
      actionType: 'send_email',
      originalPayload: { to: 'morgan.fictional@example.invalid', body: 'hi' },
      modifiedPayload: { to: 'morgan.fictional@example.invalid' },
      env,
    });
    expect(engSame.delegated).toBe(true);
    expect(engSame.allowed).toBe(true);

    // Trust-level bridge refuses earned-autonomy auto-approval on T2 external writes
    const trustRes = await bridgeTrustLevelCheck({
      userId: 'user_fictional_01',
      actionType: 'send_email',
      payload: {
        to: 'morgan.fictional@example.invalid',
        body: 'SECRET_MESSAGE_BODY_DO_NOT_LOG_9942',
      },
      safety: { speakerVerified: true, actorKind: 'owner' },
      gate,
      env,
    });
    expect(trustRes.delegated).toBe(true);
    expect(trustRes.requiresApproval).toBe(true);
    expect(trustRes.reasonCode).toBe('NEEDS_CONFIRMATION');
    expect(trustRes.tier).toBe('T2_EXTERNAL_COMM_OR_WRITE');

    // Active crisis blocks via trust-level bridge
    const crisisRes = await bridgeTrustLevelCheck({
      userId: 'user_fictional_01',
      actionType: 'calendar_event',
      payload: { title: 'Meeting with Morgan Fictional' },
      safety: { speakerVerified: true, actorKind: 'owner', activeCrisis: true },
      gate,
      env,
    });
    expect(crisisRes.blocked).toBe(true);
    expect(crisisRes.reasonCode).toBe('BLOCKED_ACTIVE_CRISIS');

    // outboundDispatchRefusal uses bridge when process.env flag is on
    vi.stubEnv('UNIFIED_ACTION_GATE', 'on');
    try {
      const refusal = await outboundDispatchRefusal('reachOut', 'user_fictional_01', {
        phoneNumber: '+15550199888',
        message: 'SECRET_MESSAGE_BODY_DO_NOT_LOG_9942',
      });
      expect(refusal).toContain('Nothing was sent');
    } finally {
      vi.unstubAllEnvs();
    }

    // Logger-spy proof: >= 1 log hit per logger module AND zero PII in logs or audit records
    const gateLogs = capturedLogs.filter((l) => l.module === 'action-gate');
    const bridgeLogs = capturedLogs.filter((l) => l.module === 'action-gate-bridge');
    expect(gateLogs.length).toBeGreaterThanOrEqual(1);
    expect(bridgeLogs.length).toBeGreaterThanOrEqual(1);

    const serializedLogs = JSON.stringify(capturedLogs);
    const serializedAudits = JSON.stringify(gate.getAuditRecords());
    for (const sentinel of PII_SENTINELS) {
      expect(serializedLogs).not.toContain(sentinel);
      expect(serializedAudits).not.toContain(sentinel);
    }
  });
});
