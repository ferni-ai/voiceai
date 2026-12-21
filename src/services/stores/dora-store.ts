/**
 * Durable Firestore persistence helpers for DORA deployments and incidents
 * (`dora_deployments`, `dora_incidents`), replacing ephemeral container disk.
 *
 * @module services/stores/dora-store
 */
import { cleanForFirestore } from '../../utils/firestore-utils.js';
import { getDurableFirestore } from './durable-firestore.js';

export const DORA_DEPLOYMENTS_COLLECTION = 'dora_deployments';
export const DORA_INCIDENTS_COLLECTION = 'dora_incidents';
const MAX_HYDRATED_DOCS = 500;

export async function fetchDoraCollectionDocs<T>(
  collectionName: string,
  orderField?: string
): Promise<T[]> {
  const db = getDurableFirestore();
  if (!db) return [];
  const col = db.collection(collectionName);
  if (orderField && typeof col.orderBy === 'function') {
    try {
      const snap = await col.orderBy(orderField, 'desc').limit(MAX_HYDRATED_DOCS).get();
      return snap.docs.map((d) => d.data() as T);
    } catch {
      // Fall back to unordered bounded fetch if mock/index doesn't support orderBy
    }
  }
  const snap = await col.limit(MAX_HYDRATED_DOCS).get();
  return snap.docs.map((d) => d.data() as T);
}

export async function persistDoraDoc<T extends { id: string }>(
  collectionName: string,
  doc: T
): Promise<void> {
  const db = getDurableFirestore();
  if (!db) return;
  await db.collection(collectionName).doc(doc.id).set(cleanForFirestore(doc), { merge: true });
}

export async function clearDoraCollectionDocs(collectionName: string): Promise<void> {
  const db = getDurableFirestore();
  if (!db) return;
  const snap = await db.collection(collectionName).limit(MAX_HYDRATED_DOCS).get();
  await Promise.all(snap.docs.map((d) => d.ref.delete()));
}

export function buildSampleDoraRecords<TDep, TInc>(
  now: number
): {
  deployments: TDep[];
  incidents: TInc[];
} {
  const day = 24 * 60 * 60 * 1000;
  const deployments: unknown[] = [];
  for (let i = 0; i < 45; i++) {
    const daysAgo = Math.floor(Math.random() * 30);
    const timestamp = new Date(now - daysAgo * day - Math.random() * day);
    const success = Math.random() > 0.1;
    deployments.push({
      id: `deploy_seed_${i}`,
      timestamp: timestamp.toISOString(),
      commitSha: Math.random().toString(36).slice(2, 10),
      commitMessage: `feat: improvement ${i}`,
      branch: 'main',
      environment: 'production',
      duration: Math.floor(Math.random() * 4 * 3600) + 1800,
      success,
      triggeredBy: 'ci',
      rollback: !success && Math.random() > 0.5,
    });
  }
  const titles = [
    'API latency spike',
    'Database connection timeout',
    'Voice agent disconnections',
    'Memory leak detected',
    'Rate limit exceeded',
  ];
  const incidents: unknown[] = [];
  for (let i = 0; i < 5; i++) {
    const daysAgo = Math.floor(Math.random() * 30);
    const startedAt = new Date(now - daysAgo * day - Math.random() * day);
    const duration = Math.floor(Math.random() * 120) + 5;
    incidents.push({
      id: `incident_seed_${i}`,
      title: titles[i % titles.length] ?? 'Unknown incident',
      severity: ['critical', 'major', 'minor'][Math.floor(Math.random() * 3)],
      startedAt: startedAt.toISOString(),
      resolvedAt: new Date(startedAt.getTime() + duration * 60000).toISOString(),
      duration,
      affectedServices: ['voice-agent', 'ui-server'].slice(0, Math.floor(Math.random() * 2) + 1),
      rootCause: 'Identified and fixed',
      resolution: 'Deployed hotfix',
    });
  }
  return { deployments: deployments as TDep[], incidents: incidents as TInc[] };
}
