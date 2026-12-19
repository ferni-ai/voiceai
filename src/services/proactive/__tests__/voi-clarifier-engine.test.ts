import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VOI_CLARIFIER_POLICY,
  evaluateVoiClarifier,
  type AttentionBudgetState,
  type ProposedActionCandidate,
} from '../voi-clarifier-engine.js';

const HEALTHY_BUDGET: AttentionBudgetState = {
  remainingBudget: 0.9,
  recentInterruptionsInWindow: 0,
  cognitiveLoad: 0.2,
  quietHours: false,
  inDeepFocus: false,
};

describe('evaluateVoiClarifier', () => {
  it('acts autonomously for low-uncertainty, low-severity, highly reversible actions', () => {
    const candidate: ProposedActionCandidate = {
      actionId: 'act-1',
      summary: 'fetch tomorrow weather forecast',
      uncertaintyEntropy: 0.1,
      consequenceSeverity: 0.1,
      reversibility: 1.0,
      deferrable: true,
    };

    const result = evaluateVoiClarifier(candidate, HEALTHY_BUDGET);
    expect(result.decision).toBe('act_autonomously');
    expect(result.reasonCode).toBe('LOW_RISK_REVERSIBLE_AUTONOMY');
    expect(result.budgetDebit).toBe(0);
    expect(result.clarifierPrompt).toBeNull();
  });

  it('asks a single clarifier and caps options when net VoI is positive', () => {
    const candidate: ProposedActionCandidate = {
      actionId: 'act-2',
      summary: 'send the dinner reschedule text to Alex',
      uncertaintyEntropy: 0.85,
      consequenceSeverity: 0.8,
      reversibility: 0.1,
      deferrable: false,
      clarifierOptions: ['7:00 PM', '7:30 PM', '8:00 PM', 'Tomorrow'],
    };

    const result = evaluateVoiClarifier(candidate, HEALTHY_BUDGET);
    expect(result.decision).toBe('ask_single_clarifier');
    expect(result.reasonCode).toBe('HIGH_VOI_SINGLE_CLARIFIER');
    expect(result.clarifierOptions).toEqual(['7:00 PM', '7:30 PM', '8:00 PM']);
    expect(result.clarifierPrompt).toContain('7:00 PM, 7:30 PM, 8:00 PM');
    expect(result.budgetDebit).toBe(DEFAULT_VOI_CLARIFIER_POLICY.clarifierBudgetDebit);
    expect(result.effectiveBudgetAfter).toBeCloseTo(
      result.effectiveBudgetBefore - result.budgetDebit,
      4
    );
  });

  it('defers to digest when caller attention budget is depleted and action is non-urgent', () => {
    const depletedBudget: AttentionBudgetState = {
      remainingBudget: 0.35,
      recentInterruptionsInWindow: 2,
      cognitiveLoad: 0.7,
      quietHours: false,
      inDeepFocus: true,
    };
    const candidate: ProposedActionCandidate = {
      actionId: 'act-3',
      summary: 'reorganize weekly reading reminders',
      uncertaintyEntropy: 0.7,
      consequenceSeverity: 0.4,
      reversibility: 0.4,
      deferrable: true,
    };

    const result = evaluateVoiClarifier(candidate, depletedBudget);
    expect(result.decision).toBe('defer_to_digest');
    expect(result.reasonCode).toBe('ATTENTION_BUDGET_DEPLETED_DEFER');
    expect(result.budgetDebit).toBe(0);
  });

  it('suppresses silent during quiet hours when interruption cost outweighs low VoI', () => {
    const quietBudget: AttentionBudgetState = {
      remainingBudget: 0.5,
      recentInterruptionsInWindow: 0,
      cognitiveLoad: 0.5,
      quietHours: true,
      inDeepFocus: false,
    };
    const candidate: ProposedActionCandidate = {
      actionId: 'act-4',
      summary: 'confirm a low-impact ambient suggestion',
      uncertaintyEntropy: 0.4,
      consequenceSeverity: 0.4,
      reversibility: 0.3,
      deferrable: false,
    };

    const result = evaluateVoiClarifier(candidate, quietBudget);
    expect(result.decision).toBe('suppress_silent');
    expect(result.reasonCode).toBe('LOW_VOI_SUPPRESS');
    expect(result.netValueOfInformation).toBeLessThan(0);
  });

  it('overrides depleted attention budget for urgent irreversible severity', () => {
    const exhaustedBudget: AttentionBudgetState = {
      remainingBudget: 0.1,
      recentInterruptionsInWindow: 3,
      cognitiveLoad: 0.9,
      quietHours: true,
      inDeepFocus: true,
    };
    const candidate: ProposedActionCandidate = {
      actionId: 'act-5',
      summary: 'cancel the non-refundable flight booking',
      uncertaintyEntropy: 0.8,
      consequenceSeverity: 0.95,
      reversibility: 0.05,
      deferrable: false,
      clarifyingQuestion: 'Should I cancel your non-refundable flight to Boston right now?',
    };

    const result = evaluateVoiClarifier(candidate, exhaustedBudget);
    expect(result.decision).toBe('ask_single_clarifier');
    expect(result.clarifierPrompt).toBe(
      'Should I cancel your non-refundable flight to Boston right now?'
    );
  });
});
