/**
 * Firestore persistence for Self-Awareness Intelligence.
 *
 * @module services/superhuman/semantic-intelligence/self-awareness/persistence
 */

import { createLogger } from '../../../../utils/safe-logger.js';
import { getFirestoreDb, cleanForFirestore } from '../../firestore-utils.js';
import { onBlindSpotChange } from '../../../data-layer/hooks/coaching-hooks.js';
import {
  blindSpotCache,
  gapCache,
  SELF_AWARENESS_CONFIG,
  type BlindSpot,
  type CognitiveDistortionProfile,
  type SelfPerceptionGap,
  type ValuesBehaviorAlignment,
} from './types.js';

const log = createLogger({ module: 'self-awareness' });

type FirestoreDb = NonNullable<ReturnType<typeof getFirestoreDb>>;

function userCollection(
  db: FirestoreDb,
  userId: string,
  name: string
): ReturnType<FirestoreDb['collection']> {
  return db.collection('bogle_users').doc(userId).collection(name);
}

function toDate(value: unknown): Date {
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    return (value as { toDate: () => Date }).toDate();
  }
  return new Date(value as string | number | Date);
}

type StoredBlindSpot = Omit<BlindSpot, 'created' | 'lastSeen' | 'surfacedAt'> & {
  created: unknown;
  lastSeen: unknown;
  surfacedAt?: unknown;
};

type StoredGap = Omit<SelfPerceptionGap, 'created' | 'updated' | 'evidence'> & {
  created: unknown;
  updated: unknown;
  evidence?: Array<{ type: 'self_statement' | 'behavior'; text: string; timestamp: unknown }>;
};

type StoredValuesAlignment = Omit<
  ValuesBehaviorAlignment,
  'statedValues' | 'alignmentScores' | 'lastUpdated'
> & {
  statedValues?: Array<{ value: string; statedAt: unknown; context: string }>;
  alignmentScores?: Record<
    string,
    {
      value: string;
      alignedBehaviors: number;
      misalignedBehaviors: number;
      score: number;
      examples: string[];
    }
  >;
  lastUpdated: unknown;
};

type StoredDistortionProfile = Omit<CognitiveDistortionProfile, 'distortions' | 'lastUpdated'> & {
  distortions?: Record<string, { count: number; recentExamples: string[]; lastSeen: unknown }>;
  lastUpdated: unknown;
};

export async function loadBlindSpots(userId: string): Promise<BlindSpot[]> {
  const cached = blindSpotCache.get(userId);
  if (cached) return cached;

  const db = getFirestoreDb();
  if (!db) return [];

  try {
    const snapshot = await userCollection(db, userId, 'blind_spots')
      .limit(SELF_AWARENESS_CONFIG.MAX_BLIND_SPOTS)
      .get();

    const blindSpots = snapshot.docs.map((doc): BlindSpot => {
      const data = doc.data() as StoredBlindSpot;
      return {
        ...data,
        created: toDate(data.created),
        lastSeen: toDate(data.lastSeen),
        surfacedAt:
          data.surfacedAt !== undefined && data.surfacedAt !== null
            ? toDate(data.surfacedAt)
            : undefined,
      };
    });

    blindSpotCache.set(userId, blindSpots);
    return blindSpots;
  } catch (error) {
    log.warn({ error: String(error), userId }, 'Failed to load blind spots');
    return [];
  }
}

export async function saveBlindSpot(userId: string, blindSpot: BlindSpot): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;

  try {
    await userCollection(db, userId, 'blind_spots')
      .doc(blindSpot.id)
      .set(cleanForFirestore(blindSpot));

    void onBlindSpotChange(
      userId,
      blindSpot.id,
      {
        blindSpot: blindSpot.pattern,
        observation: `Category: ${blindSpot.category}. Occurrences: ${blindSpot.occurrences}.`,
        impact: blindSpot.evidence.length > 0 ? blindSpot.evidence.join('; ') : 'No evidence yet',
        surfacedGently: blindSpot.surfaced,
      },
      blindSpot.surfaced ? 'update' : 'create'
    );
  } catch (error) {
    log.warn({ error: String(error), userId }, 'Failed to save blind spot');
  }
}

