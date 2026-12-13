import { describe, expect, it, vi } from 'vitest';
import { UnifiedActionGate } from '../action-gate.js';
import { computeActionHash } from '../action-hash.js';
import type { ActionSafetyState } from '../action-policy.js';
import { classifyActionTier } from '../action-tiers.js';

const OWNER_OK: ActionSafetyState = { speakerVerified: true, actorKind: 'owner' };

describe('UnifiedActionGate — 4-tier classification & fail-closed policy', () => {
  it('classifies T0/T1/T2/T3 and never allows callers to downgrade a tier', () => {
    expect(classifyActionTier('read_calendar', 'read')).toBe('T0_READ_ONLY');
    expect(classifyActionTier('set_reminder', 'reminder')).toBe('T1_REVERSIBLE_LOCAL');
    expect(classifyActionTier('reachOut', 'sms')).toBe('T2_EXTERNAL_COMM_OR_WRITE');
    expect(classifyActionTier('send_payment', 'payment')).toBe('T3_IRREVERSIBLE_OR_FINANCIAL');
    // Caller requesting T0 on an SMS send cannot downgrade T2
    expect(classifyActionTier('reachOut', 'sms', 'T0_READ_ONLY')).toBe('T2_EXTERNAL_COMM_OR_WRITE');
    // Caller can escalate T1 -> T2
    expect(classifyActionTier('set_reminder', 'reminder', 'T2_EXTERNAL_COMM_OR_WRITE')).toBe(
      'T2_EXTERNAL_COMM_OR_WRITE'
    );
    // Unknown kind fails closed
    expect(classifyActionTier('mystery_external_op', 'sms')).toBe('T2_EXTERNAL_COMM_OR_WRITE');
    expect(classifyActionTier('mystery_wire_transfer', 'local')).toBe(
      'T3_IRREVERSIBLE_OR_FINANCIAL'
    );
  });

  it('hard-blocks T1-T3 during minorHeld, erasing, activeCrisis, calleeSpeaker, and missing owner', async () => {
    const gate = new UnifiedActionGate();
    const cases: Array<{
      name: string;
      userId: string;
      safety: ActionSafetyState;
      expected: string;
    }> = [
      { name: 'no owner', userId: 'anon:guest-01', safety: OWNER_OK, expected: 'BLOCKED_NO_OWNER' },
      {
        name: 'erasing',
        userId: 'user_fictional_01',
        safety: { ...OWNER_OK, erasing: true },
        expected: 'BLOCKED_ERASING',
      },
      {
        name: 'minorHeld',
        userId: 'user_fictional_01',
        safety: { ...OWNER_OK, minorHeld: true },
        expected: 'BLOCKED_MINOR_HELD',
      },
      {
        name: 'activeCrisis',
        userId: 'user_fictional_01',
        safety: { ...OWNER_OK, activeCrisis: true },
        expected: 'BLOCKED_ACTIVE_CRISIS',
      },
      {
        name: 'calleeSpeaker',
        userId: 'user_fictional_01',
        safety: { speakerVerified: true, calleeSpeaker: true },
        expected: 'BLOCKED_CALLEE_SPEAKER',
      },
      {
        name: 'callee actorKind',
        userId: 'user_fictional_01',
        safety: { speakerVerified: true, actorKind: 'callee' },
        expected: 'BLOCKED_CALLEE_SPEAKER',
      },
    ];

    for (const c of cases) {
      const t1 = gate.propose({
        userId: c.userId,
        kind: 'set_reminder',
        channel: 'reminder',
        payload: { label: 'stretch' },
        safety: c.safety,
      });
      expect(t1.allowed, c.name).toBe(false);
      expect(t1.reasonCode, c.name).toBe(c.expected);

      const execSpy = vi.fn(async () => 'sent');
      const t2 = await gate.authorizeAndExecute(
        {
          userId: c.userId,
          kind: 'send_sms',
          channel: 'sms',
          payload: { to: '+15550100199', body: 'hi' },
          safety: c.safety,
        },
        undefined,
        execSpy
      );
      expect(t2.ok, c.name).toBe(false);
      expect(t2.reasonCode, c.name).toBe(c.expected);
      expect(execSpy).not.toHaveBeenCalled();
    }
  });

  it('blocks unverifiedSpeaker on T2/T3 while allowing T0 reads', async () => {
    const gate = new UnifiedActionGate();
    const unverified: ActionSafetyState = { speakerVerified: false, actorKind: 'unverified' };

    const t0 = await gate.authorizeAndExecute(
      {
        userId: 'user_fictional_01',
        kind: 'read_calendar',
        channel: 'read',
        payload: {},
        safety: unverified,
      },
      undefined,
      async () => ['event-1']
    );
    expect(t0.ok).toBe(true);
    expect(t0.reasonCode).toBe('ALLOWED_T0_READ');

    const t2 = gate.propose({
      userId: 'user_fictional_01',
      kind: 'send_email',
      channel: 'email',
      payload: { to: 'jordan@example.invalid', subject: 'Hello' },
      safety: unverified,
    });
    expect(t2.allowed).toBe(false);
    expect(t2.reasonCode).toBe('BLOCKED_UNVERIFIED_SPEAKER');
  });

  it('binds confirmation token to canonical actionHash (anti-TOCTOU) and enforces single-use + expiry', async () => {
    let nowMs = 1_760_000_000_000;
    const gate = new UnifiedActionGate({ now: () => nowMs, tokenTtlMs: 60_000 });

    const originalReq = {
      userId: 'user_fictional_02',
      kind: 'send_sms',
      channel: 'sms' as const,
      payload: { recipient: '+15550100101', body: 'See you at 5pm' },
      safety: OWNER_OK,
    };
    const prop = gate.propose(originalReq);
    expect(prop.decision).toBe('needs_confirmation');

    // Canonical hash is key-order invariant
    const reorderedHash = computeActionHash({
      userId: 'user_fictional_02',
      kind: 'send_sms',
      tier: 'T2_EXTERNAL_COMM_OR_WRITE',
      channel: 'sms',
      payload: { body: 'See you at 5pm', recipient: '+15550100101' },
    });
    expect(reorderedHash).toBe(prop.actionHash);

    const confirmed = gate.confirm({
      actionId: prop.actionId,
      userId: 'user_fictional_02',
      actionHash: prop.actionHash,
      method: 'spoken_yes',
      safety: OWNER_OK,
    });
    expect(confirmed.ok).toBe(true);
    expect(confirmed.token).toBeDefined();

    // TOCTOU: mutating recipient after approval MUST fail with BLOCKED_HASH_MISMATCH
    const execSpy = vi.fn(async () => 'delivered');
    const mutated = await gate.authorizeAndExecute(
      { ...originalReq, payload: { recipient: '+15550100999', body: 'See you at 5pm' } },
      confirmed.token,
      execSpy
    );
    expect(mutated.ok).toBe(false);
    expect(mutated.reasonCode).toBe('BLOCKED_HASH_MISMATCH');
    expect(execSpy).not.toHaveBeenCalled();

    // Exact approved payload executes once
    const good = await gate.authorizeAndExecute(originalReq, confirmed.token, execSpy);
    expect(good.ok).toBe(true);
    expect(good.value).toBe('delivered');
    expect(execSpy).toHaveBeenCalledTimes(1);

    // Replaying the same token MUST fail
    const replay = await gate.authorizeAndExecute(originalReq, confirmed.token, execSpy);
    expect(replay.ok).toBe(false);
    expect(replay.reasonCode).toBe('BLOCKED_TOKEN_REPLAYED');
    expect(execSpy).toHaveBeenCalledTimes(1);

    // Expired token MUST fail
    const prop2 = gate.propose(originalReq);
    const conf2 = gate.confirm({
      actionId: prop2.actionId,
      userId: 'user_fictional_02',
      actionHash: prop2.actionHash,
      method: 'app_tap',
      safety: OWNER_OK,
    });
    nowMs += 61_000;
    const expired = await gate.authorizeAndExecute(originalReq, conf2.token, execSpy);
    expect(expired.ok).toBe(false);
    expect(expired.reasonCode).toBe('BLOCKED_TOKEN_EXPIRED');
  });

  it('enforces T3 financial lock + passkey requirement, idempotency keys, and per-channel rate budgets', async () => {
    const lockedGate = new UnifiedActionGate();
    const denied = lockedGate.propose({
      userId: 'user_fictional_03',
      kind: 'send_payment',
      channel: 'payment',
      payload: { amountCents: 2500, recipient: 'acct_fictional_01' },
      safety: OWNER_OK,
    });
    expect(denied.reasonCode).toBe('BLOCKED_FINANCIAL_DISABLED');

    const finGate = new UnifiedActionGate({
      allowFinancial: true,
      budgetLimits: { sms: { maxPerWindow: 2, windowMs: 60_000, maxPerDay: 2 } },
    });
    const t3Prop = finGate.propose({
      userId: 'user_fictional_03',
      kind: 'send_payment',
      channel: 'payment',
      payload: { amountCents: 2500, recipient: 'acct_fictional_01' },
      safety: OWNER_OK,
    });
    expect(t3Prop.decision).toBe('needs_confirmation');

    const spokenFail = finGate.confirm({
      actionId: t3Prop.actionId,
      userId: 'user_fictional_03',
      actionHash: t3Prop.actionHash,
      method: 'spoken_yes',
      safety: OWNER_OK,
    });
    expect(spokenFail.ok).toBe(false);
    expect(spokenFail.reasonCode).toBe('BLOCKED_PASSKEY_REQUIRED');

    const passkeyOk = finGate.confirm({
      actionId: t3Prop.actionId,
      userId: 'user_fictional_03',
      actionHash: t3Prop.actionHash,
      method: 'passkey',
      safety: OWNER_OK,
    });
    expect(passkeyOk.ok).toBe(true);

    // Idempotency key: duplicate execution is blocked
    const execCount = vi.fn(async () => 'ok');
    const idemReq = {
      userId: 'user_fictional_03',
      kind: 'set_reminder',
      channel: 'reminder' as const,
      payload: { label: 'hydrate' },
      safety: OWNER_OK,
      idempotencyKey: 'hydrate-once',
    };
    const first = await finGate.authorizeAndExecute(idemReq, undefined, execCount);
    const second = await finGate.authorizeAndExecute(idemReq, undefined, execCount);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    expect(second.reasonCode).toBe('DUPLICATE_IDEMPOTENCY_KEY');
    expect(execCount).toHaveBeenCalledTimes(1);

    // Per-channel budget limit (sms maxPerWindow = 2)
    for (let i = 0; i < 2; i++) {
      const req = {
        userId: 'user_fictional_03',
        kind: 'send_sms',
        channel: 'sms' as const,
        payload: { to: '+15550100102', seq: i },
        safety: OWNER_OK,
      };
      const p = finGate.propose(req);
      const c = finGate.confirm({
        actionId: p.actionId,
        userId: 'user_fictional_03',
        actionHash: p.actionHash,
        method: 'spoken_yes',
        safety: OWNER_OK,
      });
      const r = await finGate.authorizeAndExecute(req, c.token, async () => i);
      expect(r.ok).toBe(true);
    }
    const overBudget = finGate.propose({
      userId: 'user_fictional_03',
      kind: 'send_sms',
      channel: 'sms',
      payload: { to: '+15550100102', seq: 3 },
      safety: OWNER_OK,
    });
    expect(overBudget.allowed).toBe(false);
    expect(overBudget.reasonCode).toBe('BLOCKED_RATE_LIMIT');
  });
});
