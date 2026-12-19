/**
 * Blind spot and self-perception gap detection.
 *
 * @module services/superhuman/semantic-intelligence/self-awareness/blind-spots-and-gaps
 */

import { createLogger } from '../../../../utils/safe-logger.js';
import { loadBlindSpots, loadGaps, saveBlindSpot, saveGap } from './persistence.js';
import {
  blindSpotCache,
  gapCache,
  SELF_AWARENESS_CONFIG,
  type BlindSpot,
  type SelfPerceptionGap,
} from './types.js';

const log = createLogger({ module: 'self-awareness' });

const SELF_PERCEPTION_PATTERNS: RegExp[] = [
  /\bI('m| am) (always|never|usually|the type of person who|someone who)\s+(\w+(?:\s+\w+){0,5})/i,
  /\bI (consider myself|see myself as|think of myself as)\s+(\w+(?:\s+\w+){0,5})/i,
  /\bpeople (know me as|say I'm|think I'm)\s+(\w+(?:\s+\w+){0,5})/i,
];

const CONTRADICTION_RULES = [
  { claim: /always|never fail|reliable/i, contradict: /didn't|couldn't|failed|canceled/i },
  { claim: /patient|calm/i, contradict: /snapped|yelled|lost.*temper|frustrated/i },
  { claim: /honest|truthful/i, contradict: /lied|didn't tell|hid|omitted/i },
  { claim: /supportive|there for/i, contradict: /wasn't there|didn't (help|support|show)/i },
] as const;

export async function recordBlindSpotEvidence(
  userId: string,
  evidence: {
    pattern: string;
    context: string;
    category: BlindSpot['category'];
  }
): Promise<BlindSpot> {
  const blindSpots = await loadBlindSpots(userId);
  const now = new Date();

  let blindSpot = blindSpots.find(
    (b) => b.pattern.toLowerCase() === evidence.pattern.toLowerCase()
  );

  if (blindSpot) {
    blindSpot.evidence.push(evidence.context);
    blindSpot.evidence = blindSpot.evidence.slice(-10);
    blindSpot.occurrences++;
    blindSpot.confidence = Math.min(blindSpot.confidence + 0.1, 1);
    blindSpot.lastSeen = now;
  } else {
    blindSpot = {
      id: `blind_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      userId,
      pattern: evidence.pattern,
      evidence: [evidence.context],
      category: evidence.category,
      confidence: 0.3,
      occurrences: 1,
      surfaced: false,
      created: now,
      lastSeen: now,
    };
    blindSpots.push(blindSpot);
  }

  await saveBlindSpot(userId, blindSpot);
  blindSpotCache.set(userId, blindSpots);
  return blindSpot;
}

export async function getBlindSpots(userId: string): Promise<BlindSpot[]> {
  const blindSpots = await loadBlindSpots(userId);
  return blindSpots.filter(
    (b) => b.occurrences >= SELF_AWARENESS_CONFIG.MIN_EVIDENCE_FOR_BLIND_SPOT && b.confidence >= 0.5
  );
}

export async function getUnsurfacedBlindSpots(userId: string): Promise<BlindSpot[]> {
  const blindSpots = await getBlindSpots(userId);
  return blindSpots.filter((b) => !b.surfaced && b.confidence >= 0.7);
}

export async function markBlindSpotSurfaced(
  userId: string,
  blindSpotId: string,
  response?: BlindSpot['userResponse']
): Promise<void> {
  const blindSpots = await loadBlindSpots(userId);
  const blindSpot = blindSpots.find((b) => b.id === blindSpotId);

  if (blindSpot) {
    blindSpot.surfaced = true;
    blindSpot.surfacedAt = new Date();
    if (response) blindSpot.userResponse = response;
    await saveBlindSpot(userId, blindSpot);
  }
}

export async function recordSelfPerception(
  userId: string,
  statement: string,
  context: string
): Promise<void> {
  const isPerception = SELF_PERCEPTION_PATTERNS.some((p) => p.test(statement));
  if (!isPerception) return;

  const gaps = await loadGaps(userId);
  const now = new Date();

  const existing = gaps.find((g) =>
    g.selfStatement.toLowerCase().includes(statement.toLowerCase().slice(0, 50))
  );

  if (existing) {
    existing.evidence.push({ type: 'self_statement', text: context, timestamp: now });
    existing.updated = now;
  } else {
    const gap: SelfPerceptionGap = {
      id: `gap_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      userId,
      selfStatement: statement,
      observedBehavior: '',
      gapDescription: '',
      gapSeverity: 0,
      evidence: [{ type: 'self_statement', text: context, timestamp: now }],
      surfaced: false,
      created: now,
      updated: now,
    };
    gaps.push(gap);
    await saveGap(userId, gap);
  }

  gapCache.set(userId, gaps);
}

function findContradictionDescription(selfClaim: string, behaviorLower: string): string | null {
  for (const { claim, contradict } of CONTRADICTION_RULES) {
    const claimMatch = selfClaim.match(claim);
    const contradictMatch = behaviorLower.match(contradict);
    if (claimMatch && contradictMatch) {
      return `Claims to be ${claimMatch[0]} but ${contradictMatch[0]}`;
    }
  }
  return null;
}

export async function recordBehavior(
  userId: string,
  behavior: string,
  context: string
): Promise<SelfPerceptionGap | null> {
  const gaps = await loadGaps(userId);
  const now = new Date();
  const behaviorLower = behavior.toLowerCase();

  let matchedGap: SelfPerceptionGap | null = null;
  for (const gap of gaps) {
    if (gap.gapSeverity > 0) continue;

    const description = findContradictionDescription(
      gap.selfStatement.toLowerCase(),
      behaviorLower
    );
    if (description) {
      gap.observedBehavior = behavior;
      gap.gapDescription = description;
      gap.gapSeverity = 0.6;
      gap.evidence.push({ type: 'behavior', text: context, timestamp: now });
      gap.updated = now;
      matchedGap = gap;
      break;
    }
  }

  if (!matchedGap) return null;

  await saveGap(userId, matchedGap);
  gapCache.set(userId, gaps);
  log.info({ userId, gap: matchedGap.gapDescription }, '🔍 Self-perception gap detected');
  return matchedGap;
}

export async function getGaps(userId: string): Promise<SelfPerceptionGap[]> {
  const gaps = await loadGaps(userId);
  return gaps.filter((g) => g.gapSeverity >= SELF_AWARENESS_CONFIG.MIN_GAP_SEVERITY);
}
