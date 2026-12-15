/**
 * Finished-work owner report builders (PR 2 of docs/plans/2026-12-12-done-reports.md).
 *
 * Pure formatters for durable workflows, scheduled routines, and goal milestones.
 * Every headline uses fixed copy plus the owner's own label, never another
 * person's words, numbers, or emails.
 *
 * @module services/owner-reports/finished-work
 */

import { REPORT_LINE_MAX, reportLine, type OwnerReport } from './owner-report.js';

export type FinishedWorkEvent =
  | {
      readonly kind: 'workflow';
      readonly userId: string;
      readonly runId: string;
      readonly label: string;
      readonly status: 'completed' | 'failed' | 'needs_input';
      readonly completedSteps?: number;
      readonly reason?: string;
    }
  | {
      readonly kind: 'routine';
      readonly userId: string;
      readonly executionId: string;
      readonly label: string;
      readonly status: 'completed' | 'failed';
      readonly actionsRun?: number;
    }
  | {
      readonly kind: 'goal';
      readonly userId: string;
      readonly milestoneId: string;
      readonly goalTitle: string;
      readonly milestoneLabel: string;
      readonly percentComplete?: number;
    };

function cleanLabel(raw: string, fallback: string): string {
  const cleaned = reportLine(raw)
    .slice(0, REPORT_LINE_MAX)
    .replace(/[.!?]+$/, '');
  return cleaned.length > 0 ? cleaned : fallback;
}

function workflowReport(event: Extract<FinishedWorkEvent, { kind: 'workflow' }>): OwnerReport {
  const label = cleanLabel(event.label, 'Your workflow');
  if (event.status === 'completed') {
    const count =
      typeof event.completedSteps === 'number' && event.completedSteps > 0
        ? ` (${event.completedSteps} ${event.completedSteps === 1 ? 'step' : 'steps'} done)`
        : '';
    return {
      userId: event.userId,
      source: 'workflow',
      sourceId: event.runId,
      headline: reportLine(`${label} finished${count}.`),
      needsYou: false,
    };
  }
  if (event.status === 'needs_input') {
    const detail = event.reason ? ` ${cleanLabel(event.reason, '')}.` : '';
    return {
      userId: event.userId,
      source: 'workflow',
      sourceId: event.runId,
      headline: reportLine(`${label} paused and needs your call.${detail}`),
      needsYou: true,
    };
  }
  return {
    userId: event.userId,
    source: 'workflow',
    sourceId: event.runId,
    headline: reportLine(`${label} could not finish and needs a quick look.`),
    needsYou: true,
  };
}

function routineReport(event: Extract<FinishedWorkEvent, { kind: 'routine' }>): OwnerReport {
  const label = cleanLabel(event.label, 'Your routine');
  if (event.status === 'completed') {
    const count =
      typeof event.actionsRun === 'number' && event.actionsRun > 0
        ? `: ${event.actionsRun} ${event.actionsRun === 1 ? 'item' : 'items'} handled`
        : '';
    return {
      userId: event.userId,
      source: 'routine',
      sourceId: event.executionId,
      headline: reportLine(`${label} ran${count}.`),
      needsYou: false,
    };
  }
  return {
    userId: event.userId,
    source: 'routine',
    sourceId: event.executionId,
    headline: reportLine(`${label} hit a snag and needs you to check it.`),
    needsYou: true,
  };
}

function goalReport(event: Extract<FinishedWorkEvent, { kind: 'goal' }>): OwnerReport {
  const goal = cleanLabel(event.goalTitle, 'your goal');
  const milestone = cleanLabel(event.milestoneLabel, 'a new milestone');
  const pct =
    typeof event.percentComplete === 'number' &&
    Number.isFinite(event.percentComplete) &&
    event.percentComplete > 0 &&
    event.percentComplete <= 100
      ? ` (${Math.round(event.percentComplete)}% there)`
      : '';
  return {
    userId: event.userId,
    source: 'goal',
    sourceId: event.milestoneId,
    headline: reportLine(`Milestone reached on ${goal}: ${milestone}${pct}.`),
    needsYou: false,
  };
}

/** Build an owner report when a workflow, routine, or goal milestone finishes or needs input. */
export function buildFinishedWorkReport(event: FinishedWorkEvent): OwnerReport {
  if (event.kind === 'workflow') return workflowReport(event);
  if (event.kind === 'routine') return routineReport(event);
  return goalReport(event);
}
