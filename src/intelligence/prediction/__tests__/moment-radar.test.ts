/**
 * Unit tests for Moment Radar (`src/intelligence/prediction/moment-radar.ts`):
 * - Generates all 4 prediction kinds (Anticipation, Risk, Opportunity, Prediction)
 * - Exact provenance IDs, target windows, lead-time triggers, PR 2.2 schema compatibility
 * - Strict exclusion of forgotten, merged, retracted, invalidated, cancelled, and expired records
 * - Strict flag-off zero-op behavior when PREDICTIVE_COMPANION is off
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, sam@example.com).
 */

import { describe, expect, it } from 'vitest';
import { toOntologyPrediction, type OntologyPrediction } from '../../../memory/ontology/index.js';
import { runMomentRadar } from '../index.js';
import { NOW_ISO, RADAR_EDGES, RADAR_ENTITIES, RADAR_HYPEREDGES } from './fixtures.js';

const FLAG_ON = { PREDICTIVE_COMPANION: 'on' };
const FLAG_OFF = { PREDICTIVE_COMPANION: 'off' };

describe('runMomentRadar', () => {
  it('returns strict zero-op when PREDICTIVE_COMPANION is off', () => {
    const out = runMomentRadar({
      userId: 'u_sam_rivera',
      nowIso: NOW_ISO,
      entities: RADAR_ENTITIES,
      edges: RADAR_EDGES,
      hyperedges: RADAR_HYPEREDGES,
      env: FLAG_OFF,
    });
    expect(out).toEqual({ predictions: [], skippedInactiveCount: 0, skippedFlagOff: true });
  });

  it('generates all 4 PR 2.2-valid prediction kinds with exact provenance and excludes forgotten/invalidated records', () => {
    const out = runMomentRadar({
      userId: 'u_sam_rivera',
      nowIso: NOW_ISO,
      entities: RADAR_ENTITIES,
      edges: RADAR_EDGES,
      hyperedges: RADAR_HYPEREDGES,
      leadTimeDays: 7,
      env: FLAG_ON,
    });

    expect(out.skippedFlagOff).toBe(false);
    expect(out.skippedInactiveCount).toBe(7);

    const kinds = new Set(out.predictions.map((p) => p.kind));
    expect(kinds).toEqual(new Set(['Anticipation', 'Risk', 'Opportunity', 'Prediction']));

    const anticipation = out.predictions.find((p) => p.kind === 'Anticipation')!;
    expect(anticipation.targetHyperedgeIds).toEqual(['he_mia_anniversary']);
    expect(anticipation.targetEntityIds).toEqual(['ent_sam', 'ent_mia']);
    expect(anticipation.evidenceClaimIds).toEqual(['clm_mia_bday']);
    expect(anticipation.targetWindow).toEqual({
      startAt: NOW_ISO,
      endAt: '2026-12-12T18:00:00.000Z',
    });

    for (const pred of out.predictions) {
      expect(pred.targetEntityIds).not.toContain('ent_forgotten');
      expect(pred.targetEntityIds).not.toContain('ent_merged');
      expect(pred.targetHyperedgeIds).not.toContain('he_forgotten_person');
      expect(pred.targetHyperedgeIds).not.toContain('he_cancelled');
      expect(pred.targetHyperedgeIds).not.toContain('he_invalidated');
      expect(pred.causalEdgeIds).not.toContain('edg_forgotten_ref');
      expect(pred.causalEdgeIds).not.toContain('edg_expired');

      const { id, ...payload } = pred;
      const parsed: OntologyPrediction | null = toOntologyPrediction(id, payload);
      expect(parsed).not.toBeNull();
      expect(parsed?.id).toBe(id);
    }
  });

  it('produces deterministic prediction IDs and applies Platt calibration when supplied', () => {
    const first = runMomentRadar({
      userId: 'u_sam_rivera',
      nowIso: NOW_ISO,
      entities: RADAR_ENTITIES,
      edges: RADAR_EDGES,
      hyperedges: RADAR_HYPEREDGES,
      env: FLAG_ON,
    });
    const calibrated = runMomentRadar({
      userId: 'u_sam_rivera',
      nowIso: NOW_ISO,
      entities: RADAR_ENTITIES,
      edges: RADAR_EDGES,
      hyperedges: RADAR_HYPEREDGES,
      platt: { slope: 0.7, intercept: -1.2, fittedSamples: 20, brierBefore: 0.3, brierAfter: 0.15 },
      minConfidence: 0.1,
      env: FLAG_ON,
    });

    expect(calibrated.predictions.map((p) => p.id)).toEqual(first.predictions.map((p) => p.id));
    for (let i = 0; i < first.predictions.length; i++) {
      expect(calibrated.predictions[i]!.confidence).toBeLessThan(first.predictions[i]!.confidence);
    }
  });
});
