/**
 * Validation and merge helpers for /api/milestones.
 *
 * @module api/routes/milestone-validation
 */

import { isValidFirestoreDocId } from '../../services/stores/durable-firestore.js';

const MILESTONE_ID_PATTERN = /^[a-z0-9_-]{1,80}$/i;
const METADATA_KEY_PATTERN = /^[a-z0-9_.-]{1,40}$/i;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_METADATA_KEYS = 10;
const MAX_METADATA_VALUE_CHARS = 200;
const MAX_PROGRESS_VALUE = 1_000_000;
const MAX_SYNC_BATCH = 50;

type MilestoneMetadata = Record<string, string | number | boolean>;

export interface MilestoneRecord {
  id: string;
  unlockedAt: string;
  celebrated: boolean;
  celebratedAt?: number;
  outreachDone?: boolean;
  progress?: number;
  metadata?: MilestoneMetadata;
  updatedAt: string;
}

interface ParsedMilestoneInput {
  id: string;
  unlockedAt?: string;
  celebrated?: boolean;
  celebratedAt?: number;
  outreachDone?: boolean;
  progress?: number;
  metadata?: MilestoneMetadata;
}

export function isValidMilestoneId(id: unknown): id is string {
  return isValidFirestoreDocId(id) && MILESTONE_ID_PATTERN.test(id) && !FORBIDDEN_KEYS.has(id);
}

function parseIsoTimestamp(value: unknown): string | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value.trim());
    return Number.isNaN(ms) ? null : new Date(ms).toISOString();
  }
  const ts = value as { toDate?: () => Date } | null | undefined;
  if (typeof ts?.toDate === 'function') {
    const d = ts.toDate();
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
  }
  return null;
}

function parseEpochMs(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? Math.trunc(value) : null;
  }
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value.trim());
    return Number.isNaN(ms) || ms <= 0 ? null : Math.trunc(ms);
  }
  return null;
}

function parseSafeMetadata(
  raw: unknown
): { ok: true; metadata: MilestoneMetadata } | { ok: false; error: string } {
  if (raw === null || raw === undefined || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'metadata must be a plain object' };
  }
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > MAX_METADATA_KEYS) {
    return { ok: false, error: `metadata cannot exceed ${MAX_METADATA_KEYS} keys` };
  }
  const out: MilestoneMetadata = {};
  for (const [k, v] of entries) {
    if (FORBIDDEN_KEYS.has(k) || !METADATA_KEY_PATTERN.test(k)) {
      return { ok: false, error: 'Invalid metadata key' };
    }
    if (typeof v === 'string') {
      if (v.length > MAX_METADATA_VALUE_CHARS) {
        return {
          ok: false,
          error: `metadata string values cannot exceed ${MAX_METADATA_VALUE_CHARS} chars`,
        };
      }
      out[k] = v;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[k] = v;
    } else if (typeof v === 'boolean') {
      out[k] = v;
    } else {
      return { ok: false, error: 'metadata values must be string, finite number, or boolean' };
    }
  }
  return { ok: true, metadata: out };
}

function parseTimestampsAndFlags(
  raw: Record<string, unknown>,
  input: ParsedMilestoneInput
): string | null {
  if (raw.unlockedAt !== undefined) {
    const iso = parseIsoTimestamp(raw.unlockedAt);
    if (!iso) return 'unlockedAt must be a valid ISO timestamp or epoch ms';
    input.unlockedAt = iso;
  }
  if (raw.celebratedAt !== undefined) {
    const ms = parseEpochMs(raw.celebratedAt);
    if (ms === null) return 'celebratedAt must be a valid positive timestamp';
    input.celebratedAt = ms;
    if (!input.unlockedAt) input.unlockedAt = new Date(ms).toISOString();
  }
  if (raw.celebrated !== undefined) {
    if (typeof raw.celebrated !== 'boolean') return 'celebrated must be a boolean';
    input.celebrated = raw.celebrated;
  }
  if (raw.outreachDone !== undefined) {
    if (typeof raw.outreachDone !== 'boolean') return 'outreachDone must be a boolean';
    input.outreachDone = raw.outreachDone;
  }
  if (raw.progress !== undefined) {
    if (
      typeof raw.progress !== 'number' ||
      !Number.isFinite(raw.progress) ||
      raw.progress < 0 ||
      raw.progress > MAX_PROGRESS_VALUE
    ) {
      return 'progress must be a finite non-negative number';
    }
    input.progress = raw.progress;
  }
  return null;
}

