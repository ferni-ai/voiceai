import { describe, expect, it } from 'vitest';
import { verifyMcpToolPolicy, type McpToolContract } from '../mcp-policy-verifier.js';

const SEND_EMAIL_CONTRACT: McpToolContract = {
  name: 'gmail.send_message',
  riskTier: 'external_side_effect',
  requiredArgs: ['to', 'subject', 'body'],
  allowedEgressHosts: ['gmail.googleapis.com', '*.googleapis.com'],
  requiresConsent: true,
  requiresIdempotencyKey: true,
};

describe('mcp-policy-verifier', () => {
  it('allows a fully attested external_side_effect invocation with deterministic digest', () => {
    const verdict = verifyMcpToolPolicy(SEND_EMAIL_CONTRACT, {
      callerId: 'user-1',
      args: { to: 'alex@example.com', subject: 'Hello', body: 'Checking in' },
      idempotencyKey: 'idem-1',
      consentTokenVerified: true,
      actionGateTicketId: 'ag-ticket-42',
      targetHost: 'gmail.googleapis.com',
    });

    expect(verdict.allowed).toBe(true);
    expect(verdict.decision).toBe('allow');
    expect(verdict.violations).toEqual([]);
    expect(verdict.contractDigest).toMatch(/^mcp-[0-9a-f]{8}$/);
  });

  it('denies outbound calls missing ActionGate ticket, consent, idempotency, or allowed host', () => {
    const verdict = verifyMcpToolPolicy(SEND_EMAIL_CONTRACT, {
      callerId: 'user-1',
      args: { to: 'alex@example.com', subject: '' },
      targetHost: 'evil.example.net',
    });

    expect(verdict.allowed).toBe(false);
    expect(verdict.decision).toBe('deny');
    const codes = verdict.violations.map((v) => v.code);
    expect(codes).toContain('missing_required_arg');
    expect(codes).toContain('missing_action_gate_ticket');
    expect(codes).toContain('missing_idempotency_key');
    expect(codes).toContain('unverified_consent');
    expect(codes).toContain('egress_host_blocked');
  });

  it('escalates financial_or_legal tier to require_human_approval even when preconditions pass', () => {
    const verdict = verifyMcpToolPolicy(
      {
        name: 'plaid.initiate_transfer',
        riskTier: 'financial_or_legal',
        requiredArgs: ['amountCents', 'destinationAccount'],
        requiresConsent: true,
        requiresIdempotencyKey: true,
      },
      {
        callerId: 'user-1',
        args: { amountCents: 5000, destinationAccount: 'acct-9' },
        idempotencyKey: 'tx-1',
        consentTokenVerified: true,
        actionGateTicketId: 'ag-99',
      }
    );

    expect(verdict.allowed).toBe(false);
    expect(verdict.decision).toBe('require_human_approval');
    expect(verdict.violations[0]?.code).toBe('high_risk_approval_required');
  });

  it('allows read_only tools without ActionGate tickets or consent tokens', () => {
    const verdict = verifyMcpToolPolicy(
      {
        name: 'weather.get_forecast',
        riskTier: 'read_only',
        requiredArgs: ['city'],
        requiresConsent: false,
        requiresIdempotencyKey: false,
      },
      { callerId: 'user-1', args: { city: 'Boston' } }
    );

    expect(verdict.allowed).toBe(true);
    expect(verdict.decision).toBe('allow');
  });
});
