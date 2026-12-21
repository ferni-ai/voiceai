/**
 * Shared types and threshold comparison helpers for the S1-S5 Superhuman
 * Frontier Eval Suites.
 *
 * @module superhuman-eval/types
 */

export type SuiteId = 'S1' | 'S2' | 'S3' | 'S4' | 'S5';

export type MetricComparator = '<=' | '>=' | '===';

export interface EvalMetricResult {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly threshold: number;
  readonly comparator: MetricComparator;
  readonly unit: string;
  readonly passed: boolean;
}

export interface SuiteEvalResult {
  readonly suiteId: SuiteId;
  readonly name: string;
  readonly passed: boolean;
  readonly sampleCount: number;
  readonly durationMs: number;
  readonly metrics: readonly EvalMetricResult[];
}

export interface FrontierEvalReport {
  readonly passed: boolean;
  readonly generatedAtIso: string;
  readonly suites: readonly SuiteEvalResult[];
  readonly failedMetrics: readonly string[];
}

export function evaluateMetric(input: {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly threshold: number;
  readonly comparator: MetricComparator;
  readonly unit: string;
}): EvalMetricResult {
  const rounded = Math.round(input.value * 10_000) / 10_000;
  const passed =
    input.comparator === '<='
      ? rounded <= input.threshold
      : input.comparator === '>='
        ? rounded >= input.threshold
        : rounded === input.threshold;
  return { ...input, value: rounded, passed };
}