export function parseMilestoneInput(
  raw: Record<string, unknown>,
  pathId?: string
): { ok: true; input: ParsedMilestoneInput } | { ok: false; error: string } {
  const bodyId = raw.id ?? raw.milestoneId;
  if (pathId !== undefined && bodyId !== undefined && bodyId !== pathId) {
    return { ok: false, error: 'Milestone id in body must match URL path' };
  }
  const id = pathId ?? bodyId;
  if (!isValidMilestoneId(id)) return { ok: false, error: 'Invalid milestone id' };

  const input: ParsedMilestoneInput = { id };
  const err = parseTimestampsAndFlags(raw, input);
  if (err) return { ok: false, error: err };

  if (raw.metadata !== undefined) {
    const meta = parseSafeMetadata(raw.metadata);
    if (!meta.ok) return meta;
    input.metadata = meta.metadata;
  }
  return { ok: true, input };
}

export function parseSyncBatch(
  rawList: unknown
): { ok: true; items: ParsedMilestoneInput[] } | { ok: false; error: string } {
  if (!Array.isArray(rawList)) return { ok: false, error: 'milestones must be an array' };
  if (rawList.length > MAX_SYNC_BATCH) {
    return { ok: false, error: `milestones batch cannot exceed ${MAX_SYNC_BATCH} items` };
  }
  const items: ParsedMilestoneInput[] = [];
  for (const item of rawList) {
    if (item === null || item === undefined || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, error: 'Each milestone must be an object' };
    }
    const parsed = parseMilestoneInput(item as Record<string, unknown>);
    if (!parsed.ok) return parsed;
    items.push(parsed.input);
  }
  return { ok: true, items };
}

export function toMilestoneRecord(id: string, data: Record<string, unknown>): MilestoneRecord {
  const unlockedAt =
    parseIsoTimestamp(data.unlockedAt) ??
    parseIsoTimestamp(data.celebratedAt) ??
    parseIsoTimestamp(data.updatedAt) ??
    new Date(0).toISOString();
  const updatedAt = parseIsoTimestamp(data.updatedAt) ?? unlockedAt;
  const metaCheck = data.metadata !== undefined ? parseSafeMetadata(data.metadata) : null;
  const celebratedAt = parseEpochMs(data.celebratedAt);
  return {
    id,
    unlockedAt,
    celebrated: typeof data.celebrated === 'boolean' ? data.celebrated : false,
    ...(celebratedAt !== null && { celebratedAt }),
    ...(typeof data.outreachDone === 'boolean' && { outreachDone: data.outreachDone }),
    ...(typeof data.progress === 'number' &&
      Number.isFinite(data.progress) && { progress: data.progress }),
    ...(metaCheck?.ok &&
      Object.keys(metaCheck.metadata).length > 0 && { metadata: metaCheck.metadata }),
    updatedAt,
  };
}

function mergeMetadata(
  existing: MilestoneMetadata | undefined,
  incoming: MilestoneMetadata | undefined
): MilestoneMetadata | undefined {
  if (!existing && !incoming) return undefined;
  const combined = { ...(existing ?? {}), ...(incoming ?? {}) };
  const keys = Object.keys(combined).slice(0, MAX_METADATA_KEYS);
  if (keys.length === 0) return undefined;
  const out: MilestoneMetadata = {};
  for (const k of keys) {
    const val = combined[k];
    if (val !== undefined) out[k] = val;
  }
  return out;
}

export function mergeMilestoneRecord(
  existing: MilestoneRecord | undefined,
  incoming: ParsedMilestoneInput,
  nowIso: string
): MilestoneRecord {
  const a = existing?.unlockedAt;
  const b = incoming.unlockedAt;
  const unlockedAt = a && b ? (Date.parse(a) <= Date.parse(b) ? a : b) : (a ?? b ?? nowIso);
  const celebrated =
    incoming.celebrated !== undefined
      ? Boolean(existing?.celebrated === true || incoming.celebrated)
      : (existing?.celebrated ?? true);
  const celebratedAt =
    existing?.celebratedAt !== undefined && incoming.celebratedAt !== undefined
      ? Math.min(existing.celebratedAt, incoming.celebratedAt)
      : (existing?.celebratedAt ?? incoming.celebratedAt);
  const outreachDone =
    existing?.outreachDone === true || incoming.outreachDone === true
      ? true
      : (incoming.outreachDone ?? existing?.outreachDone);
  const progress =
    existing?.progress !== undefined && incoming.progress !== undefined
      ? Math.max(existing.progress, incoming.progress)
      : (incoming.progress ?? existing?.progress);
  const metadata = mergeMetadata(existing?.metadata, incoming.metadata);

  return {
    id: incoming.id,
    unlockedAt,
    celebrated,
    ...(celebratedAt !== undefined && { celebratedAt }),
    ...(outreachDone !== undefined && { outreachDone }),
    ...(progress !== undefined && { progress }),
    ...(metadata !== undefined && { metadata }),
    updatedAt: nowIso,
  };
}

export function sortMilestones(records: MilestoneRecord[]): MilestoneRecord[] {
  return records.sort(
    (a, b) => a.unlockedAt.localeCompare(b.unlockedAt) || a.id.localeCompare(b.id)
  );
}
