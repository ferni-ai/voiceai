/**
 * Tests for Unified ActionGate Policy-as-Code Verifier
 */

import { describe, it, expect } from 'vitest';
import {
  auditActionGatePolicies,
  type OutboundActionProposal,
} from '../action-gate-policy-auditor.js';

function makeValidProposal(overrides?: Partial<OutboundActionProposal>): OutboundActionProposal {
  return {
    actionId: 'act-1',
    channel: 'sms',
    routedViaActionGate: true,
    recipientVerified: true,
    hasExplicitConsent: true,
    idempotencyKey: 'idem-abc123',
    localHour: 14,
    hourlySentCount: 0,
    dailySentCount: 1,
    ...overrides,
  };
}

describe('auditActionGatePolicies', () => {
  it('allows compliant ActionGate-routed outbound actions', () => {
    const report = auditActionGatePolicies({
      proposals: [makeValidProposal()],
    });

    expect(report.status).toBe('compliant');
    expect(report.allowedCount).toBe(1);
    expect(report.deniedCount).toBe(0);
    expect(report.bypassCount).toBe(0);
    expect(report.complianceRate).toBe(1);
  });

  it('denies direct ActionGate bypasses and missing idempotency keys', () => {
    const report = auditActionGatePolicies({
      proposals: [
        makeValidProposal({
          actionId: 'act-bypass',
          routedViaActionGate: false,
          idempotencyKey: '',
        }),
      ],
    });

    expect(report.status).toBe('policy_violations');
    expect(report.deniedCount).toBe(1);
    expect(report.bypassCount).toBe(1);
    const codes = report.results[0].findings.map((f) => f.code);
    expect(codes).toContain('ACTION_GATE_BYPASS');
    expect(codes).toContain('MISSING_IDEMPOTENCY_KEY');
  });

  it('defers non-urgent dispatches during local quiet hours but allows urgent ones', () => {
    const report = auditActionGatePolicies({
      proposals: [
        makeValidProposal({ actionId: 'act-late', localHour: 23, urgent: false }),
        makeValidProposal({ actionId: 'act-urgent', localHour: 23, urgent: true }),
      ],
    });

    expect(report.status).toBe('deferred_only');
    expect(report.deferredCount).toBe(1);
    expect(report.allowedCount).toBe(1);
    expect(report.results[0].decision).toBe('defer');
    expect(report.results[0].findings[0].code).toBe('QUIET_HOURS');
    expect(report.results[1].decision).toBe('allow');
  });

  it('enforces per-channel hourly deferrals and daily budget hard denials', () => {
    const report = auditActionGatePolicies({
      proposals: [
        makeValidProposal({ actionId: 'act-hour', channel: 'voice_call', hourlySentCount: 2 }),
        makeValidProposal({ actionId: 'act-day', channel: 'voice_call', dailySentCount: 4 }),
      ],
    });

    expect(report.status).toBe('policy_violations');
    expect(report.results[0].decision).toBe('defer');
    expect(report.results[0].findings[0].code).toBe('HOURLY_BUDGET_EXCEEDED');
    expect(report.results[1].decision).toBe('deny');
    expect(report.results[1].findings[0].code).toBe('DAILY_BUDGET_EXCEEDED');
  });
});
