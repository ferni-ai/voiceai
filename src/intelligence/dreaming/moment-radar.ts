/**
 * Wire 3 (ONTOLOGY_COMPOUNDING_WIRES=on): Moment Radar prediction evaluator ->
 * read-only draft staging hook (`services/actions/draft-staging.ts`).
 *
 * Only predictions with `probability >= 0.75` (and without `focusHold` or
 * `let_them_lead` sensitivity) stage a read-only draft card awaiting approval.
 * Zero unapproved external sends are ever executed.
 *
 * @module intelligence/dreaming/moment-radar
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import {
  stageReadOnlyDraft,
  type DraftChannel,
  type DraftStagingStore,
  type StagedDraftCard,
} from '../../services/actions/index.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'MomentRadar' });

export const MOMENT_RADAR_MIN_PROBABILITY = 0.75;

export interface MomentPrediction {
  id: string;
  userId: string;
  kind: 'risk' | 'anticipation' | 'opportunity';
  domain: string;
  probability: number;
  suggestedChannel: DraftChannel;
  draftSummary: string;
  expiresAtIso: string;
  focusHold?: boolean;
  sensitivity?: 'normal' | 'delicate' | 'let_them_lead';
}

export interface MomentRadarResult {
  ran: boolean;
  staged: StagedDraftCard[];
  skippedCount: number;
  skippedReason?: 'flag_off';
}

/**
 * Evaluate Moment Radar predictions and stage read-only drafts for those
 * meeting the >= 0.75 probability threshold.
 */
export async function evaluateMomentRadar(
  predictions: readonly MomentPrediction[],
  store?: DraftStagingStore,
  env: Env = process.env
): Promise<MomentRadarResult> {
  if (!flagOn('ONTOLOGY_COMPOUNDING_WIRES', env)) {
    return {
      ran: false,
      staged: [],
      skippedCount: predictions.length,
      skippedReason: 'flag_off',
    };
  }

  const staged: StagedDraftCard[] = [];
  let skippedCount = 0;

  for (const pred of predictions) {
    const eligible =
      Number.isFinite(pred.probability) &&
      pred.probability >= MOMENT_RADAR_MIN_PROBABILITY &&
      pred.focusHold !== true &&
      pred.sensitivity !== 'let_them_lead';

    if (!eligible) {
      skippedCount++;
      continue;
    }

    const card = await stageReadOnlyDraft(
      {
        predictionId: pred.id,
        userId: pred.userId,
        kind: pred.kind,
        domain: pred.domain,
        probability: pred.probability,
        suggestedChannel: pred.suggestedChannel,
        draftSummary: pred.draftSummary,
        expiresAtIso: pred.expiresAtIso,
      },
      store,
      env
    );

    if (card) {
      staged.push(card);
    } else {
      skippedCount++;
    }
  }

  log.info(
    {
      event: 'MOMENT_RADAR_EVALUATED',
      evaluatedCount: predictions.length,
      stagedCount: staged.length,
      skippedCount,
    },
    'Moment Radar evaluation completed'
  );

  return { ran: true, staged, skippedCount };
}
