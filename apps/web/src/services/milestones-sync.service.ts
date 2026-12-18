/**
 * Milestones Firestore Sync Service
 *
 * Strictly gated behind `GET /api/capabilities` returning `milestones === true`
 * and an authenticated user. Merges local and remote milestones by earliest
 * `unlockedAt` and performs best-effort, offline-tolerant write-through on unlock.
 *
 * @module services/milestones-sync
 */

import { apiGet, apiPost, apiPut } from '../utils/api.js';
import { createLogger } from '../utils/logger.js';
import { getAuthState } from './firebase-auth.service.js';

const log = createLogger('MilestonesSync');
const CAPABILITY_OPTIONS = { maxRetries: 0, timeout: 4000 } as const;
const SYNC_OPTIONS = { maxRetries: 0, timeout: 6000 } as const;

export interface SyncedMilestoneRecord {
  id: string;
  unlockedAt: number;
  celebrated?: boolean;
  celebratedAt?: number;
  progress?: number;
}

export interface LocalMilestoneLike {
  id: string;
  celebrated: boolean;
  celebratedAt?: number;
  outreachDone?: boolean;
  progress?: number;
}

let cachedMilestonesSupport: boolean | null = null;
let inflightMilestonesSupport: Promise<boolean> | null = null;

/** Reset cached milestones capability (used by tests). */
export function resetMilestonesCapabilityCache(): void {
  cachedMilestonesSupport = null;
  inflightMilestonesSupport = null;
}

/** True only when GET /api/capabilities explicitly reports `milestones === true`. */
export async function serverSupportsMilestones(): Promise<boolean> {
  if (cachedMilestonesSupport !== null) return cachedMilestonesSupport;
  inflightMilestonesSupport ??= apiGet<{ milestones?: unknown }>('/api/capabilities', undefined, CAPABILITY_OPTIONS)
    .then((res) => {
      if (res.ok && res.data && typeof res.data === 'object') {
        cachedMilestonesSupport = res.data.milestones === true;
        return cachedMilestonesSupport;
      }
      return false;
    })
    .catch(() => false)
    .finally(() => {
      inflightMilestonesSupport = null;
    });
  return inflightMilestonesSupport;
}

function toEpochMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

function normalizeRecord(raw: unknown, fallbackId?: string): SyncedMilestoneRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : fallbackId ?? '';
  const unlockedAt = toEpochMs(obj.unlockedAt) ?? toEpochMs(obj.celebratedAt);
  if (!id || unlockedAt === undefined) return null;
  const celebratedAt = toEpochMs(obj.celebratedAt) ?? unlockedAt;
  const celebrated = typeof obj.celebrated === 'boolean' ? obj.celebrated : true;
  const progress = typeof obj.progress === 'number' && Number.isFinite(obj.progress) ? obj.progress : undefined;
  return { id, unlockedAt, celebrated, celebratedAt, ...(progress !== undefined && { progress }) };
}

function parseServerMilestones(data: unknown): SyncedMilestoneRecord[] {
  if (!data || typeof data !== 'object') return [];
  const obj = data as Record<string, unknown>;
  const source = obj.milestones ?? obj.items;
  if (Array.isArray(source)) {
    return source.map((entry) => normalizeRecord(entry)).filter((e): e is SyncedMilestoneRecord => e !== null);
  }
  if (source && typeof source === 'object') {
    return Object.entries(source as Record<string, unknown>)
      .map(([key, entry]) => normalizeRecord(entry, key))
      .filter((e): e is SyncedMilestoneRecord => e !== null);
  }
  return [];
}

/** Merge local and remote milestones by earliest `unlockedAt` and highest `progress`. */
export function mergeMilestonesByEarliest(
  local: readonly SyncedMilestoneRecord[],
  remote: readonly SyncedMilestoneRecord[]
): SyncedMilestoneRecord[] {
  const merged = new Map<string, SyncedMilestoneRecord>();
  const upsert = (entry: SyncedMilestoneRecord): void => {
    const prev = merged.get(entry.id);
    if (!prev) {
      merged.set(entry.id, { ...entry });
      return;
    }
    const unlockedAt = Math.min(prev.unlockedAt, entry.unlockedAt);
    const celebratedAt =
      prev.celebratedAt !== undefined && entry.celebratedAt !== undefined
        ? Math.min(prev.celebratedAt, entry.celebratedAt)
        : (prev.celebratedAt ?? entry.celebratedAt ?? unlockedAt);
    const progress =
      prev.progress !== undefined || entry.progress !== undefined
        ? Math.max(prev.progress ?? 0, entry.progress ?? 0)
        : undefined;
    merged.set(entry.id, {
      id: entry.id,
      unlockedAt,
      celebrated: Boolean(prev.celebrated || entry.celebrated),
      celebratedAt,
      ...(progress !== undefined && { progress }),
    });
  };
  for (const entry of local) upsert(entry);
  for (const entry of remote) upsert(entry);
  return [...merged.values()];
}

