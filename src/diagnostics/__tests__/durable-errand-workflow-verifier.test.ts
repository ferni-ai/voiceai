import { describe, expect, it } from 'vitest';
import { verifyDurableErrandWorkflow } from '../durable-errand-workflow-verifier.js';

describe('verifyDurableErrandWorkflow', () => {
  it('marks a valid Temporal DAG with idempotency keys and compensation as durable_ready', () => {
    const report = verifyDurableErrandWorkflow({
      workflowId: 'errand-book-appointment',
      executionEngine: 'temporal',
      globalTimeoutSeconds: 600,
      steps: [
        {
          id: 'lookup-slots',
          kind: 'read',
          timeoutSeconds: 30,
          maxRetries: 3,
          backoffStrategy: 'exponential',
        },
        {
          id: 'cancel-slot',
          kind: 'mutating',
          idempotencyKey: 'cancel-{{errandId}}',
          timeoutSeconds: 30,
          maxRetries: 3,
          backoffStrategy: 'exponential',
          deadLetterTarget: 'dlq-errands',
        },
        {
          id: 'reserve-slot',
          kind: 'mutating',
          dependsOn: ['lookup-slots'],
          idempotencyKey: 'reserve-{{errandId}}',
          timeoutSeconds: 45,
          maxRetries: 3,
          backoffStrategy: 'exponential',
          compensationStepId: 'cancel-slot',
        },
      ],
    });

    expect(report.status).toBe('durable_ready');
    expect(report.isAcyclic).toBe(true);
    expect(report.idempotencyCoverage).toBe(1);
    expect(report.errorCount).toBe(0);
    expect(report.warningCount).toBe(0);
    expect(report.topologicalOrder).toContain('lookup-slots');
    expect(report.topologicalOrder.indexOf('lookup-slots')).toBeLessThan(
      report.topologicalOrder.indexOf('reserve-slot')
    );
  });

  it('flags cron_firestore polling and missing idempotency key as non_durable', () => {
    const report = verifyDurableErrandWorkflow({
      workflowId: 'legacy-cron-errand',
      executionEngine: 'cron_firestore',
      globalTimeoutSeconds: 300,
      steps: [
        {
          id: 'send-sms',
          kind: 'mutating',
          timeoutSeconds: 20,
          maxRetries: 2,
          backoffStrategy: 'exponential',
          deadLetterTarget: 'dlq-sms',
        },
      ],
    });

    expect(report.status).toBe('non_durable');
    expect(report.idempotencyCoverage).toBe(0);
    expect(report.findings.map((f) => f.code)).toContain('NON_DURABLE_ENGINE');
    expect(report.findings.map((f) => f.code)).toContain('MISSING_IDEMPOTENCY_KEY');
  });

  it('detects dependency cycles in the workflow graph', () => {
    const report = verifyDurableErrandWorkflow({
      workflowId: 'cyclic-errand',
      executionEngine: 'cloud_workflows',
      globalTimeoutSeconds: 120,
      steps: [
        {
          id: 'step-a',
          kind: 'read',
          dependsOn: ['step-b'],
          timeoutSeconds: 10,
          maxRetries: 1,
          backoffStrategy: 'exponential',
        },
        {
          id: 'step-b',
          kind: 'read',
          dependsOn: ['step-a'],
          timeoutSeconds: 10,
          maxRetries: 1,
          backoffStrategy: 'exponential',
        },
      ],
    });

    expect(report.status).toBe('non_durable');
    expect(report.isAcyclic).toBe(false);
    expect(report.findings.map((f) => f.code)).toContain('WORKFLOW_CYCLE_DETECTED');
  });

  it('returns warnings_only when mutating step lacks compensation/DLQ and uses fixed backoff', () => {
    const report = verifyDurableErrandWorkflow({
      workflowId: 'partial-resilience-errand',
      executionEngine: 'cloud_workflows',
      globalTimeoutSeconds: 180,
      steps: [
        {
          id: 'create-reminder',
          kind: 'mutating',
          idempotencyKey: 'rem-{{errandId}}',
          timeoutSeconds: 15,
          maxRetries: 2,
          backoffStrategy: 'fixed',
        },
      ],
    });

    expect(report.status).toBe('warnings_only');
    expect(report.errorCount).toBe(0);
    expect(report.warningCount).toBe(2);
    expect(report.findings.map((f) => f.code)).toEqual(
      expect.arrayContaining(['MISSING_COMPENSATION_OR_DLQ', 'NON_EXPONENTIAL_BACKOFF'])
    );
  });
});
