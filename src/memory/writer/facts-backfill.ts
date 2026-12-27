/**
 * Idempotent, batched backfill from active dynamic_facts and world_facts into canonical
 * bogle_users/{uid}/facts (OntologyClaim / Fact) with sourceRefs tracking.
 *
 * Pure domain/logic module with zero Firestore imports (adapter lives in
 * memory/adapters/firestore/facts-backfill-store.ts). Preserves validAt/invalidAt and
 * quote, skips forgotten / minor-care / crisis records (failing closed on unreadable
 * guards), and uses deterministic sourceKeys so repeated runs produce zero duplicates.
 *
 * @module memory/writer/facts-backfill
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { isMemberIdentity } from '../../services/identity/member-identity.js';
import { createLogger } from '../../utils/safe-logger.js';
import { factText, isForgotten } from '../domain/forgotten.js';
import { namesakeRelations } from '../recall/people.js';
import {
  mapDynamicFact,
  mapWorldFact,
  type MappedFact,
  type WorldFactShape,
} from './facts-dual-write.js';
import type { FactProposal, ProposeResult } from './memory-writer.js';

const log = createLogger({ module: 'facts-backfill' });

interface BackfillDynamicRecord {
  readonly id: string;
  readonly data: Record<string, unknown>;
}

interface BackfillWorldRecord {
  readonly id: string;
  readonly data: Record<string, unknown>;
}

export interface FactsBackfillPort {
  isMinorHeld(userId: string): Promise<boolean>;
  hasSafetyHold(userId: string): Promise<boolean>;
  readForgotten(userId: string): Promise<string[] | null>;
  listDynamicFacts(userId: string): Promise<readonly BackfillDynamicRecord[]>;
  listWorldFacts(userId: string): Promise<readonly BackfillWorldRecord[]>;
  propose(userId: string, proposal: FactProposal, env: Env): Promise<ProposeResult>;
}

export interface BackfillOptions {
  readonly batchSize?: number;
  readonly dryRun?: boolean;
  readonly now?: Date;
  readonly env?: Env;
}

export interface BackfillReport {
  readonly skippedReason?: 'not_member' | 'minor_held' | 'crisis_hold' | 'forgotten_unreadable';
  readonly scanned: number;
  /** Facts sent to the writer, or that a dry run would send (duplicates are found there). */
  readonly proposed: number;
  readonly written: number;
  readonly duplicates: number;
  readonly skippedForgotten: number;
  readonly skippedInactive: number;
  readonly skippedCrisis: number;
  readonly skippedUnmapped: number;
  readonly failed: number;
  readonly batches: number;
  readonly dryRun: boolean;
}

const DEFAULT_BATCH_SIZE = 50;

function isRestrictedDoc(d: Record<string, unknown>): boolean {
  if (d.crisis === true || d.crisisFlag === true || d.minorHeld === true || d.minorCare === true) {
    return true;
  }
  const sens = typeof d.sensitivity === 'string' ? d.sensitivity.toLowerCase() : '';
  return sens === 'crisis_locked' || sens === 'crisis' || sens === 'minor_held';
}

/** Taken back by the caller or found wrong: never copied, not even as history. */
const isWithdrawn = (d: Record<string, unknown>): boolean =>
  typeof d.forgottenAt === 'string' ||
  typeof d.correctedAt === 'string' ||
  typeof d.disputedAt === 'string' ||
  d.wrong === true;

/** ONE_STORE_FIDELITY: a fact a newer one replaced was true until then, so it is kept as history. */
function withItsEnd(d: Record<string, unknown>): Record<string, unknown> {
  return typeof d.supersededAt === 'string' && typeof d.invalidAt !== 'string'
    ? { ...d, invalidAt: d.supersededAt }
    : d;
}

function isDynamicInactive(d: Record<string, unknown>, nowMs: number): boolean {
  if (isWithdrawn(d) || typeof d.supersededAt === 'string') return true;
  if (typeof d.invalidAt === 'string') {
    const endMs = Date.parse(d.invalidAt);
    if (Number.isFinite(endMs) && endMs <= nowMs) return true;
  }
  return false;
}

