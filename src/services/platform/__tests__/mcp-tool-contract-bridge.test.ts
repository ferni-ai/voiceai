import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  auditMcpToolContracts,
  compileZodToJsonSchema,
  exportMcpToolDescriptors,
  validateToolInvocation,
  type ToolOntologyContract,
} from '../mcp-tool-contract-bridge.js';

const SEND_REMINDER_CONTRACT: ToolOntologyContract = {
  name: 'schedule_followup_reminder',
  description: 'Schedule an idempotent follow-up reminder through ActionGate.',
  domain: 'productivity',
  capabilityTier: 'external',
  sideEffectClass: 'external_side_effect',
  requiresActionGate: true,
  requiresUserConfirmation: false,
  latencyBudgetMs: 1200,
  idempotencyKeyField: 'requestId',
  schema: z.object({
    requestId: z.string().describe('Unique idempotency key'),
    message: z.string().describe('Reminder message'),
    channel: z.enum(['push', 'sms']).default('push'),
    delayMinutes: z.number().optional(),
  }),
};

describe('mcp-tool-contract-bridge', () => {
  it('compiles Zod schemas to strict MCP descriptors and validates payloads', () => {
    const [descriptor] = exportMcpToolDescriptors([SEND_REMINDER_CONTRACT]);
    const schema = compileZodToJsonSchema(SEND_REMINDER_CONTRACT.schema);

    expect(descriptor?.name).toBe('schedule_followup_reminder');
    expect(descriptor?.annotations.actionGateRequired).toBe(true);
    expect(descriptor?.annotations.openWorldHint).toBe(true);
    expect(schema.type).toBe('object');
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toEqual(['requestId', 'message']);
    expect(schema.properties?.channel?.enum).toEqual(['push', 'sms']);

    const ok = validateToolInvocation(SEND_REMINDER_CONTRACT, {
      requestId: 'req-1',
      message: 'Check in tomorrow',
    });
    expect(ok.valid).toBe(true);

    const bad = validateToolInvocation(SEND_REMINDER_CONTRACT, { message: 42 });
    expect(bad.valid).toBe(false);
    expect(bad.errors.length).toBeGreaterThan(0);
  });

  it('audits ActionGate and irreversible confirmation policy compliance', () => {
    const clean = auditMcpToolContracts([SEND_REMINDER_CONTRACT]);
    expect(clean.passed).toBe(true);
    expect(clean.compliantCount).toBe(1);

    const unsafe: ToolOntologyContract = {
      ...SEND_REMINDER_CONTRACT,
      name: 'wire_transfer_unconfirmed',
      sideEffectClass: 'irreversible_external',
      requiresActionGate: false,
      requiresUserConfirmation: false,
    };
    const report = auditMcpToolContracts([unsafe]);
    expect(report.passed).toBe(false);
    expect(report.violations.map((v) => v.code)).toContain('missing_action_gate');
    expect(report.violations.map((v) => v.code)).toContain('missing_confirmation_for_irreversible');
  });
});
