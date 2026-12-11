/**
 * Contract test for firestore.indexes.json covering:
 * - AD-04: COLLECTION_GROUP ASCENDING fieldOverrides for every bogle_users subcollection
 *   queried by src/services/data-hygiene/ttl-cleanup.ts
 * - AD-07: family_checkin_calls.id COLLECTION_GROUP override + all 18 composite indexes
 * - IM-04 prereq: summaries.timestamp COLLECTION_GROUP override
 * - Structural hygiene: no duplicate fieldOverrides or composite indexes, and all
 *   COLLECTION_GROUP overrides preserve standard per-collection indexes.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface FieldOverrideIndex {
  order?: 'ASCENDING' | 'DESCENDING';
  arrayConfig?: 'CONTAINS';
  queryScope: 'COLLECTION' | 'COLLECTION_GROUP';
}

interface FieldOverride {
  collectionGroup: string;
  fieldPath: string;
  ttl?: boolean;
  indexes: FieldOverrideIndex[];
}

interface CompositeIndexField {
  fieldPath: string;
  order?: 'ASCENDING' | 'DESCENDING';
  arrayConfig?: 'CONTAINS';
  vectorConfig?: { dimension: number; flat?: Record<string, never> };
}

interface CompositeIndex {
  collectionGroup: string;
  queryScope: 'COLLECTION' | 'COLLECTION_GROUP';
  fields: CompositeIndexField[];
}

interface FirestoreIndexesFile {
  indexes: CompositeIndex[];
  fieldOverrides: FieldOverride[];
}

const REPO_ROOT = join(__dirname, '..', '..', '..', '..');
const INDEXES_FILE = JSON.parse(
  readFileSync(join(REPO_ROOT, 'firestore.indexes.json'), 'utf8')
) as FirestoreIndexesFile;

const TTL_CLEANUP_SOURCE = readFileSync(join(__dirname, '..', 'ttl-cleanup.ts'), 'utf8');

/** Extract every { collection, subcollectionOf, ttlField } config from ttl-cleanup.ts. */
function extractTtlSubcollectionTargets(
  source: string
): Array<{ collectionGroup: string; fieldPath: string }> {
  const targets: Array<{ collectionGroup: string; fieldPath: string }> = [];
  const blockRegex =
    /\{\s*collection:\s*'([^']+)',\s*subcollectionOf:\s*'([^']+)',\s*ttlField:\s*'([^']+)'/g;
  for (const match of source.matchAll(blockRegex)) {
    targets.push({ collectionGroup: match[1], fieldPath: match[3] });
  }
  return targets;
}

const REQUIRED_AD07_COMPOSITES: CompositeIndex[] = [
  {
    collectionGroup: 'founder_stories',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'approved', order: 'ASCENDING' },
      { fieldPath: 'createdAt', order: 'DESCENDING' },
    ],
  },
  {
    collectionGroup: 'feature_votes',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'userId', order: 'ASCENDING' },
      { fieldPath: 'createdAt', order: 'DESCENDING' },
    ],
  },
  {
    collectionGroup: 'publisher_usage',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'publisherId', order: 'ASCENDING' },
      { fieldPath: 'date', order: 'ASCENDING' },
    ],
  },
  {
    collectionGroup: 'publisher_errors',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'publisherId', order: 'ASCENDING' },
      { fieldPath: 'timestamp', order: 'DESCENDING' },
    ],
  },
  {
    collectionGroup: 'sessions',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'userId', order: 'ASCENDING' },
      { fieldPath: 'startTime', order: 'DESCENDING' },
    ],
  },
  {
    collectionGroup: 'audit_log',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'status', order: 'ASCENDING' },
      { fieldPath: 'canUndo', order: 'ASCENDING' },
      { fieldPath: 'executedAt', order: 'DESCENDING' },
    ],
  },
  {
    collectionGroup: 'action_executions',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'ruleId', order: 'ASCENDING' },
      { fieldPath: 'status', order: 'ASCENDING' },
      { fieldPath: 'createdAt', order: 'ASCENDING' },
    ],
  },
  {
    collectionGroup: 'meeting_outcomes',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'processedAt', order: 'ASCENDING' },
      { fieldPath: 'endTime', order: 'ASCENDING' },
    ],
  },
  {
    collectionGroup: 'meeting_interactions',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'personEmail', order: 'ASCENDING' },
      { fieldPath: 'date', order: 'DESCENDING' },
    ],
  },
  {
    collectionGroup: 'concierge_requests',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'userId', order: 'ASCENDING' },
      { fieldPath: 'status', order: 'ASCENDING' },
      { fieldPath: 'createdAt', order: 'DESCENDING' },
    ],
  },
  {
    collectionGroup: 'gift_history',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'contactId', order: 'ASCENDING' },
      { fieldPath: 'date', order: 'DESCENDING' },
    ],
  },
  {
    collectionGroup: 'items',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'status', order: 'ASCENDING' },
      { fieldPath: 'endDate', order: 'DESCENDING' },
    ],
  },
  {
    collectionGroup: 'items',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'toolType', order: 'ASCENDING' },
      { fieldPath: 'createdAt', order: 'DESCENDING' },
    ],
  },
  {
    collectionGroup: 'life_theses',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'domain', order: 'ASCENDING' },
      { fieldPath: 'createdAt', order: 'DESCENDING' },
    ],
  },
  {
    collectionGroup: 'scheduled_outreach',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'status', order: 'ASCENDING' },
      { fieldPath: 'updatedAt', order: 'ASCENDING' },
    ],
  },
  {
    collectionGroup: 'causal_timeseries',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'variable', order: 'ASCENDING' },
      { fieldPath: 'timestamp', order: 'ASCENDING' },
    ],
  },
  {
    collectionGroup: 'future_self_letters',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'timeframe', order: 'ASCENDING' },
      { fieldPath: 'generatedAt', order: 'DESCENDING' },
    ],
  },
  {
    collectionGroup: 'visual_memories',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'deletedAt', order: 'ASCENDING' },
      { fieldPath: 'createdAt', order: 'DESCENDING' },
    ],
  },
];

