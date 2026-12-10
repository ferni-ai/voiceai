/**
 * Strict Zod schema validator and immutable loader for Ferni's declarative
 * 6-SLI production SLO catalog (`evals/baselines/sre-slo-targets.json`).
 *
 * @module observability/slo/slo-catalog
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

const BUDGET_TOLERANCE = 1e-9;

export const WINDOW_MINUTES = {
  '5m': 5,
  '30m': 30,
  '1h': 60,
  '6h': 360,
  '3d': 4320,
  '30d': 43200,
} as const;

export type WindowKey = keyof typeof WINDOW_MINUTES;

export const REQUIRED_BURN_RULE_IDS = ['fast_burn', 'medium_burn', 'slow_burn'] as const;
export type BurnRuleId = (typeof REQUIRED_BURN_RULE_IDS)[number];

export type BurnSeverity = 'page' | 'ticket';
export type SliType = 'latency' | 'availability' | 'reliability' | 'canary';

export const REQUIRED_SLO_IDS = [
  'voice_turn_g2g_latency',
  'voice_call_completion',
  'tts_gateway_reliability',
  'llm_turn_reliability',
  'synthetic_canary_health',
  'ui_api_availability',
] as const;

export type SloId = (typeof REQUIRED_SLO_IDS)[number];

export interface BurnWindowRule {
  readonly id: BurnRuleId;
  readonly burnRateThreshold: number;
  readonly shortWindow: WindowKey;
  readonly shortWindowMinutes: number;
  readonly longWindow: WindowKey;
  readonly longWindowMinutes: number;
  readonly severity: BurnSeverity;
  readonly budgetConsumptionPercent: number;
}

export interface SloMinEvents {
  readonly shortWindow: number;
  readonly longWindow: number;
}

export interface SloTarget {
  readonly id: SloId;
  readonly title: string;
  readonly description: string;
  readonly sliType: SliType;
  readonly source: string;
  readonly target: number;
  readonly errorBudget: number;
  readonly windowDays: number;
  readonly thresholdMs?: number;
  readonly p95TargetMs?: number;
  readonly ttfwP95TargetMs?: number;
  readonly minEvents: SloMinEvents;
  readonly bypassMinEventsGuard: boolean;
}

export interface SloCatalog {
  readonly version: number;
  readonly about: string;
  readonly windowDays: number;
  readonly burnWindows: readonly BurnWindowRule[];
  readonly slos: readonly SloTarget[];
}

const WindowKeySchema = z.enum(['5m', '30m', '1h', '6h', '3d', '30d']);
const BurnRuleIdSchema = z.enum(REQUIRED_BURN_RULE_IDS);
const BurnSeveritySchema = z.enum(['page', 'ticket']);
const SliTypeSchema = z.enum(['latency', 'availability', 'reliability', 'canary']);
const SloIdSchema = z.enum(REQUIRED_SLO_IDS);

const BurnWindowRuleSchema = z
  .object({
    id: BurnRuleIdSchema,
    burnRateThreshold: z.number().finite().positive(),
    shortWindow: WindowKeySchema,
    shortWindowMinutes: z.number().int().positive(),
    longWindow: WindowKeySchema,
    longWindowMinutes: z.number().int().positive(),
    severity: BurnSeveritySchema,
    budgetConsumptionPercent: z.number().finite().gt(0).lte(100),
  })
  .strict()
  .superRefine((rule, ctx) => {
    if (WINDOW_MINUTES[rule.shortWindow] !== rule.shortWindowMinutes) {
      ctx.addIssue({
        code: 'custom',
        path: ['shortWindowMinutes'],
        message: `shortWindowMinutes (${rule.shortWindowMinutes}) must match ${rule.shortWindow}`,
      });
    }
    if (WINDOW_MINUTES[rule.longWindow] !== rule.longWindowMinutes) {
      ctx.addIssue({
        code: 'custom',
        path: ['longWindowMinutes'],
        message: `longWindowMinutes (${rule.longWindowMinutes}) must match ${rule.longWindow}`,
      });
    }
    if (rule.shortWindowMinutes >= rule.longWindowMinutes) {
      ctx.addIssue({
        code: 'custom',
        path: ['shortWindowMinutes'],
        message: 'shortWindowMinutes must be strictly less than longWindowMinutes',
      });
    }
  });

const SloMinEventsSchema = z
  .object({
    shortWindow: z.number().int().positive(),
    longWindow: z.number().int().positive(),
  })
  .strict()
  .superRefine((guard, ctx) => {
    if (guard.shortWindow > guard.longWindow) {
      ctx.addIssue({
        code: 'custom',
        path: ['shortWindow'],
        message: 'minEvents.shortWindow must be <= minEvents.longWindow',
      });
    }
  });

const SloTargetSchema = z
  .object({
    id: SloIdSchema,
    title: z.string().min(1),
    description: z.string().min(1),
    sliType: SliTypeSchema,
    source: z.string().min(1),
    target: z.number().finite().gt(0).lt(1),
    errorBudget: z.number().finite().gt(0).lt(1),
    windowDays: z.number().int().positive(),
    thresholdMs: z.number().int().positive().optional(),
    p95TargetMs: z.number().int().positive().optional(),
    ttfwP95TargetMs: z.number().int().positive().optional(),
    minEvents: SloMinEventsSchema,
    bypassMinEventsGuard: z.boolean(),
  })
  .strict()
  .superRefine((slo, ctx) => {
    const expectedBudget = 1 - slo.target;
    if (Math.abs(expectedBudget - slo.errorBudget) > BUDGET_TOLERANCE) {
      ctx.addIssue({
        code: 'custom',
        path: ['errorBudget'],
        message: `errorBudget (${slo.errorBudget}) must equal 1 - target (${expectedBudget})`,
      });
    }
  });

function validateUniqueRequiredIds<T extends string>(
  actual: readonly T[],
  required: readonly T[],
  pathKey: string,
  ctx: z.RefinementCtx
): void {
  const seen = new Set<T>();
  for (const id of actual) {
    if (seen.has(id)) {
      ctx.addIssue({
        code: 'custom',
        path: [pathKey],
        message: `Duplicate ${pathKey} entry: ${id}`,
      });
    }
    seen.add(id);
  }
  for (const id of required) {
    if (!seen.has(id)) {
      ctx.addIssue({
        code: 'custom',
        path: [pathKey],
        message: `Missing required ${pathKey} entry: ${id}`,
      });
    }
  }
}

export const SloCatalogSchema = z
  .object({
    version: z.literal(1),
    about: z.string().min(1),
    windowDays: z.number().int().positive(),
    burnWindows: z.array(BurnWindowRuleSchema).length(REQUIRED_BURN_RULE_IDS.length),
    slos: z.array(SloTargetSchema).length(REQUIRED_SLO_IDS.length),
  })
  .strict()
  .superRefine((catalog, ctx) => {
    validateUniqueRequiredIds(
      catalog.burnWindows.map((rule) => rule.id),
      REQUIRED_BURN_RULE_IDS,
      'burnWindows',
      ctx
    );
    validateUniqueRequiredIds(
      catalog.slos.map((slo) => slo.id),
      REQUIRED_SLO_IDS,
      'slos',
      ctx
    );
  });

function deepFreeze<T>(value: T): Readonly<T> {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) {
    return value;
  }
  Object.freeze(value);
  for (const nested of Object.values(value)) {
    deepFreeze(nested);
  }
  return value;
}

/**
 * Validates raw catalog data against `SloCatalogSchema` and returns a deeply
 * frozen immutable catalog instance.
 */
export function parseSloCatalog(raw: unknown): Readonly<SloCatalog> {
  const parsed = SloCatalogSchema.parse(raw);
  return deepFreeze(parsed);
}

const DEFAULT_CATALOG_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../evals/baselines/sre-slo-targets.json'
);

/**
 * Loads and validates the declarative production SLO catalog from
 * `evals/baselines/sre-slo-targets.json`, returning an immutable object.
 */
export function loadDefaultSloCatalog(
  catalogPath: string = DEFAULT_CATALOG_PATH
): Readonly<SloCatalog> {
  const rawText = readFileSync(catalogPath, 'utf8');
  const rawJson: unknown = JSON.parse(rawText);
  return parseSloCatalog(rawJson);
}
