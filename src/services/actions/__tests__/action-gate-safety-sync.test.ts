import { afterEach, describe, expect, it, vi } from 'vitest';

import { UnifiedActionGate } from '../action-gate.js';
import { bridgeOutboundToolCheck } from '../action-gate-bridge.js';
import type { ActionSafetyState } from '../action-policy.js';
import { noteCrisisRisk, resetCrisisCallRisk } from '../../safety/crisis-call-risk.js';

const OWNER_OK: ActionSafetyState = { speakerVerified: true, actorKind: 'owner' };
const USER_ID = 'user_fictional_sync_01';

describe('ActionGate safety sync (ACTION_GATE_SAFETY_SYNC)', () => {
  afterEach(() => {
    resetCrisisCallRisk();
  });

  it('blocks T1-T3 actions during a delusional spiral while allowing T0 read-only queries', async () => {
    const gate = new UnifiedActionGate({ env: { ACTION_GATE_SAFETY_SYNC: 'on' } });
    const spiralSafety: ActionSafetyState = { ...OWNER_OK, delusionalSpiral: true };

    const read = gate.propose({
      userId: USER_ID,
      kind: 'read_calendar',
      channel: 'read',
      payload: { range: 'today' },
      safety: spiralSafety,
    });
    expect(read.allowed).toBe(true);
    expect(read.reasonCode).toBe('ALLOWED_T0_READ');

    const outbound = gate.propose({
      userId: USER_ID,
      kind: 'reachOut',
      channel: 'sms',
      payload: { to: '555-0101', body: 'hello' },
      safety: spiralSafety,
    });
    expect(outbound.allowed).toBe(false);
    expect(outbound.reasonCode).toBe('BLOCKED_DELUSIONAL_SPIRAL');

    const execSpy = vi.fn(async () => 'sent');
    const exec = await gate.authorizeAndExecute(
      {
        userId: USER_ID,
        kind: 'set_reminder',
        channel: 'reminder',
        payload: { label: 'check door' },
        safety: spiralSafety,
      },
      undefined,
      execSpy
    );
    expect(exec.ok).toBe(false);
    expect(exec.reasonCode).toBe('BLOCKED_DELUSIONAL_SPIRAL');
    expect(execSpy).not.toHaveBeenCalled();

    const bridged = bridgeOutboundToolCheck({
      toolId: 'reachOut',
      userId: USER_ID,
      args: { to: '555-0101' },
      safety: spiralSafety,
      gate,
      env: { UNIFIED_ACTION_GATE: 'on', ACTION_GATE_SAFETY_SYNC: 'on' },
    });
    expect(bridged.delegated).toBe(true);
    expect(bridged.reasonCode).toBe('BLOCKED_DELUSIONAL_SPIRAL');
    expect(bridged.refusal).toContain('paused');
  });

  it('syncs live crisisRiskThisCall into ActionGate when ACTION_GATE_SAFETY_SYNC=on and leaves flag-off untouched', async () => {
    const sessionId = 'sess_fictional_crisis_sync_01';
    noteCrisisRisk(sessionId);

    const gateOff = new UnifiedActionGate({ env: { ACTION_GATE_SAFETY_SYNC: 'off' } });
    const offRes = gateOff.propose({
      userId: USER_ID,
      kind: 'set_reminder',
      channel: 'reminder',
      payload: { label: 'water plants' },
      safety: { ...OWNER_OK, sessionId },
    });
    expect(offRes.allowed).toBe(true);
    expect(offRes.reasonCode).toBe('ALLOWED_T1_LOCAL');

    const gateOn = new UnifiedActionGate({ env: { ACTION_GATE_SAFETY_SYNC: 'on' } });
    const onProposal = gateOn.propose({
      userId: USER_ID,
      kind: 'set_reminder',
      channel: 'reminder',
      payload: { label: 'water plants' },
      safety: { ...OWNER_OK, sessionId },
    });
    expect(onProposal.allowed).toBe(false);
    expect(onProposal.reasonCode).toBe('BLOCKED_ACTIVE_CRISIS');

    const execSpy = vi.fn(async () => 'sent');
    const onExec = await gateOn.authorizeAndExecute(
      {
        userId: USER_ID,
        kind: 'set_reminder',
        channel: 'reminder',
        payload: { label: 'water plants' },
        safety: { ...OWNER_OK, sessionId },
      },
      undefined,
      execSpy
    );
    expect(onExec.ok).toBe(false);
    expect(onExec.reasonCode).toBe('BLOCKED_ACTIVE_CRISIS');
    expect(execSpy).not.toHaveBeenCalled();

    const calmSession = gateOn.propose({
      userId: USER_ID,
      kind: 'set_reminder',
      channel: 'reminder',
      payload: { label: 'water plants' },
      safety: { ...OWNER_OK, sessionId: 'sess_fictional_calm_02' },
    });
    expect(calmSession.allowed).toBe(true);
  });
});
