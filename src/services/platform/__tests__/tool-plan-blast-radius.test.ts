import { describe, expect, it } from 'vitest';
import { simulateToolPlanBlastRadius, type PlannedToolStep } from '../tool-plan-blast-radius.js';

describe('simulateToolPlanBlastRadius', () => {
  it('auto-executes pure T0 read-only reversible plans', () => {
    const steps: PlannedToolStep[] = [
      {
        stepId: 's1',
        toolName: 'calendar.listEvents',
        summary: 'List upcoming meetings',
        riskTier: 'T0',
        reversible: true,
        externalRecipientsCount: 0,
        financialImpactUsd: 0,
        touchesSensitiveData: false,
      },
    ];

    const result = simulateToolPlanBlastRadius('plan-read', steps);
    expect(result.approvalMode).toBe('auto_execute');
    expect(result.severity).toBe('low');
    expect(result.aggregateScore).toBe(0);
    expect(result.voicePreview).toContain('Safe to run 1');
  });

  it('requires single confirmation for bounded reversible T1 write with 1 external recipient', () => {
    const steps: PlannedToolStep[] = [
      {
        stepId: 's1',
        toolName: 'calendar.updateEvent',
        summary: 'Move coffee with Alex to 4pm',
        riskTier: 'T1',
        reversible: true,
        externalRecipientsCount: 1,
        financialImpactUsd: 0,
        touchesSensitiveData: false,
      },
    ];

    const result = simulateToolPlanBlastRadius('plan-cal', steps);
    expect(result.approvalMode).toBe('single_confirmation');
    expect(result.severity).toBe('moderate');
    expect(result.totalExternalRecipients).toBe(1);
    expect(result.voicePreview).toContain('Want me to go ahead?');
  });

  it('amplifies blast radius across unsafe cascades and requires explicit stepwise approval', () => {
    const steps: PlannedToolStep[] = [
      {
        stepId: 's1',
        toolName: 'email.send',
        summary: 'Send contract confirmation to vendor',
        riskTier: 'T2',
        reversible: false,
        externalRecipientsCount: 4,
        financialImpactUsd: 0,
        touchesSensitiveData: true,
      },
      {
        stepId: 's2',
        toolName: 'payments.initiateTransfer',
        summary: 'Pay deposit invoice',
        riskTier: 'T3',
        reversible: false,
        externalRecipientsCount: 1,
        financialImpactUsd: 1_500,
        touchesSensitiveData: true,
        dependsOnStepIds: ['s1'],
      },
    ];

    const result = simulateToolPlanBlastRadius('plan-high', steps);
    expect(result.approvalMode).toBe('explicit_stepwise_approval');
    expect(result.severity).toBe('critical');
    expect(result.irreversibleStepIds).toEqual(['s1', 's2']);
    expect(result.stepBreakdowns[1]?.cascadeAmplifier).toBe(1.25);
    expect(result.totalFinancialImpactUsd).toBe(1_500);
    expect(result.voicePreview).toContain('Review each step');
  });

  it('blocks any plan that attempts to bypass UnifiedActionGate', () => {
    const steps: PlannedToolStep[] = [
      {
        stepId: 's1',
        toolName: 'sms.rawSend',
        summary: 'Raw SMS send bypassing ActionGate',
        riskTier: 'T2',
        reversible: false,
        externalRecipientsCount: 1,
        financialImpactUsd: 0,
        touchesSensitiveData: false,
        bypassesActionGate: true,
      },
    ];

    const result = simulateToolPlanBlastRadius('plan-bypass', steps);
    expect(result.approvalMode).toBe('blocked_policy_violation');
    expect(result.policyViolationStepIds).toEqual(['s1']);
    expect(result.voicePreview).toContain('Blocked');
  });
});
