/**
 * Zero-PII context drop receipt collector for the closed-loop calibration feedback pipeline (#4665).
 *
 * Captures strictly anonymized structural telemetry (category, personaId, dropReason, bucketed
 * engagement/sentiment, opaque hash ID) whenever EVAL_CALIBRATION_FEEDBACK is enabled and a
 * turn outcome signals an injection drop or negative reaction. Never stores or logs user text,
 * names, quotes, or raw identifiers.
 *
 * @module intelligence/calibration-drop-receipts
 */
import { createHash } from 'node:crypto';

import { flagOn, type Env } from '../config/env-flag.js';
import { createLogger } from '../utils/safe-logger.js';

const log = createLogger({ module: 'calibration-drop-receipts' });

type DropReason =
  'negative_feedback' | 'topic_shift_disengagement' | 'low_engagement_barge_in' | 'abandoned_turn';

type SentimentBucket = 'negative' | 'neutral' | 'positive';

export interface ContextDropReceipt {
  readonly receiptId: string;
  readonly personaId: string;
  readonly category: string;
  readonly dropReason: DropReason;
  readonly engagementTier: 'high' | 'medium' | 'low' | 'none';
  readonly sentimentBucket: SentimentBucket;
  readonly wasTopicShift: boolean;
  readonly wasInterrupted: boolean;
  readonly recordedAt: string;
}

interface DropSnapshotInput {
  readonly sessionId: string;
  readonly turnNumber: number;
  readonly personaId: string;
  readonly categories: readonly string[];
}

interface DropOutcomeInput {
  readonly userContinued: boolean;
  readonly responseEngagement: 'high' | 'medium' | 'low' | 'none';
  readonly sentimentDelta: number;
  readonly wasTopicShift: boolean;
  readonly negativeFeedback: boolean;
  readonly wasInterrupted: boolean;
}

export interface DropReceiptCollector {
  recordFromOutcome(snapshot: DropSnapshotInput, outcome: DropOutcomeInput, env?: Env): number;
  getReceipts(): readonly ContextDropReceipt[];
  clear(): void;
}

const MAX_RECEIPTS = 200;

function classifyDropReason(outcome: DropOutcomeInput): DropReason | null {
  if (outcome.negativeFeedback) return 'negative_feedback';
  if (!outcome.userContinued) return 'abandoned_turn';
  if (outcome.wasTopicShift && outcome.sentimentDelta < -0.1) return 'topic_shift_disengagement';
  if (
    outcome.wasInterrupted &&
    (outcome.responseEngagement === 'low' || outcome.responseEngagement === 'none')
  ) {
    return 'low_engagement_barge_in';
  }
  return null;
}

function bucketSentiment(delta: number): SentimentBucket {
  if (delta <= -0.15) return 'negative';
  if (delta >= 0.15) return 'positive';
  return 'neutral';
}

function opaqueReceiptId(
  sessionId: string,
  turnNumber: number,
  category: string,
  dropReason: DropReason
): string {
  const digest = createHash('sha256')
    .update(`${sessionId}|${turnNumber}|${category}|${dropReason}`)
    .digest('hex')
    .slice(0, 12);
  return `cdr_${digest}`;
}

/** Creates an isolated per-tracker drop receipt ring buffer (no module-level per-caller state). */
export function createDropReceiptCollector(): DropReceiptCollector {
  const receipts: ContextDropReceipt[] = [];

  return {
    recordFromOutcome(
      snapshot: DropSnapshotInput,
      outcome: DropOutcomeInput,
      env: Env = process.env
    ): number {
      if (!flagOn('EVAL_CALIBRATION_FEEDBACK', env)) return 0;
      const dropReason = classifyDropReason(outcome);
      if (!dropReason || snapshot.categories.length === 0) return 0;

      const sentimentBucket = bucketSentiment(outcome.sentimentDelta);
      const recordedAt = new Date().toISOString();
      let added = 0;

      for (const category of snapshot.categories) {
        const receipt: ContextDropReceipt = {
          receiptId: opaqueReceiptId(snapshot.sessionId, snapshot.turnNumber, category, dropReason),
          personaId: snapshot.personaId,
          category,
          dropReason,
          engagementTier: outcome.responseEngagement,
          sentimentBucket,
          wasTopicShift: outcome.wasTopicShift,
          wasInterrupted: outcome.wasInterrupted,
          recordedAt,
        };
        receipts.push(receipt);
        if (receipts.length > MAX_RECEIPTS) receipts.shift();
        added += 1;
      }

      log.info(
        {
          added,
          totalBuffered: receipts.length,
          personaId: snapshot.personaId,
          dropReason,
          sentimentBucket,
        },
        'Recorded anonymized context drop receipt(s)'
      );
      return added;
    },

    getReceipts(): readonly ContextDropReceipt[] {
      return [...receipts];
    },

    clear(): void {
      receipts.length = 0;
    },
  };
}