function asWorldFactShape(id: string, d: Record<string, unknown>): WorldFactShape | null {
  if (
    typeof d.subject !== 'string' ||
    typeof d.subjectKind !== 'string' ||
    typeof d.attribute !== 'string' ||
    typeof d.value !== 'string' ||
    typeof d.observedAt !== 'string' ||
    typeof d.confidence !== 'number'
  ) {
    return null;
  }
  const src = d.source && typeof d.source === 'object' ? (d.source as Record<string, unknown>) : {};
  const sessionId = typeof src.sessionId === 'string' ? src.sessionId : 'backfill';
  const quote =
    typeof src.quote === 'string' ? src.quote : typeof d.quote === 'string' ? d.quote : undefined;
  return {
    id,
    subject: d.subject,
    subjectKind: d.subjectKind,
    ...(typeof d.relation === 'string' ? { relation: d.relation } : {}),
    attribute: d.attribute,
    value: d.value,
    validFrom:
      typeof d.validFrom === 'string'
        ? d.validFrom
        : typeof d.validAt === 'string'
          ? d.validAt
          : d.observedAt,
    validTo: typeof d.validTo === 'string' ? d.validTo : null,
    observedAt: d.observedAt,
    confidence: d.confidence,
    source: { sessionId, ...(quote ? { quote } : {}) },
    ...(d.by === 'caller' || d.by === 'ferni' ? { by: d.by } : {}),
    ...(typeof d.forgottenAt === 'string' ? { forgottenAt: d.forgottenAt } : {}),
    ...(typeof d.wrong === 'boolean' ? { wrong: d.wrong } : {}),
    ...(typeof d.validAt === 'string' ? { validAt: d.validAt } : {}),
    ...(typeof d.invalidAt === 'string' ? { invalidAt: d.invalidAt } : {}),
  };
}

/** ONE_STORE_FIDELITY: what the caller's own people who share a persona's name are to them. */
function namesakesIn(
  docs: readonly BackfillDynamicRecord[],
  nowMs: number,
  env: Env
): ReadonlyMap<string, string> {
  if (!flagOn('ONE_STORE_FIDELITY', env)) return new Map();
  const active = docs.filter((d) => !isRestrictedDoc(d.data) && !isDynamicInactive(d.data, nowMs));
  const facts = active.map(({ data }) => ({
    entity: String(data.entityName ?? ''),
    key: String(data.key ?? ''),
    value: String(data.value ?? ''),
    confidence: 1,
  }));
  return namesakeRelations(facts, env);
}

function withBackfillKey(
  mapped: MappedFact,
  collection: 'dynamic_facts' | 'world_facts',
  id: string
): FactProposal | null {
  if (mapped.op === 'noop') return null;
  const suffix = mapped.proposal.sourceKey.endsWith(':relation') ? ':relation' : '';
  const sourceKey = `backfill:${collection}:${id}${suffix}`
    .replace(/[^\w:.@+-]/g, '_')
    .slice(0, 200);
  return { ...mapped.proposal, sourceKey };
}

function emptyReport(
  dryRun: boolean,
  skippedReason?: BackfillReport['skippedReason']
): BackfillReport {
  return {
    ...(skippedReason ? { skippedReason } : {}),
    scanned: 0,
    proposed: 0,
    written: 0,
    duplicates: 0,
    skippedForgotten: 0,
    skippedInactive: 0,
    skippedCrisis: 0,
    skippedUnmapped: 0,
    failed: 0,
    batches: 0,
    dryRun,
  };
}

