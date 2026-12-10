/**
 * Reverse mapper for `LifeDataStore` ontology projections -> canonical records.
 * Split from `life-data.ts` to keep every module compact and readable (`<= 300` lines).
 *
 * @module memory/ontology/mapping/life-data-reverse
 */

import type { Env } from '../../../config/env-flag.js';
import { ontologyMappersEnabled } from './shared.js';
import type {
  LifeDataOntologyProjection,
  LifeDataReverseResult,
  LifeGoalRecord,
  LifeMilestoneRecord,
} from './types.js';

/** Reverse mapper: ontology projection -> canonical `LifeDataStore` record. */
export function ontologyToLifeData(
  projection: LifeDataOntologyProjection,
  env: Env = process.env
): LifeDataReverseResult {
  if (!ontologyMappersEnabled(env)) return { ok: false, reason: 'disabled' };
  const primary = projection.claims[0];
  if (!primary) return { ok: false, reason: 'invalid' };
  const meta = primary.metadata ?? {};
  const createdAt = primary.temporal.recordedAt;
  const updatedAt = primary.temporal.lastConfirmedAt;

  if (projection.kind === 'milestone') {
    return {
      ok: true,
      record: {
        kind: 'milestone',
        record: {
          id: projection.sourceId,
          userId: primary.userId,
          name: String(meta.name ?? projection.entity.canonicalName),
          category: String(meta.category ?? 'other'),
          ...(primary.temporal.eventDate ? { targetDate: primary.temporal.eventDate } : {}),
          status: (meta.status as LifeMilestoneRecord['status']) ?? 'planning',
          ...(typeof meta.budget === 'number' ? { budget: meta.budget } : {}),
          notes: String(meta.notes ?? ''),
          createdAt,
          updatedAt,
        },
      },
    };
  }

  if (projection.kind === 'goal') {
    return {
      ok: true,
      record: {
        kind: 'goal',
        record: {
          id: projection.sourceId,
          userId: primary.userId,
          title: String(meta.title ?? projection.entity.canonicalName),
          ...(typeof meta.description === 'string' ? { description: meta.description } : {}),
          category: String(meta.category ?? 'personal-growth'),
          timeframe: String(meta.timeframe ?? 'annual'),
          startDate: primary.temporal.validFrom ?? createdAt,
          ...(primary.temporal.eventDate ? { targetDate: primary.temporal.eventDate } : {}),
          status: (meta.status as LifeGoalRecord['status']) ?? 'in-progress',
          progressPercent: Number(meta.progressPercent ?? 0),
          ...(typeof meta.targetValue === 'number' ? { targetValue: meta.targetValue } : {}),
          ...(typeof meta.currentValue === 'number' ? { currentValue: meta.currentValue } : {}),
          ...(typeof meta.unit === 'string' ? { unit: meta.unit } : {}),
          notes: String(meta.notes ?? ''),
          createdAt,
          updatedAt,
        },
      },
    };
  }

  if (projection.kind === 'retirement') {
    return {
      ok: true,
      record: {
        kind: 'retirement',
        record: {
          id: projection.sourceId,
          userId: primary.userId,
          targetAge: Number(meta.targetAge ?? 65),
          currentAge: Number(meta.currentAge ?? 35),
          style: String(meta.style ?? 'flexible'),
          monthlyIncomeGoal: Number(meta.monthlyIncomeGoal ?? 0),
          currentSavings: Number(meta.currentSavings ?? 0),
          savingsProgress: Number(meta.savingsProgress ?? 0),
          createdAt,
          updatedAt,
        },
      },
    };
  }

  return {
    ok: true,
    record: {
      kind: 'budget',
      record: {
        id: projection.sourceId,
        userId: primary.userId,
        name: String(meta.name ?? projection.entity.canonicalName),
        totalBudget: Number(meta.totalBudget ?? 0),
        spent: Number(meta.spent ?? 0),
        remaining: Number(meta.remaining ?? 0),
        ...(typeof meta.linkedMilestoneId === 'string'
          ? { linkedMilestoneId: meta.linkedMilestoneId }
          : {}),
        createdAt,
        updatedAt,
      },
    },
  };
}
