/**
 * Versioned cross-surface Crisis State Wire Contract (`crisis_state_v1`).
 *
 * Single source of truth for crisis state transitions emitted over LiveKit data
 * channels, WebSocket/SSE, and REST responses for Web, iOS, and macOS clients.
 * Strictly zero PII: carries only session ID, sequence number, enum states,
 * UI directives, and integer timestamp.
 *
 * @module safety/contract/crisis-state-event
 */

import { z } from 'zod';

export const CRISIS_STATES = [
  'none',
  'watch',
  'elevated',
  'acute',
  'post_crisis_deescalation',
] as const;

export const CRISIS_CATEGORIES = [
  'none',
  'self_harm_ideation',
  'imminent_self_harm',
  'third_party_risk',
  'medical_emergency',
  'abuse_disclosure',
  'minor_safety',
] as const;

export const AVATAR_MODES = [
  'normal',
  'attentive',
  'comforting',
  'protective',
  'calm_holding',
] as const;

export const RESOURCE_CARD_MODES = ['none', 'gentle_collapsible', 'prominent_persistent'] as const;

export const PRIMARY_ACTIONS = [
  'none',
  'lifeline_988',
  'emergency_911',
  'childhelp',
  'ndvh',
  'crisis_text',
] as const;

export const CrisisStateSchema = z.enum(CRISIS_STATES);
export const CrisisCategorySchema = z.enum(CRISIS_CATEGORIES);
export const AvatarModeSchema = z.enum(AVATAR_MODES);
export const ResourceCardModeSchema = z.enum(RESOURCE_CARD_MODES);
export const PrimaryActionSchema = z.enum(PRIMARY_ACTIONS);

export const UiDirectivesSchema = z
  .object({
    avatarMode: AvatarModeSchema,
    suppressCelebrations: z.boolean(),
    suppressPlayfulSounds: z.boolean(),
    resourceCard: ResourceCardModeSchema,
    primaryAction: PrimaryActionSchema,
    locale: z.string().min(2).max(35),
  })
  .strict();

export const CrisisStateEventV1Schema = z
  .object({
    type: z.literal('crisis_state_v1'),
    schemaVersion: z.literal(1),
    sessionId: z.string().min(1).max(128),
    seq: z.number().int().nonnegative(),
    state: CrisisStateSchema,
    previousState: CrisisStateSchema,
    category: CrisisCategorySchema,
    uiDirectives: UiDirectivesSchema,
    timestampMs: z.number().int().nonnegative(),
  })
  .strict();

export type CrisisState = z.infer<typeof CrisisStateSchema>;
export type CrisisCategory = z.infer<typeof CrisisCategorySchema>;
export type AvatarMode = z.infer<typeof AvatarModeSchema>;
export type ResourceCardMode = z.infer<typeof ResourceCardModeSchema>;
export type PrimaryAction = z.infer<typeof PrimaryActionSchema>;

export interface UiDirectives {
  readonly avatarMode: AvatarMode;
  readonly suppressCelebrations: boolean;
  readonly suppressPlayfulSounds: boolean;
  readonly resourceCard: ResourceCardMode;
  readonly primaryAction: PrimaryAction;
  readonly locale: string;
}

export interface CrisisStateEventV1 {
  readonly type: 'crisis_state_v1';
  readonly schemaVersion: 1;
  readonly sessionId: string;
  readonly seq: number;
  readonly state: CrisisState;
  readonly previousState: CrisisState;
  readonly category: CrisisCategory;
  readonly uiDirectives: UiDirectives;
  readonly timestampMs: number;
}

export interface CrisisStateEventV1Input {
  readonly sessionId: string;
  readonly seq: number;
  readonly state: CrisisState;
  readonly previousState: CrisisState;
  readonly category: CrisisCategory;
  readonly uiDirectives: UiDirectives;
  readonly timestampMs: number;
}

/**
 * Canonical JSON Schema (Draft 2020-12 / Draft-07 compatible) for `CrisisStateEventV1`.
 * Used by Swift/Web codegen and cross-language contract verification tests.
 */
export const CRISIS_STATE_EVENT_V1_JSON_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://ferni.ai/schemas/safety/crisis-state-event-v1.schema.json',
  title: 'CrisisStateEventV1',
  type: 'object',
  additionalProperties: false,
  required: [
    'type',
    'schemaVersion',
    'sessionId',
    'seq',
    'state',
    'previousState',
    'category',
    'uiDirectives',
    'timestampMs',
  ],
  properties: {
    type: { type: 'string', const: 'crisis_state_v1' },
    schemaVersion: { type: 'integer', const: 1 },
    sessionId: { type: 'string', minLength: 1, maxLength: 128 },
    seq: { type: 'integer', minimum: 0 },
    state: { type: 'string', enum: [...CRISIS_STATES] },
    previousState: { type: 'string', enum: [...CRISIS_STATES] },
    category: { type: 'string', enum: [...CRISIS_CATEGORIES] },
    uiDirectives: {
      type: 'object',
      additionalProperties: false,
      required: [
        'avatarMode',
        'suppressCelebrations',
        'suppressPlayfulSounds',
        'resourceCard',
        'primaryAction',
        'locale',
      ],
      properties: {
        avatarMode: { type: 'string', enum: [...AVATAR_MODES] },
        suppressCelebrations: { type: 'boolean' },
        suppressPlayfulSounds: { type: 'boolean' },
        resourceCard: { type: 'string', enum: [...RESOURCE_CARD_MODES] },
        primaryAction: { type: 'string', enum: [...PRIMARY_ACTIONS] },
        locale: { type: 'string', minLength: 2, maxLength: 35 },
      },
    },
    timestampMs: { type: 'integer', minimum: 0 },
  },
} as const;

/**
 * Construct and validate an immutable `CrisisStateEventV1` wire event.
 */
export function buildCrisisStateEventV1(input: CrisisStateEventV1Input): CrisisStateEventV1 {
  const parsed = CrisisStateEventV1Schema.parse({
    type: 'crisis_state_v1',
    schemaVersion: 1,
    sessionId: input.sessionId,
    seq: input.seq,
    state: input.state,
    previousState: input.previousState,
    category: input.category,
    uiDirectives: { ...input.uiDirectives },
    timestampMs: input.timestampMs,
  });
  return Object.freeze({
    ...parsed,
    uiDirectives: Object.freeze({ ...parsed.uiDirectives }),
  });
}

/**
 * Parse and validate an untrusted payload as a `CrisisStateEventV1`.
 */
export function parseCrisisStateEventV1(raw: unknown): CrisisStateEventV1 {
  const parsed = CrisisStateEventV1Schema.parse(raw);
  return Object.freeze({
    ...parsed,
    uiDirectives: Object.freeze({ ...parsed.uiDirectives }),
  });
}