/** Backfills active dynamic_facts and world_facts for one member into canonical facts. */
export async function backfillUserFacts(
  userId: string,
  port: FactsBackfillPort,
  options: BackfillOptions = {}
): Promise<BackfillReport> {
  const dryRun = options.dryRun ?? false;
  const batchSize = Math.max(1, Math.min(200, options.batchSize ?? DEFAULT_BATCH_SIZE));
  const nowMs = (options.now ?? new Date()).getTime();
  const writeEnv: Env = {
    ...(options.env ?? process.env),
    MEMORY_FACTS: 'on',
    ONTOLOGY_CLAIM_V2: 'on',
  };

  if (!isMemberIdentity(userId)) return emptyReport(dryRun, 'not_member');

  // Fail closed on minor-care, crisis hold, and forgotten topics.
  const minorHeld = await port.isMinorHeld(userId).catch(() => true);
  if (minorHeld) return emptyReport(dryRun, 'minor_held');
  const crisisHold = await port.hasSafetyHold(userId).catch(() => true);
  if (crisisHold) return emptyReport(dryRun, 'crisis_hold');
  const forgotten = await port.readForgotten(userId).catch((): null => null);
  if (forgotten === null) return emptyReport(dryRun, 'forgotten_unreadable');

  const [dynamicDocs, worldDocs] = await Promise.all([
    port.listDynamicFacts(userId),
    port.listWorldFacts(userId),
  ]);

  let scanned = 0;
  let skippedForgotten = 0;
  let skippedInactive = 0;
  let skippedCrisis = 0;
  let skippedUnmapped = 0;
  const proposals: FactProposal[] = [];

  const keepsHistory = flagOn('ONE_STORE_FIDELITY', writeEnv);
  const namesakes = namesakesIn(dynamicDocs, nowMs, writeEnv);
  for (const rec of dynamicDocs) {
    scanned++;
    if (isRestrictedDoc(rec.data)) {
      skippedCrisis++;
      continue;
    }
    const data = keepsHistory ? withItsEnd(rec.data) : rec.data;
    if (keepsHistory ? isWithdrawn(data) : isDynamicInactive(data, nowMs)) {
      skippedInactive++;
      continue;
    }
    const quote = typeof rec.data.quote === 'string' ? rec.data.quote : '';
    if (isForgotten(`${factText(rec.data)} ${quote}`, forgotten)) {
      skippedForgotten++;
      continue;
    }
    const sessionId = typeof rec.data.sessionId === 'string' ? rec.data.sessionId : 'backfill';
    const relationship = namesakes.get(
      String(rec.data.entityName ?? '')
        .trim()
        .toLowerCase()
    );
    const mapped = mapDynamicFact(data, sessionId, rec.id, relationship, writeEnv);
    const proposal = withBackfillKey(mapped, 'dynamic_facts', rec.id);
    if (!proposal) skippedUnmapped++;
    else proposals.push(proposal);
  }

  for (const rec of worldDocs) {
    scanned++;
    if (isRestrictedDoc(rec.data)) {
      skippedCrisis++;
      continue;
    }
    const shape = asWorldFactShape(rec.id, rec.data);
    if (!shape) {
      skippedUnmapped++;
      continue;
    }
    if (shape.validTo !== null || shape.forgottenAt || shape.wrong) {
      skippedInactive++;
      continue;
    }
    if (shape.invalidAt) {
      const endMs = Date.parse(shape.invalidAt);
      if (Number.isFinite(endMs) && endMs <= nowMs) {
        skippedInactive++;
        continue;
      }
    }
    const text = [shape.subject, shape.relation, shape.attribute, shape.value, shape.source.quote]
      .filter(Boolean)
      .join(' ');
    if (isForgotten(text, forgotten)) {
      skippedForgotten++;
      continue;
    }
    const mappedList = mapWorldFact(shape);
    let added = 0;
    for (const mapped of mappedList) {
      const proposal = withBackfillKey(mapped, 'world_facts', rec.id);
      if (proposal) {
        proposals.push(proposal);
        added++;
      }
    }
    if (added === 0) skippedUnmapped++;
  }

  let written = 0;
  let duplicates = 0;
  let failed = 0;
  let batches = 0;

  for (let i = 0; i < proposals.length; i += batchSize) {
    batches++;
    const batch = proposals.slice(i, i + batchSize);
    if (dryRun) continue;
    for (const proposal of batch) {
      const res = await port.propose(userId, proposal, writeEnv).catch((): null => null);
      if (!res || !res.ok) failed++;
      else if (res.duplicate) duplicates++;
      else written++;
    }
  }

  const report: BackfillReport = {
    scanned,
    proposed: proposals.length,
    written,
    duplicates,
    skippedForgotten,
    skippedInactive,
    skippedCrisis,
    skippedUnmapped,
    failed,
    batches,
    dryRun,
  };
  log.info({ event: 'FACTS_ONE_STORE_BACKFILL', ...report }, 'Facts backfill completed');
  return report;
}
