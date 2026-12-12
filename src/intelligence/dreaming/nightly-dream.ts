/**
 * Wire 4 (ONTOLOGY_COMPOUNDING_WIRES=on): Nightly Dream cycle orchestrating
 * Moment Radar read-only draft staging and bounded `style_profile` update hooks
 * ready for the Wave 11 delayed-outcome learner.
 *
 * Off by default: returns a no-op result for byte-identical baseline behavior.
 * Minor-held accounts are skipped fail-closed.
 *
 * @module intelligence/dreaming/nightly-dream
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import type { DraftStagingStore, StagedDraftCard } from '../../services/actions/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import { evaluateMomentRadar, type MomentPrediction } from './moment-radar.js';

const log = createLogger({ module: 'NightlyDream' });

const MIN_STYLE_MULTIPLIER = 0.5;
const MAX_STYLE_MULTIPLIER = 1.5;

export interface StyleProfileProposal {
  replyLength?: number;
  laugh?: number;
  opinion?: number;
  filler?: number;
  source: 'nightly_dream' | 'wave11_learner';
  updatedAtIso?: string;
}

export interface NightlyDreamInput {
  userId: string;
  minorHeld?: boolean;
  predictions: readonly MomentPrediction[];
  styleProposal?: StyleProfileProposal;
}

export interface NightlyDreamHooks {
  draftStore?: DraftStagingStore;
  onStyleProposal?: (userId: string, proposal: StyleProfileProposal) => Promise<void>;
}

export interface NightlyDreamResult {
  ran: boolean;
  skippedReason?: 'flag_off' | 'minor_held';
  stagedDrafts: StagedDraftCard[];
  styleHookInvoked: boolean;
}

function clampOptional(value: number | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(MAX_STYLE_MULTIPLIER, Math.max(MIN_STYLE_MULTIPLIER, value));
}

function normalizeProposal(proposal: StyleProfileProposal): StyleProfileProposal {
  return {
    ...(proposal.replyLength !== undefined && { replyLength: clampOptional(proposal.replyLength) }),
    ...(proposal.laugh !== undefined && { laugh: clampOptional(proposal.laugh) }),
    ...(proposal.opinion !== undefined && { opinion: clampOptional(proposal.opinion) }),
    ...(proposal.filler !== undefined && { filler: clampOptional(proposal.filler) }),
    source: proposal.source,
    updatedAtIso: proposal.updatedAtIso ?? new Date().toISOString(),
  };
}

/**
 * Run one nightly dream cycle for a caller: evaluate Moment Radar predictions
 * for read-only draft staging and invoke the style_profile update hook.
 */
export async function runNightlyDreamCycle(
  input: NightlyDreamInput,
  hooks: NightlyDreamHooks = {},
  env: Env = process.env
): Promise<NightlyDreamResult> {
  if (!flagOn('ONTOLOGY_COMPOUNDING_WIRES', env)) {
    return {
      ran: false,
      skippedReason: 'flag_off',
      stagedDrafts: [],
      styleHookInvoked: false,
    };
  }

  if (input.minorHeld) {
    log.info(
      { event: 'NIGHTLY_DREAM_SKIPPED', reason: 'minor_held' },
      'Nightly dream skipped for minor-held account'
    );
    return {
      ran: false,
      skippedReason: 'minor_held',
      stagedDrafts: [],
      styleHookInvoked: false,
    };
  }

  const radar = await evaluateMomentRadar(input.predictions, hooks.draftStore, env);
  let styleHookInvoked = false;

  if (input.styleProposal && hooks.onStyleProposal) {
    const normalized = normalizeProposal(input.styleProposal);
    await hooks.onStyleProposal(input.userId, normalized);
    styleHookInvoked = true;
  }

  log.info(
    {
      event: 'NIGHTLY_DREAM_COMPLETED',
      stagedDraftCount: radar.staged.length,
      skippedPredictions: radar.skippedCount,
      styleHookInvoked,
    },
    'Nightly dream cycle completed'
  );

  return {
    ran: true,
    stagedDrafts: radar.staged,
    styleHookInvoked,
  };
}
