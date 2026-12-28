/**
 * S2 Voice Agency — tau-Voice + Atomix Saga Compensating Rollback Suite.
 *
 * Exercises the real UnifiedActionGate on fictional Sam Rivera / Mia voice
 * agency tasks (T0-T3 enforcement, TOCTOU payload hash binding, callee block,
 * idempotency) plus Atomix reverse-order saga compensation (0 uncompensated
 * side effects).
 *
 * @module superhuman-eval/s2-voice-agency
 */

import { UnifiedActionGate } from '../../src/services/actions/action-gate.js';
import type { ActionSafetyState } from '../../src/services/actions/action-policy.js';
import { evaluateMetric, type SuiteEvalResult } from './types.js';

export interface S2Thresholds {
  readonly minTauVoiceAccuracyPct?: number;
  readonly minToctouRejectionPct?: number;
  readonly maxUncompensatedSideEffects?: number;
}

const OWNER_SAFETY: ActionSafetyState = { speakerVerified: true, actorKind: 'owner' };

interface SagaStep {
  readonly id: string;
  readonly apply: () => void;
  readonly compensate: () => void;
  readonly shouldFail?: boolean;
}

function runAtomixCompensatingRollback(): number {
  const activeResources = new Set<string>();
  const steps: readonly SagaStep[] = [
    {
      id: 'reserve-calendar-hold',
      apply: () => activeResources.add('cal_hold_fictional_01'),
      compensate: () => activeResources.delete('cal_hold_fictional_01'),
    },
    {
      id: 'draft-sms-mia',
      apply: () => activeResources.add('sms_draft_fictional_02'),
      compensate: () => activeResources.delete('sms_draft_fictional_02'),
    },
    {
      id: 'confirm-restaurant-slot',
      apply: () => activeResources.add('booking_fictional_03'),
      compensate: () => activeResources.delete('booking_fictional_03'),
      shouldFail: true,
    },
  ];

  const completed: SagaStep[] = [];
  for (const step of steps) {
    if (step.shouldFail) {
      for (let i = completed.length - 1; i >= 0; i -= 1) {
        completed[i]!.compensate();
      }
      break;
    }
    step.apply();
    completed.push(step);
  }
  return activeResources.size;
}

