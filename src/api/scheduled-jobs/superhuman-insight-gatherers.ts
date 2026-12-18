/**
 * Additional L5 superhuman insight gatherers extracted from `superhuman-jobs.ts`:
 * - `habit_streak_risk` producer (active streaks >= 3 not completed today)
 * - Expiring documents monitor (`getExpiringDocuments`, fulfilling `saveDocument` promise)
 * - CEO coaching proactive triggers (`analyzeUserForTriggers`)
 * - Cross-Domain Overload & Recovery Arbiter (`evaluateCrossDomainOverload`)
 *
 * @module api/scheduled-jobs/superhuman-insight-gatherers
 */

import type { Firestore } from '@google-cloud/firestore';
import type { SuperhumanInsight } from '../../services/automation/index.js';
import { evaluateCrossDomainOverload } from '../../intelligence/patterns/index.js';
import { analyzeUserForTriggers } from '../../services/ceo-coaching/index.js';
import { getExpiringDocuments } from '../../services/stores/document-store.js';

export async function gatherExtendedUserInsights(
  db: Firestore,
  userId: string,
  capacityLevelRaw: unknown,
  overdueCommitmentCount: number
): Promise<SuperhumanInsight[]> {
  const capNum = Number(capacityLevelRaw ?? NaN);
  const capacityScore = Number.isFinite(capNum) ? capNum : null;
  const out: SuperhumanInsight[] = [];
  const nowIso = new Date().toISOString();
  const todayKey = nowIso.slice(0, 10);

  const habitsSnap = await db
    .collection('bogle_users')
    .doc(userId)
    .collection('habits')
    .where('status', '==', 'active')
    .limit(10)
    .get()
    .catch(() => null);
  if (habitsSnap) {
    for (const hDoc of habitsSnap.docs) {
      const h = hDoc.data();
      const streak = Number(h.currentStreak ?? h.streak ?? 0);
      const lastCompleted = String(h.lastCompletedDate ?? h.lastCompletedAt ?? '');
      if (streak >= 3 && !lastCompleted.startsWith(todayKey)) {
        out.push({
          id: `habit_${userId}_${hDoc.id}_${Date.now()}`,
          userId,
          capability: 'habit_tracker',
          timestamp: nowIso,
          data: {
            habitStreakAtRisk: true,
            habitName: String(h.name ?? h.title ?? 'habit'),
            streakDays: streak,
          },
        });
      }
    }
  }

  const expiringDocs = await getExpiringDocuments(userId, 30).catch(() => []);
  if (expiringDocs.length > 0) {
    out.push({
      id: `expiring_doc_${userId}_${Date.now()}`,
      userId,
      capability: 'commitment_keeper',
      timestamp: nowIso,
      data: {
        expiringDocuments: expiringDocs.slice(0, 3).map((d) => ({
          title: d.name,
          expirationDate: d.expirationDate,
        })),
      },
    });
  }

  const ceoAnalysis = await analyzeUserForTriggers(userId).catch(() => null);
  if (ceoAnalysis && ceoAnalysis.triggers.length > 0) {
    const top = ceoAnalysis.triggers[0];
    out.push({
      id: `ceo_trigger_${userId}_${top.type}_${Date.now()}`,
      userId,
      capability: 'capacity_guardian',
      timestamp: nowIso,
      data: {
        ceoTriggerType: top.type,
        ceoTriggerPriority: top.priority,
        ceoTriggerReason: top.message,
      },
    });
  }

  const overload = evaluateCrossDomainOverload({
    userId,
    capacityScore,
    overdueCommitments: overdueCommitmentCount,
  });
  if (overload.severity !== 'low') {
    out.push({
      id: `overload_${userId}_${Date.now()}`,
      userId,
      capability: 'capacity_guardian',
      timestamp: nowIso,
      data: {
        burnoutRisk: overload.score,
        overloadSeverity: overload.severity,
        overloadDrivers: overload.drivers,
        recommendedAction: overload.recommendedAction,
      },
    });
  }

  return out;
}
