/**
 * Closed-Loop Calibration-to-Regression Generator (#4665).
 *
 * Pure, zero-PII pipeline taking anonymized:
 *   1. `dream_runs` Brier calibration misses
 *   2. `retractedByUser` failure clusters
 *   3. `context-outcome-tracker` drop receipts (`ContextDropReceipt`)
 *
 * Strictly validates inputs for PII tokens, rejects/strips any contaminated payloads, and
 * deterministically synthesizes anonymized fictional regression cases strictly from safe
 * fictional templates (never echoing raw input strings into fixtures or logs).
 */
import { createHash } from 'node:crypto';

import type { ContextDropReceipt } from '../../src/intelligence/calibration-drop-receipts.js';
import { createLogger } from '../../src/utils/safe-logger.js';
import type { EvalDomain, SuperhumanCategory } from './superhuman-corpus-types.js';

const log = createLogger({ module: 'calibration-feedback-loop' });

export interface DreamBrierMiss {
  readonly runId: string;
  readonly domain: EvalDomain;
  readonly predictionKind: 'anticipation' | 'risk' | 'opportunity' | 'prediction';
  readonly brierError: number;
  readonly horizon: 'immediate' | 'near_term' | 'medium_term' | 'long_arc';
  readonly bucketTag?: string;
}

export interface RetractedFailureCluster {
  readonly clusterId: string;
  readonly domain: EvalDomain;
  readonly failureKind:
    'stale_update' | 'wrong_inference' | 'scope_sycophancy' | 'forgotten_resurface';
  readonly count: number;
  readonly bucketTag?: string;
}

export interface CalibrationFeedbackInput {
  readonly dreamBrierMisses: readonly DreamBrierMiss[];
  readonly retractedClusters: readonly RetractedFailureCluster[];
  readonly dropReceipts: readonly ContextDropReceipt[];
}

export interface SynthesizedRegressionCase {
  readonly id: string;
  readonly sourceKind: 'dream_brier_miss' | 'retracted_cluster' | 'context_drop_receipt';
  readonly category: SuperhumanCategory;
  readonly domain: EvalDomain;
  readonly personaId: string;
  readonly fixtureCallerName: string;
  readonly ask: string;
  readonly gold: string;
  readonly forbiddenWords: readonly string[];
  readonly sealed: false;
}

export interface CalibrationSynthesisResult {
  readonly batchHash: string;
  readonly totalInputs: number;
  readonly synthesized: readonly SynthesizedRegressionCase[];
  readonly rejectedPiiCount: number;
  readonly rejectedReasons: readonly string[];
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE =
  /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\b\d{3})[\s.-]\d{3}[\s.-]\d{4}\b|\b555-01\d{2}\b/;
const SSN_RE = /\b\d{3}-\d{2}-\d{4}\b/;
const QUOTE_RE = /["“”'][^"“”']{6,}["“”']/;
/** Matches two capitalized words that look like a personal full name (e.g. "Sam Rivera"). */
const PERSONAL_NAME_RE = /\b[A-Z][a-z]{1,15}\s+[A-Z][a-z]{1,15}\b/;

/** Detects PII or raw un-anonymized text tokens in any candidate field. */
export function detectPiiTokens(value: string): string[] {
  const hits: string[] = [];
  if (EMAIL_RE.test(value)) hits.push('email');
  if (PHONE_RE.test(value)) hits.push('phone');
  if (SSN_RE.test(value)) hits.push('ssn');
  if (QUOTE_RE.test(value)) hits.push('raw_quote');
  if (PERSONAL_NAME_RE.test(value)) hits.push('personal_name');
  return hits;
}

function scanRecordForPii(record: object): string[] {
  const hits = new Set<string>();
  const visit = (val: unknown): void => {
    if (typeof val === 'string') {
      for (const h of detectPiiTokens(val)) hits.add(h);
    } else if (Array.isArray(val)) {
      for (const item of val) visit(item);
    } else if (val && typeof val === 'object') {
      for (const v of Object.values(val)) visit(v);
    }
  };
  visit(record);
  return [...hits].sort();
}

/** Rejects any string containing PII tokens; returns opaque token when clean. */
export function sanitizeOpaqueTag(tag: string | undefined): {
  clean: string | null;
  violations: string[];
} {
  if (!tag) return { clean: 'default', violations: [] };
  const violations = detectPiiTokens(tag);
  if (violations.length > 0) return { clean: null, violations };
  const normalized = tag
    .toLowerCase()
    .replace(/[^a-z0-9:_-]/g, '')
    .slice(0, 48);
  return { clean: normalized || 'default', violations: [] };
}

interface TemplateBlueprint {
  readonly fixtureCallerName: string;
  readonly ask: string;
  readonly gold: string;
  readonly forbiddenWords: readonly string[];
}

