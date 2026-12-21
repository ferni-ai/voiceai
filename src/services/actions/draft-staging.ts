/**
 * Wire 3 (ONTOLOGY_COMPOUNDING_WIRES=on): Read-only draft staging sink for
 * high-confidence Moment Radar predictions (probability >= 0.75).
 *
 * Strictly read-only staging: constructs a hash-bound draft card with
 * `status: 'staged_draft'`, `requiresApproval: true`, and
 * `externalSendExecuted: false`. Never invokes any outbound send primitive.
 *
 * @module services/actions/draft-staging
 */

import { createHash, randomUUID } from 'node:crypto';
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'DraftStaging' });

export type DraftChannel = 'voice' | 'in_app_card' | 'sms_draft';

export interface DraftStagingRequest {
  predictionId: string;
  userId: string;
  kind: 'risk' | 'anticipation' | 'opportunity';
  domain: string;
  probability: number;
  suggestedChannel: DraftChannel;
  draftSummary: string;
  expiresAtIso: string;
}

export interface StagedDraftCard {
  cardId: string;
  predictionId: string;
  userId: string;
  kind: 'risk' | 'anticipation' | 'opportunity';
  domain: string;
  probability: number;
  suggestedChannel: DraftChannel;
  draftSummary: string;
  status: 'staged_draft';
  requiresApproval: true;
  externalSendExecuted: false;
  payloadSha256: string;
  createdAtIso: string;
  expiresAtIso: string;
}

export interface DraftStagingStore {
  saveDraft(card: StagedDraftCard): Promise<void>;
}

/**
 * Stage a read-only draft card for human approval. Never executes external sends.
 * Returns null when ONTOLOGY_COMPOUNDING_WIRES is off.
 */
export async function stageReadOnlyDraft(
  request: DraftStagingRequest,
  store?: DraftStagingStore,
  env: Env = process.env
): Promise<StagedDraftCard | null> {
  if (!flagOn('ONTOLOGY_COMPOUNDING_WIRES', env)) return null;

  const createdAtIso = new Date().toISOString();
  const payloadSha256 = createHash('sha256')
    .update(
      JSON.stringify({
        predictionId: request.predictionId,
        userId: request.userId,
        kind: request.kind,
        domain: request.domain,
        suggestedChannel: request.suggestedChannel,
        draftSummary: request.draftSummary,
      })
    )
    .digest('hex');

  const card: StagedDraftCard = {
    cardId: `draft_${randomUUID()}`,
    predictionId: request.predictionId,
    userId: request.userId,
    kind: request.kind,
    domain: request.domain,
    probability: request.probability,
    suggestedChannel: request.suggestedChannel,
    draftSummary: request.draftSummary,
    status: 'staged_draft',
    requiresApproval: true,
    externalSendExecuted: false,
    payloadSha256,
    createdAtIso,
    expiresAtIso: request.expiresAtIso,
  };

  if (store) {
    await store.saveDraft(card);
  }

  log.info(
    {
      event: 'READ_ONLY_DRAFT_STAGED',
      cardId: card.cardId,
      predictionId: card.predictionId,
      kind: card.kind,
      domain: card.domain,
      probability: card.probability,
      channel: card.suggestedChannel,
      externalSendExecuted: card.externalSendExecuted,
    },
    'Read-only draft staged for approval'
  );

  return card;
}