function hasPreservedCollectionAndGroupAsc(override: FieldOverride | undefined): boolean {
  if (!override) return false;
  const hasColAsc = override.indexes.some(
    (i) => i.queryScope === 'COLLECTION' && i.order === 'ASCENDING'
  );
  const hasColDesc = override.indexes.some(
    (i) => i.queryScope === 'COLLECTION' && i.order === 'DESCENDING'
  );
  const hasColArray = override.indexes.some(
    (i) => i.queryScope === 'COLLECTION' && i.arrayConfig === 'CONTAINS'
  );
  const hasGroupAsc = override.indexes.some(
    (i) => i.queryScope === 'COLLECTION_GROUP' && i.order === 'ASCENDING'
  );
  return hasColAsc && hasColDesc && hasColArray && hasGroupAsc;
}

describe('firestore.indexes.json TTL & AD-07/IM-04 contract', () => {
  it('has COLLECTION_GROUP ASCENDING fieldOverrides for all 17 ttl-cleanup.ts subcollections', () => {
    const ttlTargets = extractTtlSubcollectionTargets(TTL_CLEANUP_SOURCE);
    expect(ttlTargets).toHaveLength(17);

    const missing = ttlTargets.filter(({ collectionGroup, fieldPath }) => {
      const override = INDEXES_FILE.fieldOverrides.find(
        (o) => o.collectionGroup === collectionGroup && o.fieldPath === fieldPath
      );
      return !hasPreservedCollectionAndGroupAsc(override);
    });

    expect(missing).toEqual([]);
  });

  it('has COLLECTION_GROUP ASCENDING fieldOverrides for family_checkin_calls.id and summaries.timestamp', () => {
    for (const target of [
      { collectionGroup: 'family_checkin_calls', fieldPath: 'id' },
      { collectionGroup: 'summaries', fieldPath: 'timestamp' },
    ]) {
      const override = INDEXES_FILE.fieldOverrides.find(
        (o) => o.collectionGroup === target.collectionGroup && o.fieldPath === target.fieldPath
      );
      expect(
        hasPreservedCollectionAndGroupAsc(override),
        `missing or incomplete override for ${target.collectionGroup}.${target.fieldPath}`
      ).toBe(true);
    }
  });

  it('contains no duplicate fieldOverrides or composite indexes', () => {
    const overrideKeys = INDEXES_FILE.fieldOverrides.map(
      (o) => `${o.collectionGroup}.${o.fieldPath}`
    );
    const duplicateOverrides = overrideKeys.filter((k, i) => overrideKeys.indexOf(k) !== i);
    expect(duplicateOverrides).toEqual([]);

    const compositeKeys = INDEXES_FILE.indexes.map((i) =>
      JSON.stringify([i.collectionGroup, i.queryScope, i.fields])
    );
    const duplicateComposites = compositeKeys.filter((k, i) => compositeKeys.indexOf(k) !== i);
    expect(duplicateComposites).toEqual([]);
  });

  it('declares all 18 AD-07 composite indexes with exact collection, scope, field order, and direction', () => {
    const declaredKeys = new Set(
      INDEXES_FILE.indexes.map((i) => JSON.stringify([i.collectionGroup, i.queryScope, i.fields]))
    );
    const missing = REQUIRED_AD07_COMPOSITES.filter(
      (req) => !declaredKeys.has(JSON.stringify([req.collectionGroup, req.queryScope, req.fields]))
    );
    expect(missing).toEqual([]);
  });
});
