/**
 * Entity-Grounded Constrained Tool Schema Compiler (Beyond-Frontier Proof-Carrying Execution).
 *
 * Dynamically binds a caller's verified live `OntologyEntity` IDs (contacts,
 * calendar events, financial accounts, locations) into strict JSON-Schema
 * enum constraints so hallucinated external recipients or resource IDs become
 * syntactically and runtime impossible before tool execution.
 *
 * Strictly vendor-free and zero-PII-logging.
 *
 * @module services/platform/entity-constrained-schema
 */

type GroundedEntityKind =
  'contact' | 'calendar_event' | 'financial_account' | 'location' | 'commitment';

export interface VerifiedOntologyEntity {
  readonly id: string;
  readonly kind: GroundedEntityKind;
  readonly displayLabel: string;
  readonly active: boolean;
}

interface EntityBoundFieldSpec {
  readonly fieldName: string;
  readonly entityKind: GroundedEntityKind;
  readonly required: boolean;
  readonly description?: string;
}

interface PlainFieldSpec {
  readonly fieldName: string;
  readonly type: 'string' | 'number' | 'boolean';
  readonly required: boolean;
  readonly description?: string;
}

export interface ConstrainedToolBlueprint {
  readonly toolName: string;
  readonly description: string;
  readonly entityFields: readonly EntityBoundFieldSpec[];
  readonly plainFields: readonly PlainFieldSpec[];
}

interface ConstrainedPropertySchema {
  readonly type: string;
  readonly description?: string;
  readonly enum?: readonly string[];
}

export interface CompiledConstrainedToolSchema {
  readonly toolName: string;
  readonly description: string;
  readonly executable: boolean;
  readonly ungroundedRequiredFields: readonly string[];
  readonly boundEntityCounts: Record<string, number>;
  readonly inputSchema: {
    readonly type: 'object';
    readonly properties: Record<string, ConstrainedPropertySchema>;
    readonly required: readonly string[];
    readonly additionalProperties: false;
  };
}

export interface EntityGroundingCheck {
  readonly valid: boolean;
  readonly violations: readonly string[];
}

/**
 * Compile a tool blueprint against live verified entities so every entity-bound
 * parameter only accepts an exact enum of active IDs belonging to the caller.
 */
export function compileEntityConstrainedSchema(
  blueprint: ConstrainedToolBlueprint,
  liveEntities: readonly VerifiedOntologyEntity[]
): CompiledConstrainedToolSchema {
  const idsByKind = new Map<GroundedEntityKind, string[]>();
  for (const entity of liveEntities) {
    if (!entity.active || entity.id.trim() === '') continue;
    const list = idsByKind.get(entity.kind) ?? [];
    if (!list.includes(entity.id)) {
      list.push(entity.id);
      idsByKind.set(entity.kind, list);
    }
  }

  const properties: Record<string, ConstrainedPropertySchema> = {};
  const required: string[] = [];
  const ungroundedRequiredFields: string[] = [];
  const boundEntityCounts: Record<string, number> = {};

  for (const field of blueprint.entityFields) {
    const allowedIds = [...(idsByKind.get(field.entityKind) ?? [])].sort();
    boundEntityCounts[field.fieldName] = allowedIds.length;
    if (field.required) {
      required.push(field.fieldName);
      if (allowedIds.length === 0) {
        ungroundedRequiredFields.push(field.fieldName);
      }
    }
    properties[field.fieldName] = {
      type: 'string',
      enum: allowedIds,
      ...(field.description !== undefined ? { description: field.description } : {}),
    };
  }

  for (const field of blueprint.plainFields) {
    if (field.required) required.push(field.fieldName);
    properties[field.fieldName] = {
      type: field.type,
      ...(field.description !== undefined ? { description: field.description } : {}),
    };
  }

  return {
    toolName: blueprint.toolName,
    description: blueprint.description,
    executable: ungroundedRequiredFields.length === 0,
    ungroundedRequiredFields,
    boundEntityCounts,
    inputSchema: {
      type: 'object',
      properties,
      required,
      additionalProperties: false,
    },
  };
}

/**
 * Runtime proof-carrying check verifying a tool payload references ONLY
 * verified, active caller entities matching each field's declared kind.
 */
export function verifyEntityGroundedPayload(
  blueprint: ConstrainedToolBlueprint,
  liveEntities: readonly VerifiedOntologyEntity[],
  payload: Record<string, unknown>
): EntityGroundingCheck {
  const activeIdsByKind = new Map<GroundedEntityKind, Set<string>>();
  for (const entity of liveEntities) {
    if (!entity.active) continue;
    const set = activeIdsByKind.get(entity.kind) ?? new Set<string>();
    set.add(entity.id);
    activeIdsByKind.set(entity.kind, set);
  }

  const violations: string[] = [];
  for (const field of blueprint.entityFields) {
    const rawValue = payload[field.fieldName];
    if (rawValue === undefined || rawValue === null) {
      if (field.required) {
        violations.push(`Missing required entity field "${field.fieldName}".`);
      }
      continue;
    }
    if (typeof rawValue !== 'string') {
      violations.push(`Entity field "${field.fieldName}" must be a string ID.`);
      continue;
    }
    const allowed = activeIdsByKind.get(field.entityKind);
    if (!allowed || !allowed.has(rawValue)) {
      violations.push(
        `Ungrounded ${field.entityKind} ID for "${field.fieldName}": not in verified active ontology.`
      );
    }
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}
