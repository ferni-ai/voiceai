/**
 * Prospective Memory Trigger Engine & 30/90/365-Day Decision-to-Lesson Wisdom Ledger.
 *
 * 1. Evaluates context-conditioned prospective intentions ("ask Maya about her
 *    mom's surgery next time I see her") with one-shot/cooldown hygiene.
 * 2. Synthesizes realized 30/90/365-day decision outcomes into reusable Personal
 *    Lessons and surfaces the person's own past rules at matching future decisions.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/prospective-wisdom/wisdom-ledger
 */

export interface ProspectiveIntention {
  readonly id: string;
  readonly prompt: string;
  readonly personIds?: readonly string[];
  readonly locationTags?: readonly string[];
  readonly topicTags?: readonly string[];
  readonly status: 'armed' | 'fired' | 'completed';
  readonly expiresAtMs?: number;
}

export interface LiveContextCue {
  readonly personIds?: readonly string[];
  readonly locationTags?: readonly string[];
  readonly topicTags?: readonly string[];
  readonly nowMs?: number;
}

interface TriggeredIntention {
  readonly id: string;
  readonly prompt: string;
  readonly matchedOn: readonly string[];
  readonly matchScore: number;
}

export interface DecisionOutcomeRecord {
  readonly decisionId: string;
  readonly domain: string;
  readonly contextTags: readonly string[];
  /** What the person expected in [-1, 1]. */
  readonly predictedOutcome: number;
  /** What actually happened at 30/90/365d review in [-1, 1]. */
  readonly realizedOutcome: number;
  readonly horizonDays: 30 | 90 | 365;
  /** The rule or takeaway in the person's own words. */
  readonly personalRule: string;
  readonly reviewedAtMs: number;
}

interface DistilledWisdomLesson {
  readonly decisionId: string;
  readonly domain: string;
  readonly contextTags: readonly string[];
  readonly calibrationError: number;
  readonly outcomeClass: 'asymmetric_win' | 'expected_win' | 'regret_lesson' | 'neutral';
  readonly personalRule: string;
  readonly horizonDays: 30 | 90 | 365;
}

function normSet(items?: readonly string[]): Set<string> {
  return new Set((items ?? []).map((s) => s.trim().toLowerCase()).filter(Boolean));
}

/**
 * Evaluates armed prospective intentions against a live person/place/topic cue.
 * Completed or already-fired intentions are never re-triggered.
 */
export function evaluateProspectiveTriggers(
  intentions: readonly ProspectiveIntention[],
  cue: LiveContextCue
): readonly TriggeredIntention[] {
  const now = cue.nowMs ?? Date.now();
  const cuePeople = normSet(cue.personIds);
  const cueLocations = normSet(cue.locationTags);
  const cueTopics = normSet(cue.topicTags);

  const triggered: TriggeredIntention[] = [];

  for (const item of intentions) {
    if (item.status !== 'armed') continue;
    if (item.expiresAtMs !== undefined && now > item.expiresAtMs) continue;

    const matchedOn: string[] = [];
    let score = 0;

    for (const p of normSet(item.personIds)) {
      if (cuePeople.has(p)) {
        matchedOn.push(`person:${p}`);
        score += 1.0;
      }
    }
    for (const loc of normSet(item.locationTags)) {
      if (cueLocations.has(loc)) {
        matchedOn.push(`location:${loc}`);
        score += 0.85;
      }
    }
    for (const topic of normSet(item.topicTags)) {
      if (cueTopics.has(topic)) {
        matchedOn.push(`topic:${topic}`);
        score += 0.6;
      }
    }

    if (matchedOn.length > 0) {
      triggered.push({
        id: item.id,
        prompt: item.prompt,
        matchedOn,
        matchScore: Number(score.toFixed(4)),
      });
    }
  }

  return triggered.sort((a, b) => b.matchScore - a.matchScore);
}

/**
 * Synthesizes 30/90/365-day decision outcome reviews into structured wisdom lessons.
 */
export function synthesizeDecisionWisdom(
  records: readonly DecisionOutcomeRecord[]
): readonly DistilledWisdomLesson[] {
  return records
    .filter((r) => r.personalRule.trim().length > 0)
    .map((r) => {
      const calibrationError = Number(Math.abs(r.realizedOutcome - r.predictedOutcome).toFixed(4));
      let outcomeClass: DistilledWisdomLesson['outcomeClass'];
      if (r.realizedOutcome <= -0.3) {
        outcomeClass = 'regret_lesson';
      } else if (r.realizedOutcome >= 0.5 && r.realizedOutcome - r.predictedOutcome >= 0.25) {
        outcomeClass = 'asymmetric_win';
      } else if (r.realizedOutcome >= 0.3) {
        outcomeClass = 'expected_win';
      } else {
        outcomeClass = 'neutral';
      }
      return {
        decisionId: r.decisionId,
        domain: r.domain.trim().toLowerCase(),
        contextTags: Array.from(normSet(r.contextTags)),
        calibrationError,
        outcomeClass,
        personalRule: r.personalRule.trim(),
        horizonDays: r.horizonDays,
      };
    });
}

/**
 * Surfaces the most relevant past Personal Lessons for a new pending decision,
 * prioritizing regret-prevention rules and overlapping context tags.
 */
export function surfaceRelevantLessons(
  lessons: readonly DistilledWisdomLesson[],
  query: {
    readonly domain: string;
    readonly contextTags: readonly string[];
    readonly limit?: number;
  }
): readonly (DistilledWisdomLesson & { readonly relevanceScore: number })[] {
  const targetDomain = query.domain.trim().toLowerCase();
  const queryTags = normSet(query.contextTags);
  const limit = Math.max(1, Math.min(20, query.limit ?? 5));

  return lessons
    .map((lesson) => {
      const overlap = lesson.contextTags.filter((t) => queryTags.has(t)).length;
      const domainMatch = lesson.domain === targetDomain ? 0.5 : 0;
      const regretBoost = lesson.outcomeClass === 'regret_lesson' ? 0.35 : 0.15;
      const horizonBoost = lesson.horizonDays === 365 ? 0.2 : lesson.horizonDays === 90 ? 0.1 : 0;
      const relevanceScore =
        overlap > 0 || domainMatch > 0 ? overlap + domainMatch + regretBoost + horizonBoost : 0;
      return { ...lesson, relevanceScore: Number(relevanceScore.toFixed(4)) };
    })
    .filter((entry) => entry.relevanceScore > 0.5)
    .sort((a, b) => b.relevanceScore - a.relevanceScore)
    .slice(0, limit);
}
