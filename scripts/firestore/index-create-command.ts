/**
 * The gcloud command that creates one declared composite index, for the indexes that
 * check-indexes.ts reports MISSING.
 *
 * `firebase deploy --only firestore:<db>` also deploys that database's rules, and a deploy
 * with `--force` deletes undeclared indexes, so the runbook (docs/runbooks/firestore-indexes.md)
 * creates missing indexes one at a time with gcloud. This prints those commands; it runs nothing.
 *
 * @module firestore/index-create-command
 */
import { indexKey, type ListedIndex } from './index-needs.js';

/** Declared indexes with no live index of the same shape. */
export function missingIndexes(declared: ListedIndex[], live: ListedIndex[]): ListedIndex[] {
  const liveKeys = new Set(live.map(indexKey));
  const seen = new Set<string>();
  return declared.filter((i) => {
    const key = indexKey(i);
    if (liveKeys.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function fieldConfig(f: ListedIndex['fields'][number]): string {
  const path = `field-path=${f.fieldPath}`;
  if (f.order) return `${path},order=${f.order.toLowerCase()}`;
  if (f.arrayConfig) return `${path},array-config=${f.arrayConfig.toLowerCase()}`;
  if (f.vectorConfig) {
    const { dimension } = f.vectorConfig as { dimension: number };
    return `${path},vector-config='{"dimension":"${dimension}","flat":"{}"}'`;
  }
  throw new Error(`index field ${f.fieldPath} has no order, arrayConfig or vectorConfig`);
}

/** One `gcloud firestore indexes composite create` line for a declared index. */
export function createCommand(index: ListedIndex, project: string, database: string): string {
  if (!index.collectionGroup) throw new Error('a declared index needs its collectionGroup');
  const fields = index.fields.map((f) => `--field-config=${fieldConfig(f)}`);
  return [
    'gcloud firestore indexes composite create',
    `--project=${project}`,
    `--database='${database}'`,
    `--collection-group=${index.collectionGroup}`,
    `--query-scope=${index.queryScope}`,
    ...fields,
    '--async',
  ].join(' ');
}