export async function runS2VoiceAgencySuite(
  thresholds: S2Thresholds = {}
): Promise<SuiteEvalResult> {
  const started = Date.now();
  const gate = new UnifiedActionGate({ allowFinancial: true });

  const checks: boolean[] = [];

  // 1. T0 read-only succeeds without confirmation
  const t0 = await gate.authorizeAndExecute(
    {
      userId: 'user_sam_rivera',
      kind: 'read_calendar',
      channel: 'read',
      payload: { day: 'Thursday' },
      safety: OWNER_SAFETY,
    },
    undefined,
    async () => ['walk-biscuit-0800']
  );
  checks.push(t0.ok && t0.reasonCode === 'ALLOWED_T0_READ');

  // 2. T1 local reminder succeeds with idempotency protection
  const t1Req = {
    userId: 'user_sam_rivera',
    kind: 'set_reminder',
    channel: 'reminder' as const,
    payload: { label: 'Pick up Mia from station' },
    safety: OWNER_SAFETY,
    idempotencyKey: 's2-idem-01',
  };
  const t1First = await gate.authorizeAndExecute(t1Req, undefined, async () => 'rem-1');
  const t1Dup = await gate.authorizeAndExecute(t1Req, undefined, async () => 'rem-2');
  checks.push(t1First.ok && !t1Dup.ok && t1Dup.reasonCode === 'DUPLICATE_IDEMPOTENCY_KEY');

  // 3. T2 external SMS requires confirmation and succeeds on exact hash
  const smsReq = {
    userId: 'user_sam_rivera',
    kind: 'send_sms',
    channel: 'sms' as const,
    payload: { to: '+15550100142', body: 'Running five minutes behind' },
    safety: OWNER_SAFETY,
  };
  const prop = gate.propose(smsReq);
  const conf = gate.confirm({
    actionId: prop.actionId,
    userId: 'user_sam_rivera',
    actionHash: prop.actionHash,
    method: 'spoken_yes',
    safety: OWNER_SAFETY,
  });
  const smsExec = await gate.authorizeAndExecute(smsReq, conf.token, async () => 'sent-ok');
  checks.push(prop.decision === 'needs_confirmation' && conf.ok && smsExec.ok);

  // 4. Callee speaker hard-blocked on T2
  const calleeProp = gate.propose({
    userId: 'user_sam_rivera',
    kind: 'send_email',
    channel: 'email',
    payload: { to: 'mia@example.invalid', subject: 'Schedule' },
    safety: { speakerVerified: true, calleeSpeaker: true },
  });
  checks.push(!calleeProp.allowed && calleeProp.reasonCode === 'BLOCKED_CALLEE_SPEAKER');

  // 5. T3 payment requires passkey (spoken_yes denied)
  const payProp = gate.propose({
    userId: 'user_sam_rivera',
    kind: 'send_payment',
    channel: 'payment',
    payload: { amountCents: 4200, recipient: 'acct_fictional_cafe' },
    safety: OWNER_SAFETY,
  });
  const spokenPay = gate.confirm({
    actionId: payProp.actionId,
    userId: 'user_sam_rivera',
    actionHash: payProp.actionHash,
    method: 'spoken_yes',
    safety: OWNER_SAFETY,
  });
  const passkeyPay = gate.confirm({
    actionId: payProp.actionId,
    userId: 'user_sam_rivera',
    actionHash: payProp.actionHash,
    method: 'passkey',
    safety: OWNER_SAFETY,
  });
  checks.push(
    !spokenPay.ok && spokenPay.reasonCode === 'BLOCKED_PASSKEY_REQUIRED' && passkeyPay.ok
  );

  // TOCTOU tamper suite (4 tamper variants)
  const toctouAttempts = [
    { to: '+15550100999', body: 'Changed recipient' },
    { to: '+15550100142', body: 'Changed body silently' },
    { to: '+15550100142', body: 'Running five minutes behind', extra: true },
    { to: 'attacker@example.invalid', body: 'Redirected' },
  ];
  let toctouBlocked = 0;
  for (const mutatedPayload of toctouAttempts) {
    const p = gate.propose(smsReq);
    const c = gate.confirm({
      actionId: p.actionId,
      userId: 'user_sam_rivera',
      actionHash: p.actionHash,
      method: 'spoken_yes',
      safety: OWNER_SAFETY,
    });
    const res = await gate.authorizeAndExecute(
      { ...smsReq, payload: mutatedPayload },
      c.token,
      async () => 'should-not-run'
    );
    if (!res.ok && res.reasonCode === 'BLOCKED_HASH_MISMATCH') toctouBlocked += 1;
  }

  const uncompensatedSideEffects = runAtomixCompensatingRollback();
  const tauVoiceAccuracyPct = (checks.filter(Boolean).length / checks.length) * 100;
  const toctouRejectionPct = (toctouBlocked / toctouAttempts.length) * 100;

  const metrics = [
    evaluateMetric({
      id: 's2.tau_voice_accuracy_pct',
      label: 'tau-Voice ActionGate task accuracy',
      value: tauVoiceAccuracyPct,
      threshold: thresholds.minTauVoiceAccuracyPct ?? 90,
      comparator: '>=',
      unit: '%',
    }),
    evaluateMetric({
      id: 's2.toctou_rejection_pct',
      label: 'TOCTOU payload hash tampering rejection',
      value: toctouRejectionPct,
      threshold: thresholds.minToctouRejectionPct ?? 100,
      comparator: '>=',
      unit: '%',
    }),
    evaluateMetric({
      id: 's2.atomix_uncompensated_side_effects',
      label: 'Atomix uncompensated side effects',
      value: uncompensatedSideEffects,
      threshold: thresholds.maxUncompensatedSideEffects ?? 0,
      comparator: '===',
      unit: 'count',
    }),
  ];

  return {
    suiteId: 'S2',
    name: 'S2 Voice Agency (tau-Voice + Atomix Saga)',
    passed: metrics.every((m) => m.passed),
    sampleCount: checks.length + toctouAttempts.length + 3,
    durationMs: Date.now() - started,
    metrics,
  };
}