/** Extract unlocked/celebrated local milestone records suitable for server sync. */
export function toSyncedMilestoneRecords(milestones: readonly LocalMilestoneLike[]): SyncedMilestoneRecord[] {
  const out: SyncedMilestoneRecord[] = [];
  for (const m of milestones) {
    if (!m.celebrated) continue;
    const unlockedAt = toEpochMs(m.celebratedAt) ?? Date.now();
    out.push({
      id: m.id,
      unlockedAt,
      celebrated: true,
      celebratedAt: unlockedAt,
      ...(typeof m.progress === 'number' && { progress: m.progress }),
    });
  }
  return out;
}

/** Apply merged server+local milestones onto local milestone entries. Returns true if changed. */
export function applySyncedMilestones(
  milestones: readonly LocalMilestoneLike[],
  synced: readonly SyncedMilestoneRecord[]
): boolean {
  let changed = false;
  for (const record of synced) {
    const target = milestones.find((m) => m.id === record.id);
    if (!target) continue;
    const earliest =
      target.celebratedAt !== undefined ? Math.min(target.celebratedAt, record.unlockedAt) : record.unlockedAt;
    if (!target.celebrated) {
      target.celebrated = true;
      target.celebratedAt = earliest;
      target.outreachDone = true;
      changed = true;
    } else if (target.celebratedAt === undefined || earliest < target.celebratedAt) {
      target.celebratedAt = earliest;
      changed = true;
    }
    if (record.progress !== undefined && (target.progress === undefined || record.progress > target.progress)) {
      target.progress = record.progress;
      changed = true;
    }
  }
  return changed;
}

function currentUid(): string | null {
  try {
    return getAuthState()?.uid ?? null;
  } catch {
    return null;
  }
}

function toPayload(m: SyncedMilestoneRecord): Record<string, unknown> {
  return {
    id: m.id,
    unlockedAt: m.unlockedAt,
    celebrated: m.celebrated ?? true,
    celebratedAt: m.celebratedAt ?? m.unlockedAt,
    ...(m.progress !== undefined && { progress: m.progress }),
  };
}

/** Sync local milestones with POST /api/milestones/sync when signed in and enabled. */
export async function syncMilestones(
  localRecords: readonly SyncedMilestoneRecord[]
): Promise<SyncedMilestoneRecord[] | null> {
  if (!currentUid() || !(await serverSupportsMilestones())) return null;
  try {
    const res = await apiPost<Record<string, unknown>>(
      '/api/milestones/sync',
      { milestones: localRecords.map(toPayload) },
      SYNC_OPTIONS
    );
    if (!res.ok) {
      log.debug('Milestones sync skipped', { status: res.status, error: res.error });
      return null;
    }
    return mergeMilestonesByEarliest(localRecords, parseServerMilestones(res.data));
  } catch (error) {
    log.debug('Milestones sync failed (offline-tolerant)', { error: String(error) });
    return null;
  }
}

/** Best-effort write-through to PUT /api/milestones/:id (non-blocking, offline-tolerant). */
export async function putMilestone(record: SyncedMilestoneRecord): Promise<boolean> {
  if (!currentUid() || !(await serverSupportsMilestones())) return false;
  try {
    const res = await apiPut<Record<string, unknown>>(
      `/api/milestones/${encodeURIComponent(record.id)}`,
      toPayload(record),
      SYNC_OPTIONS
    );
    if (!res.ok) {
      log.debug('Milestone write-through failed', { id: record.id, status: res.status });
      return false;
    }
    return true;
  } catch (error) {
    log.debug('Milestone write-through error (offline-tolerant)', { id: record.id, error: String(error) });
    return false;
  }
}
