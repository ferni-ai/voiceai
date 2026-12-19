/**
 * Strict Draft 2020-12 / MCP JSON-Schema compiler for Zod v3/v4 schemas.
 *
 * Strictly zero `as unknown as` casts and zero vendor SDK imports.
 *
 * @module services/platform/zod-json-schema-compiler
 */

import type { z } from 'zod';

export interface JsonSchemaProperty {
  readonly type?: string;
  readonly description?: string;
  readonly enum?: ReadonlyArray<string | number | boolean>;
  readonly items?: JsonSchemaProperty;
  readonly properties?: Record<string, JsonSchemaProperty>;
  readonly required?: readonly string[];
  readonly additionalProperties?: boolean;
  readonly default?: unknown;
  readonly nullable?: boolean;
  readonly anyOf?: readonly JsonSchemaProperty[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isZodSchemaLike(value: unknown): value is z.ZodTypeAny {
  return isRecord(value) && typeof value.safeParse === 'function';
}

function extractDef(schema: z.ZodTypeAny): {
  readonly def: Record<string, unknown>;
  readonly description: string | undefined;
} {
  const raw: Record<string, unknown> = isRecord(schema) ? schema : {};
  const zodInternal = isRecord(raw._zod) ? raw._zod : null;
  const def =
    zodInternal && isRecord(zodInternal.def)
      ? zodInternal.def
      : isRecord(raw.def)
        ? raw.def
        : isRecord(raw._def)
          ? raw._def
          : {};
  const topDesc = typeof raw.description === 'string' ? raw.description : undefined;
  const defDesc = typeof def.description === 'string' ? def.description : undefined;
  return { def, description: topDesc ?? defDesc };
}

function kindOf(def: Record<string, unknown>): string {
  if (typeof def.typeName === 'string') return def.typeName;
  if (typeof def.type === 'string') return def.type;
  return '';
}

function isOptionalSchema(schema: z.ZodTypeAny): boolean {
  const kind = kindOf(extractDef(schema).def);
  return (
    kind === 'ZodOptional' || kind === 'optional' || kind === 'ZodDefault' || kind === 'default'
  );
}

function withDescription(
  base: JsonSchemaProperty,
  description: string | undefined
): JsonSchemaProperty {
  return description !== undefined && description !== '' ? { ...base, description } : base;
}

function compileWrapper(kind: string, def: Record<string, unknown>): JsonSchemaProperty | null {
  if ((kind === 'ZodOptional' || kind === 'optional') && isZodSchemaLike(def.innerType)) {
    return compileZodToJsonSchema(def.innerType);
  }
  if ((kind === 'ZodNullable' || kind === 'nullable') && isZodSchemaLike(def.innerType)) {
    return { ...compileZodToJsonSchema(def.innerType), nullable: true };
  }
  if ((kind === 'ZodDefault' || kind === 'default') && isZodSchemaLike(def.innerType)) {
    const defaultVal: unknown =
      typeof def.defaultValue === 'function'
        ? (def.defaultValue as () => unknown)()
        : def.defaultValue;
    return { ...compileZodToJsonSchema(def.innerType), default: defaultVal };
  }
  if (kind === 'ZodEffects' && isZodSchemaLike(def.schema)) {
    return compileZodToJsonSchema(def.schema);
  }
  return null;
}

function compileEnumOrLiteral(
  kind: string,
  def: Record<string, unknown>
): JsonSchemaProperty | null {
  if (kind === 'ZodEnum' || kind === 'enum') {
    const rawValues: readonly unknown[] = Array.isArray(def.values)
      ? def.values
      : isRecord(def.entries)
        ? Object.values(def.entries)
        : [];
    const enumValues: readonly string[] = rawValues.filter(
      (v): v is string => typeof v === 'string'
    );
    return { type: 'string', enum: enumValues };
  }
  if (kind === 'ZodLiteral' || kind === 'literal') {
    const firstVal: unknown = Array.isArray(def.values) ? def.values[0] : undefined;
    const literalVal: unknown = def.value ?? firstVal;
    if (
      typeof literalVal === 'string' ||
      typeof literalVal === 'number' ||
      typeof literalVal === 'boolean'
    ) {
      return { type: typeof literalVal, enum: [literalVal] };
    }
  }
  return null;
}

function compilePrimitive(kind: string, def: Record<string, unknown>): JsonSchemaProperty | null {
  if (kind === 'ZodString' || kind === 'string') return { type: 'string' };
  if (kind === 'ZodNumber' || kind === 'number') return { type: 'number' };
  if (kind === 'ZodBoolean' || kind === 'boolean') return { type: 'boolean' };
  return compileEnumOrLiteral(kind, def);
}

function compileObject(rawShape: unknown): JsonSchemaProperty {
  const shapeObj: unknown =
    typeof rawShape === 'function' ? (rawShape as () => unknown)() : rawShape;
  const properties: Record<string, JsonSchemaProperty> = {};
  const required: string[] = [];

  if (isRecord(shapeObj)) {
    for (const [key, fieldSchema] of Object.entries(shapeObj)) {
      if (!isZodSchemaLike(fieldSchema)) continue;
      properties[key] = compileZodToJsonSchema(fieldSchema);
      if (!isOptionalSchema(fieldSchema)) {
        required.push(key);
      }
    }
  }

  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
    additionalProperties: false,
  };
}

/**
 * Compile a Zod schema into a strict Draft 2020-12 / MCP JSON-Schema object.
 */
export function compileZodToJsonSchema(schema: z.ZodTypeAny): JsonSchemaProperty {
  const { def, description } = extractDef(schema);
  const kind = kindOf(def);

  const wrapped = compileWrapper(kind, def);
  if (wrapped !== null) return withDescription(wrapped, description);

  const primitive = compilePrimitive(kind, def);
  if (primitive !== null) return withDescription(primitive, description);

  const arrayItem: unknown = def.element ?? (isZodSchemaLike(def.type) ? def.type : undefined);
  if ((kind === 'ZodArray' || kind === 'array') && isZodSchemaLike(arrayItem)) {
    return withDescription(
      { type: 'array', items: compileZodToJsonSchema(arrayItem) },
      description
    );
  }
  if ((kind === 'ZodUnion' || kind === 'union') && Array.isArray(def.options)) {
    const options = def.options.filter(isZodSchemaLike);
    return withDescription(
      { anyOf: options.map((opt) => compileZodToJsonSchema(opt)) },
      description
    );
  }
  if ((kind === 'ZodObject' || kind === 'object') && def.shape !== undefined) {
    return withDescription(compileObject(def.shape), description);
  }

  return withDescription({ type: 'object' }, description);
}
