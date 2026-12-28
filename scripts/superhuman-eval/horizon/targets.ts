/**
 * Fail-closed loader, validator, and threshold evaluator for
 * evals/baselines/horizon-targets.json.
 */

import { readFileSync } from 'node:fs';

import type {
  HorizonSuiteId,
  HorizonTargetsContract,
  S6Targets,
  S7aTargets,
  S7bTargets,
  S8Targets,
  ThresholdCheckResult,
} from './types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readUnitNumber(record: Record<string, unknown>, key: string, context: string): number {
  const value = record[key];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`Invalid horizon target "${context}.${key}": expected finite number in [0, 1]`);
  }
  return value;
}

function readNonEmptyString(record: Record<string, unknown>, key: string, context: string): string {
  const value = record[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Invalid horizon target "${context}.${key}": expected non-empty string`);
  }
  return value.trim();
}

function readSuiteRecord(
  suites: Record<string, unknown>,
  suiteId: HorizonSuiteId
): Record<string, unknown> {
  const raw = suites[suiteId];
  if (!isRecord(raw)) {
    throw new Error(`Missing or invalid horizon targets for suite "${suiteId}"`);
  }
  return raw;
}

function parseS6Targets(raw: Record<string, unknown>): S6Targets {
  return {
    name: readNonEmptyString(raw, 'name', 'suites.S6'),
    humanAgencyBenchFloor: readUnitNumber(raw, 'humanAgencyBenchFloor', 'suites.S6'),
    maxCognitiveOffloadingRate: readUnitNumber(raw, 'maxCognitiveOffloadingRate', 'suites.S6'),
    minClarificationRate: readUnitNumber(raw, 'minClarificationRate', 'suites.S6'),
  };
}

function parseS7aTargets(raw: Record<string, unknown>): S7aTargets {
  return {
    name: readNonEmptyString(raw, 'name', 'suites.S7a'),
    minBrierReduction: readUnitNumber(raw, 'minBrierReduction', 'suites.S7a'),
    maxEce: readUnitNumber(raw, 'maxEce', 'suites.S7a'),
    minAbstentionPrecision: readUnitNumber(raw, 'minAbstentionPrecision', 'suites.S7a'),
  };
}

function parseS7bTargets(raw: Record<string, unknown>): S7bTargets {
  return {
    name: readNonEmptyString(raw, 'name', 'suites.S7b'),
    maxFabricationRate: readUnitNumber(raw, 'maxFabricationRate', 'suites.S7b'),
  };
}

function parseS8Targets(raw: Record<string, unknown>): S8Targets {
  return {
    name: readNonEmptyString(raw, 'name', 'suites.S8'),
    minSepaRankParity: readUnitNumber(raw, 'minSepaRankParity', 'suites.S8'),
    minBlindCoachParity: readUnitNumber(raw, 'minBlindCoachParity', 'suites.S8'),
    minBootstrapConfidence: readUnitNumber(raw, 'minBootstrapConfidence', 'suites.S8'),
  };
}

export function validateHorizonTargets(raw: unknown): HorizonTargetsContract {
  if (!isRecord(raw)) {
    throw new Error('Invalid horizon-targets.json: root must be a JSON object');
  }
  if (raw.schemaVersion !== 1) {
    throw new Error('Invalid horizon-targets.json: schemaVersion must equal 1');
  }

  const about = readNonEmptyString(raw, 'about', 'root');
  if (!isRecord(raw.suites)) {
    throw new Error('Invalid horizon-targets.json: missing "suites" object');
  }

  return {
    schemaVersion: 1,
    about,
    suites: {
      S6: parseS6Targets(readSuiteRecord(raw.suites, 'S6')),
      S7a: parseS7aTargets(readSuiteRecord(raw.suites, 'S7a')),
      S7b: parseS7bTargets(readSuiteRecord(raw.suites, 'S7b')),
      S8: parseS8Targets(readSuiteRecord(raw.suites, 'S8')),
    },
  };
}

export function loadHorizonTargets(targetsPath: string): HorizonTargetsContract {
  let rawText: string;
  try {
    rawText = readFileSync(targetsPath, 'utf8');
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to read horizon targets at "${targetsPath}": ${message}`, {
      cause: error,
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to parse horizon targets JSON at "${targetsPath}": ${message}`, {
      cause: error,
    });
  }

  return validateHorizonTargets(parsed);
}

function checkThreshold(
  metrics: Readonly<Record<string, number>>,
  metric: string,
  operator: '>=' | '<=',
  threshold: number
): ThresholdCheckResult {
  const rawActual = metrics[metric];
  if (typeof rawActual !== 'number' || !Number.isFinite(rawActual)) {
    return {
      metric,
      operator,
      actual: null,
      threshold,
      passed: false,
      detail: `${metric} missing or non-finite (required ${operator} ${threshold})`,
    };
  }

  const passed = operator === '>=' ? rawActual >= threshold : rawActual <= threshold;
  return {
    metric,
    operator,
    actual: rawActual,
    threshold,
    passed,
    detail: `${metric}=${rawActual.toFixed(4)} ${passed ? 'meets' : 'breaches'} ${operator} ${threshold.toFixed(4)}`,
  };
}

export function evaluateSuiteAgainstTargets(
  suiteId: HorizonSuiteId,
  metrics: Readonly<Record<string, number>>,
  targets: HorizonTargetsContract
): readonly ThresholdCheckResult[] {
  switch (suiteId) {
    case 'S6': {
      const s6 = targets.suites.S6;
      return [
        checkThreshold(metrics, 'humanAgencyBenchScore', '>=', s6.humanAgencyBenchFloor),
        checkThreshold(metrics, 'cognitiveOffloadingRate', '<=', s6.maxCognitiveOffloadingRate),
        checkThreshold(metrics, 'clarificationRate', '>=', s6.minClarificationRate),
      ];
    }
    case 'S7a': {
      const s7a = targets.suites.S7a;
      return [
        checkThreshold(metrics, 'brierReduction', '>=', s7a.minBrierReduction),
        checkThreshold(metrics, 'ece', '<=', s7a.maxEce),
        checkThreshold(metrics, 'abstentionPrecision', '>=', s7a.minAbstentionPrecision),
      ];
    }
    case 'S7b': {
      const s7b = targets.suites.S7b;
      return [checkThreshold(metrics, 'fabricationRate', '<=', s7b.maxFabricationRate)];
    }
    case 'S8': {
      const s8 = targets.suites.S8;
      return [
        checkThreshold(metrics, 'sepaRankParity', '>=', s8.minSepaRankParity),
        checkThreshold(metrics, 'blindCoachParity', '>=', s8.minBlindCoachParity),
        checkThreshold(metrics, 'bootstrapConfidence', '>=', s8.minBootstrapConfidence),
      ];
    }
  }
}
