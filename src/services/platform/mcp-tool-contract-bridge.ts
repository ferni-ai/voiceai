/**
 * Unified Typed MCP JSON-Schema Tool Contract Bridge & ActionGate Policy Auditor.
 *
 * Exports Zod-typed tool ontologies as Model Context Protocol (MCP) descriptors
 * with safety annotations, validates runtime invocation payloads, and audits
 * ActionGate policy-as-code compliance.
 *
 * @module services/platform/mcp-tool-contract-bridge
 */

import type { z } from 'zod';
import { compileZodToJsonSchema, type JsonSchemaProperty } from './zod-json-schema-compiler.js';

type ToolSideEffectClass =
  'read_only' | 'idempotent_write' | 'external_side_effect' | 'irreversible_external';

type ToolCapabilityTier = 'core' | 'domain' | 'external' | 'privileged';

export interface ToolOntologyContract {
  readonly name: string;
  readonly description: string;
  readonly domain: string;
  readonly capabilityTier: ToolCapabilityTier;
  readonly sideEffectClass: ToolSideEffectClass;
  readonly requiresActionGate: boolean;
  readonly requiresUserConfirmation: boolean;
  readonly latencyBudgetMs: number;
  readonly idempotencyKeyField?: string;
  readonly schema: z.ZodTypeAny;
}

interface McpToolAnnotations {
  readonly readOnlyHint: boolean;
  readonly destructiveHint: boolean;
  readonly idempotentHint: boolean;
  readonly openWorldHint: boolean;
  readonly actionGateRequired: boolean;
  readonly confirmationRequired: boolean;
  readonly latencyBudgetMs: number;
}

export interface McpToolDescriptor {
  readonly name: string;
  readonly description: string;
  readonly domain: string;
  readonly capabilityTier: ToolCapabilityTier;
  readonly inputSchema: JsonSchemaProperty;
  readonly annotations: McpToolAnnotations;
}

interface ContractAuditViolation {
  readonly toolName: string;
  readonly code:
    | 'missing_action_gate'
    | 'missing_confirmation_for_irreversible'
    | 'missing_description'
    | 'excessive_latency_budget'
    | 'missing_idempotency_key';
  readonly message: string;
}

export interface ContractAuditReport {
  readonly totalTools: number;
  readonly compliantCount: number;
  readonly violations: readonly ContractAuditViolation[];
  readonly passed: boolean;
}

export interface PayloadValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
}

export { compileZodToJsonSchema };

/**
 * Export a registry of typed tool ontology contracts as MCP descriptors.
 */
export function exportMcpToolDescriptors(
  contracts: readonly ToolOntologyContract[]
): readonly McpToolDescriptor[] {
  return contracts.map((contract) => ({
    name: contract.name,
    description: contract.description,
    domain: contract.domain,
    capabilityTier: contract.capabilityTier,
    inputSchema: compileZodToJsonSchema(contract.schema),
    annotations: {
      readOnlyHint: contract.sideEffectClass === 'read_only',
      destructiveHint: contract.sideEffectClass === 'irreversible_external',
      idempotentHint:
        contract.sideEffectClass === 'read_only' || contract.sideEffectClass === 'idempotent_write',
      openWorldHint:
        contract.sideEffectClass === 'external_side_effect' ||
        contract.sideEffectClass === 'irreversible_external',
      actionGateRequired: contract.requiresActionGate,
      confirmationRequired: contract.requiresUserConfirmation,
      latencyBudgetMs: contract.latencyBudgetMs,
    },
  }));
}

/**
 * Validate an invocation payload against a tool contract's Zod schema.
 */
export function validateToolInvocation(
  contract: ToolOntologyContract,
  payload: unknown
): PayloadValidationResult {
  const parsed = contract.schema.safeParse(payload);
  if (parsed.success) {
    return { valid: true, errors: [] };
  }
  return {
    valid: false,
    errors: parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`
    ),
  };
}

const MAX_VOICE_TOOL_LATENCY_BUDGET_MS = 10_000;

/**
 * Audit a tool ontology catalog for ActionGate policy-as-code compliance.
 */
export function auditMcpToolContracts(
  contracts: readonly ToolOntologyContract[]
): ContractAuditReport {
  const violations: ContractAuditViolation[] = [];
  let compliantCount = 0;

  for (const contract of contracts) {
    const startCount = violations.length;
    const isExternal =
      contract.sideEffectClass === 'external_side_effect' ||
      contract.sideEffectClass === 'irreversible_external';

    if (isExternal && !contract.requiresActionGate) {
      violations.push({
        toolName: contract.name,
        code: 'missing_action_gate',
        message: 'External side-effect tools must enforce UnifiedActionGate.',
      });
    }
    if (
      contract.sideEffectClass === 'irreversible_external' &&
      !contract.requiresUserConfirmation
    ) {
      violations.push({
        toolName: contract.name,
        code: 'missing_confirmation_for_irreversible',
        message: 'Irreversible external tools must require explicit user confirmation.',
      });
    }
    if (contract.description.trim().length < 10) {
      violations.push({
        toolName: contract.name,
        code: 'missing_description',
        message: 'Tool descriptor requires a clear description (>= 10 chars).',
      });
    }
    if (
      contract.latencyBudgetMs <= 0 ||
      contract.latencyBudgetMs > MAX_VOICE_TOOL_LATENCY_BUDGET_MS
    ) {
      violations.push({
        toolName: contract.name,
        code: 'excessive_latency_budget',
        message: `Latency budget must be between 1 and ${MAX_VOICE_TOOL_LATENCY_BUDGET_MS}ms.`,
      });
    }
    if (
      contract.sideEffectClass === 'external_side_effect' &&
      (!contract.idempotencyKeyField || contract.idempotencyKeyField.trim() === '')
    ) {
      violations.push({
        toolName: contract.name,
        code: 'missing_idempotency_key',
        message: 'External side-effect tools should declare an idempotencyKeyField.',
      });
    }

    if (violations.length === startCount) {
      compliantCount += 1;
    }
  }

  return {
    totalTools: contracts.length,
    compliantCount,
    violations,
    passed: violations.length === 0,
  };
}