export async function loadGaps(userId: string): Promise<SelfPerceptionGap[]> {
  const cached = gapCache.get(userId);
  if (cached) return cached;

  const db = getFirestoreDb();
  if (!db) return [];

  try {
    const snapshot = await userCollection(db, userId, 'self_perception_gaps').get();

    const gaps = snapshot.docs.map((doc): SelfPerceptionGap => {
      const data = doc.data() as StoredGap;
      return {
        ...data,
        created: toDate(data.created),
        updated: toDate(data.updated),
        evidence: (data.evidence ?? []).map((e) => ({ ...e, timestamp: toDate(e.timestamp) })),
      };
    });

    gapCache.set(userId, gaps);
    return gaps;
  } catch (error) {
    log.warn({ error: String(error), userId }, 'Failed to load gaps');
    return [];
  }
}

export async function saveGap(userId: string, gap: SelfPerceptionGap): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;

  try {
    await userCollection(db, userId, 'self_perception_gaps')
      .doc(gap.id)
      .set(cleanForFirestore(gap));
  } catch (error) {
    log.warn({ error: String(error), userId }, 'Failed to save gap');
  }
}

export async function loadValuesAlignment(userId: string): Promise<ValuesBehaviorAlignment | null> {
  const db = getFirestoreDb();
  if (!db) return null;

  try {
    const doc = await userCollection(db, userId, 'self_awareness').doc('values_alignment').get();
    if (!doc.exists) return null;

    const data = doc.data() as StoredValuesAlignment | undefined;
    if (!data) return null;

    return {
      ...data,
      statedValues: (data.statedValues ?? []).map((v) => ({
        ...v,
        statedAt: toDate(v.statedAt),
      })),
      alignmentScores: new Map(Object.entries(data.alignmentScores ?? {})),
      lastUpdated: toDate(data.lastUpdated),
    };
  } catch (error) {
    log.warn({ error: String(error), userId }, 'Failed to load values alignment');
    return null;
  }
}

export async function saveValuesAlignment(
  userId: string,
  alignment: ValuesBehaviorAlignment
): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;

  try {
    const data = {
      ...alignment,
      alignmentScores: Object.fromEntries(alignment.alignmentScores),
    };
    await userCollection(db, userId, 'self_awareness')
      .doc('values_alignment')
      .set(cleanForFirestore(data));
  } catch (error) {
    log.warn({ error: String(error), userId }, 'Failed to save values alignment');
  }
}

export async function loadDistortionProfile(
  userId: string
): Promise<CognitiveDistortionProfile | null> {
  const db = getFirestoreDb();
  if (!db) return null;

  try {
    const doc = await userCollection(db, userId, 'self_awareness').doc('distortions').get();
    if (!doc.exists) return null;

    const data = doc.data() as StoredDistortionProfile | undefined;
    if (!data) return null;

    const distortionsMap = new Map<
      string,
      { count: number; recentExamples: string[]; lastSeen: Date }
    >();
    for (const [key, value] of Object.entries(data.distortions ?? {})) {
      distortionsMap.set(cleanForFirestore(key), {
        count: value.count,
        recentExamples: value.recentExamples,
        lastSeen: toDate(value.lastSeen),
      });
    }

    return {
      ...data,
      distortions: distortionsMap,
      lastUpdated: toDate(data.lastUpdated),
    };
  } catch (error) {
    log.warn({ error: String(error), userId }, 'Failed to load distortion profile');
    return null;
  }
}

export async function saveDistortionProfile(
  userId: string,
  profile: CognitiveDistortionProfile
): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;

  try {
    const distortionsObj: Record<
      string,
      { count: number; recentExamples: string[]; lastSeen: Date }
    > = {};
    for (const [key, value] of profile.distortions) {
      distortionsObj[key] = value;
    }

    const data = { ...profile, distortions: distortionsObj };
    await userCollection(db, userId, 'self_awareness')
      .doc('distortions')
      .set(cleanForFirestore(data));
  } catch (error) {
    log.warn({ error: String(error), userId }, 'Failed to save distortion profile');
  }
}
