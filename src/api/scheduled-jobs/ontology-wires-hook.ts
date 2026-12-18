/**
 * Production L5 coordinator connecting Wires 3, 4, and 5 behind
 * `ONTOLOGY_COMPOUNDING_WIRES=on` for nightly intelligence runs.
 *
 * Imports L3 contexts exclusively through their public `index.ts` entrypoints.
 *
 * @module api/scheduled-jobs/ontology-wires-hook
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { applyNightlyStyleProfileHook } from '../../agents/personas/style-profile.js';
import {
  MOMENT_RADAR_MIN_PROBABILITY,
  runNightlyDreamCycle,
  type MomentPrediction,
  type NightlyDreamResult,
  type StyleProfileProposal,
} from '../../intelligence/dreaming/index.js';
import {
  adaptSensorSourceRecord,
  type AdaptedSensorOutcome,
  type SensorPortPayload,
} from '../../memory/ontology/ports/index.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'OntologyWiresHook' });

export interface NightlyOntologyWireInput {
  userId: string;
  minorHeld?: boolean;
  predictions: readonly MomentPrediction[];
  styleProposal?: StyleProfileProposal;
  sensorPayloads?: readonly SensorPortPayload[];
}

export interface NightlyOntologyWireSummary {
  ran: boolean;
  minProbability: number;
  dream?: NightlyDreamResult;
  sensorOutcomes: AdaptedSensorOutcome[];
}

/**
 * Execute Wires 3, 4, and 5 for a user when ONTOLOGY_COMPOUNDING_WIRES=on.
 * Returns a no-op summary when the flag is off.
 */
export async function runNightlyOntologyWires(
  input: NightlyOntologyWireInput,
  env: Env = process.env
): Promise<NightlyOntologyWireSummary> {
  if (!flagOn('ONTOLOGY_COMPOUNDING_WIRES', env)) {
    return { ran: false, minProbability: MOMENT_RADAR_MIN_PROBABILITY, sensorOutcomes: [] };
  }

  const sensorOutcomes = (input.sensorPayloads ?? []).map((p) => adaptSensorSourceRecord(p, env));
  const dream = await runNightlyDreamCycle(
    {
      userId: input.userId,
      minorHeld: input.minorHeld,
      predictions: input.predictions,
      styleProposal: input.styleProposal,
    },
    {
      onStyleProposal: async (uid, proposal) => {
        await applyNightlyStyleProfileHook(
          uid,
          {
            replyLength: proposal.replyLength,
            laugh: proposal.laugh,
            opinion: proposal.opinion,
            filler: proposal.filler,
            source: proposal.source,
            updatedAtIso: proposal.updatedAtIso,
          },
          { minorHeld: input.minorHeld },
          env
        );
      },
    },
    env
  );

  log.info(
    {
      event: 'NIGHTLY_ONTOLOGY_WIRES_RAN',
      stagedDrafts: dream.stagedDrafts.length,
      styleHookInvoked: dream.styleHookInvoked,
      sensorCount: sensorOutcomes.length,
    },
    'Nightly ontology wires completed'
  );

  return {
    ran: true,
    minProbability: MOMENT_RADAR_MIN_PROBABILITY,
    dream,
    sensorOutcomes,
  };
}