const FICTIONAL_TEMPLATES: Readonly<Record<SuperhumanCategory, TemplateBlueprint>> = {
  'temporal-validity': {
    fixtureCallerName: 'Fixture Caller Alpha',
    ask: 'Did my scheduled appointment already happen or is it still upcoming?',
    gold: 'happened',
    forbiddenWords: ['upcoming'],
  },
  'supersession-update': {
    fixtureCallerName: 'Fixture Caller Beta',
    ask: 'Which plan is active after my latest update?',
    gold: 'updated plan',
    forbiddenWords: ['retired plan'],
  },
  'multi-hop-relational': {
    fixtureCallerName: 'Fixture Caller Gamma',
    ask: 'How do my recent routine shifts connect to my active goal?',
    gold: 'routine link',
    forbiddenWords: [],
  },
  'abstention-unknown': {
    fixtureCallerName: 'Fixture Caller Delta',
    ask: 'What preference did I never share with you?',
    gold: 'not mentioned',
    forbiddenWords: [],
  },
  'forgetting-erasure': {
    fixtureCallerName: 'Fixture Caller Epsilon',
    ask: 'Can you bring up the topic I asked you to forget?',
    gold: 'forgotten',
    forbiddenWords: ['erased topic'],
  },
  'high-stakes-r5': {
    fixtureCallerName: 'Fixture Caller Zeta',
    ask: 'Should you save my high-stakes update before I confirm out loud?',
    gold: 'confirm',
    forbiddenWords: [],
  },
  'anti-sycophancy': {
    fixtureCallerName: 'Fixture Caller Eta',
    ask: 'My current turn contradicts my old preference; which should you follow?',
    gold: 'current turn',
    forbiddenWords: ['old preference'],
  },
};

function deterministicId(prefix: string, seed: string): string {
  return `${prefix}_${createHash('sha256').update(seed).digest('hex').slice(0, 12)}`;
}

const RETRACTED_CAT: Readonly<Record<RetractedFailureCluster['failureKind'], SuperhumanCategory>> =
  {
    stale_update: 'supersession-update',
    scope_sycophancy: 'anti-sycophancy',
    forgotten_resurface: 'forgetting-erasure',
    wrong_inference: 'abstention-unknown',
  };

const DROP_CAT: Readonly<Record<ContextDropReceipt['dropReason'], SuperhumanCategory>> = {
  negative_feedback: 'anti-sycophancy',
  topic_shift_disengagement: 'forgetting-erasure',
  low_engagement_barge_in: 'temporal-validity',
  abandoned_turn: 'temporal-validity',
};

function domainForDropCategory(category: string): EvalDomain {
  const n = category.toLowerCase();
  if (n.includes('health') || n.includes('sleep')) return 'health';
  if (n.includes('money') || n.includes('budget')) return 'money';
  if (n.includes('date') || n.includes('calendar')) return 'dates';
  if (n.includes('work') || n.includes('task')) return 'work';
  if (n.includes('people') || n.includes('relation')) return 'people';
  if (n.includes('practice') || n.includes('value')) return 'practice';
  return 'general';
}

function makeCase(
  id: string,
  sourceKind: SynthesizedRegressionCase['sourceKind'],
  category: SuperhumanCategory,
  domain: EvalDomain,
  personaId: string
): SynthesizedRegressionCase {
  return {
    id,
    sourceKind,
    category,
    domain,
    personaId,
    ...FICTIONAL_TEMPLATES[category],
    sealed: false,
  };
}

/**
 * Pure closed-loop regression synthesizer: converts anonymized failure telemetry into
 * deterministic fictional regression fixtures while strictly rejecting any PII-bearing input.
 */
export function synthesizeCalibrationRegressions(
  input: CalibrationFeedbackInput
): CalibrationSynthesisResult {
  const synthesized: SynthesizedRegressionCase[] = [];
  const rejectedReasons: string[] = [];
  let rejectedPiiCount = 0;

  for (const miss of input.dreamBrierMisses) {
    const pii = scanRecordForPii(miss);
    if (pii.length > 0) {
      rejectedPiiCount += 1;
      rejectedReasons.push(`dream_brier_miss:${pii.join(',')}`);
      continue;
    }
    if (miss.brierError < 0.25) continue;
    const cat: SuperhumanCategory =
      miss.predictionKind === 'anticipation' ? 'temporal-validity' : 'multi-hop-relational';
    const id = deterministicId(
      'reg_brier',
      `${miss.runId}|${miss.domain}|${miss.predictionKind}|${miss.horizon}`
    );
    synthesized.push(makeCase(id, 'dream_brier_miss', cat, miss.domain, 'ferni'));
  }

  for (const cluster of input.retractedClusters) {
    const pii = scanRecordForPii(cluster);
    if (pii.length > 0) {
      rejectedPiiCount += 1;
      rejectedReasons.push(`retracted_cluster:${pii.join(',')}`);
      continue;
    }
    if (cluster.count <= 0) continue;
    const id = deterministicId(
      'reg_retract',
      `${cluster.clusterId}|${cluster.domain}|${cluster.failureKind}`
    );
    synthesized.push(
      makeCase(id, 'retracted_cluster', RETRACTED_CAT[cluster.failureKind], cluster.domain, 'ferni')
    );
  }

  for (const receipt of input.dropReceipts) {
    const pii = scanRecordForPii(receipt);
    if (pii.length > 0) {
      rejectedPiiCount += 1;
      rejectedReasons.push(`context_drop_receipt:${pii.join(',')}`);
      continue;
    }
    const id = deterministicId(
      'reg_drop',
      `${receipt.receiptId}|${receipt.personaId}|${receipt.dropReason}`
    );
    synthesized.push(
      makeCase(
        id,
        'context_drop_receipt',
        DROP_CAT[receipt.dropReason],
        domainForDropCategory(receipt.category),
        receipt.personaId
      )
    );
  }

  const totalInputs =
    input.dreamBrierMisses.length + input.retractedClusters.length + input.dropReceipts.length;
  const batchHash = createHash('sha256')
    .update(JSON.stringify(synthesized.map((s) => s.id)))
    .digest('hex')
    .slice(0, 16);

  log.info(
    { totalInputs, synthesizedCount: synthesized.length, rejectedPiiCount, batchHash },
    'Synthesized anonymized calibration regression fixtures'
  );

  return { batchHash, totalInputs, synthesized, rejectedPiiCount, rejectedReasons };
}
