import { describe, expect, it } from 'vitest';
import { auditCommitmentDrift, type TrackedCommitment } from '../commitment-drift-watchdog.js';

describe('auditCommitmentDrift', () => {
  const nowMs = 1_750_000_000_000;
  const hourMs = 60 * 60 * 1000;

  it('schedules a durable workflow when an assistant promise lacks workflow backing', () => {
    const commitments: TrackedCommitment[] = [
      {
        commitmentId: 'c-unscheduled',
        owner: 'assistant',
        promisedAtMs: nowMs - hourMs,
        dueAtMs: nowMs + 3 * hourMs,
        workflowStatus: 'unscheduled',
        workflowAttempts: 0,
        callerNotifiedOfDelay: false,
        criticality: 0.8,
      },
    ];

    const report = auditCommitmentDrift(commitments, nowMs);
    expect(report.atRiskCount).toBe(1);
    expect(report.items[0].action).toBe('schedule_durable_workflow');
    expect(report.items[0].reasonCodes).toContain('UNSCHEDULED_ASSISTANT_PROMISE');
  });

  it('retries failed workflows below max attempts and escalates once retries are exhausted', () => {
    const commitments: TrackedCommitment[] = [
      {
        commitmentId: 'c-retry',
        owner: 'assistant',
        promisedAtMs: nowMs - hourMs,
        dueAtMs: nowMs + hourMs,
        workflowStatus: 'failed',
        workflowAttempts: 1,
        callerNotifiedOfDelay: false,
        criticality: 0.7,
      },
      {
        commitmentId: 'c-exhausted',
        owner: 'assistant',
        promisedAtMs: nowMs - hourMs,
        dueAtMs: nowMs + hourMs,
        workflowStatus: 'failed',
        workflowAttempts: 3,
        callerNotifiedOfDelay: false,
        criticality: 0.9,
      },
    ];

    const report = auditCommitmentDrift(commitments, nowMs);
    expect(report.items[0].action).toBe('retry_failed_workflow');
    expect(report.items[1].action).toBe('apologize_and_reschedule');
    expect(report.items[1].reasonCodes).toContain('WORKFLOW_RETRIES_EXHAUSTED');
  });

  it('flags breached assistant promises for apology and rescheduling while scoring reliability', () => {
    const commitments: TrackedCommitment[] = [
      {
        commitmentId: 'c-done',
        owner: 'assistant',
        promisedAtMs: nowMs - 2 * hourMs,
        dueAtMs: nowMs - hourMs,
        workflowStatus: 'completed',
        workflowAttempts: 1,
        callerNotifiedOfDelay: false,
        criticality: 0.6,
      },
      {
        commitmentId: 'c-breached',
        owner: 'assistant',
        promisedAtMs: nowMs - 3 * hourMs,
        dueAtMs: nowMs - hourMs,
        workflowStatus: 'queued',
        workflowAttempts: 1,
        callerNotifiedOfDelay: false,
        criticality: 0.95,
      },
    ];

    const report = auditCommitmentDrift(commitments, nowMs);
    expect(report.healthyCount).toBe(1);
    expect(report.breachedCount).toBe(1);
    expect(report.reliabilityScore).toBe(50);
    expect(report.items[1].action).toBe('apologize_and_reschedule');
    expect(report.items[1].reasonCodes).toContain('SLA_BREACHED');
  });
});
