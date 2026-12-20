/**
 * Superhuman ("Better Than Human") insight derivation and parallel signal fetcher.
 *
 * @module services/cross-persona/superhuman-insight-scanners
 */

import {
  assessBurnoutRisk,
  findDormantDreams,
  findUpcomingDates,
  loadUserCommitments,
  type BurnoutAssessment,
  type Commitment,
} from '../superhuman/index.js';
import type { NewCrossPersonaInsight } from './insight-types.js';

type CommitmentInsightInput = Pick<Commitment, 'status' | 'summary' | 'followUpAfter'>;
type BurnoutInsightInput = Pick<BurnoutAssessment, 'risk' | 'factors'>;

interface SuperhumanInsightInputs {
  commitments: CommitmentInsightInput[] | null;
  burnout: BurnoutInsightInput | null;
  dormantDreams: Array<{ dreamTitle: string }> | null;
  upcomingDates: Array<{
    date: { name: string; month: number; day: number; importance: number };
    daysUntil: number;
  }> | null;
}

function deriveCommitmentInsights(
  commitments: CommitmentInsightInput[] | null,
  nowMs: number
): NewCrossPersonaInsight[] {
  if (!commitments || commitments.length === 0) return [];
  const out: NewCrossPersonaInsight[] = [];
  const active = commitments.filter((c) => c.status === 'active');
  const overdue = active.filter(
    (c) => typeof c.followUpAfter === 'number' && c.followUpAfter < nowMs
  );

  const firstOverdue = overdue[0];
  if (overdue.length > 0 && firstOverdue !== undefined) {
    out.push({
      source: 'ferni',
      target: 'all',
      priority: 'high',
      content: `You mentioned ${overdue.length > 1 ? 'some things' : 'something'} you wanted to do: "${firstOverdue.summary}". Just checking in - no pressure.`,
      category: 'commitment-followup',
      proactive: true,
      oneTime: true,
    });
  }

  if (active.length >= 3) {
    out.push({
      source: 'ferni',
      target: 'maya',
      priority: 'normal',
      content: `${active.length} active commitments right now. Might be worth helping prioritize or let some go.`,
      category: 'commitment-load',
      proactive: false,
      oneTime: true,
    });
  }

  return out;
}

function deriveBurnoutInsights(burnout: BurnoutInsightInput | null): NewCrossPersonaInsight[] {
  if (!burnout) return [];
  if (burnout.risk === 'high' || burnout.risk === 'critical') {
    const signalDescriptions =
      burnout.factors?.map((f) => f.factor).join(', ') || 'exhaustion patterns';
    return [
      {
        source: 'system',
        target: 'all',
        priority: 'critical',
        content: `⚠️ Burnout signals detected: ${signalDescriptions}. Gentle care needed.`,
        category: 'burnout-warning',
        proactive: true,
        oneTime: true,
      },
    ];
  }
  if (burnout.risk === 'moderate') {
    return [
      {
        source: 'maya',
        target: 'all',
        priority: 'high',
        content: `Some signs of depletion showing up. A rest day or lighter load might help.`,
        category: 'capacity-warning',
        proactive: true,
        oneTime: true,
      },
    ];
  }
  return [];
}

/** Derive "Better Than Human" insights from fetched superhuman signals. */
export function deriveSuperhumanInsights(
  inputs: SuperhumanInsightInputs,
  nowMs: number
): NewCrossPersonaInsight[] {
  const out: NewCrossPersonaInsight[] = [
    ...deriveCommitmentInsights(inputs.commitments, nowMs),
    ...deriveBurnoutInsights(inputs.burnout),
  ];

  const topReminder = inputs.dormantDreams?.[0];
  if (topReminder !== undefined) {
    out.push({
      source: 'nayan',
      target: 'all',
      priority: 'normal',
      content: `Remember when you talked about "${topReminder.dreamTitle}"? That dream hasn't gone away. When you're ready...`,
      category: 'dormant-dream',
      proactive: false,
      oneTime: true,
    });
  }

  const highPriorityDates = (inputs.upcomingDates ?? []).filter(
    (entry) => entry.date.importance > 0.8
  );
  const nextEntry = highPriorityDates[0];
  if (nextEntry !== undefined) {
    const dateStr = `${nextEntry.date.month}/${nextEntry.date.day}`;
    out.push({
      source: 'jordan',
      target: 'all',
      priority: 'high',
      content: `${nextEntry.date.name} is coming up on ${dateStr} (in ${nextEntry.daysUntil} days). Want help preparing?`,
      category: 'upcoming-date',
      proactive: true,
      oneTime: true,
    });
  }

  return out;
}

async function safeCall<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch {
    return null;
  }
}

/** Fetch superhuman signals in parallel with per-call fault isolation. */
export async function fetchSuperhumanInsightInputs(
  userId: string
): Promise<SuperhumanInsightInputs> {
  const [commitments, burnout, dormantDreams, upcomingDates] = await Promise.all([
    safeCall(async () => loadUserCommitments(userId)),
    safeCall(async () => assessBurnoutRisk(userId)),
    safeCall(async () => findDormantDreams(userId)),
    safeCall(async () => findUpcomingDates(userId, 14)),
  ]);
  return { commitments, burnout, dormantDreams, upcomingDates };
}
