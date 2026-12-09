/**
 * Unit tests for spec §5.2.1 moment classes:
 * `ferniOwes`, stalled goals, relational tension / mood dips, and celebration streaks.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, sam@example.com).
 */

import { describe, expect, it } from 'vitest';
import { toOntologyPrediction } from '../../../memory/ontology/index.js';
import { runMomentRadar } from '../index.js';
import { NOW_ISO, RADAR_ENTITIES, makeBelief } from './fixtures.js';

const FLAG_ON = { PREDICTIVE_COMPANION: 'on' };

describe('spec §5.2.1 moment classes (ferniOwes, stalled goals, tension, streaks)', () => {
  it('emits PR 2.2-valid predictions across all 4 moment classes and excludes forgotten items', () => {
    const out = runMomentRadar({
      userId: 'u_sam_rivera',
      nowIso: NOW_ISO,
      entities: RADAR_ENTITIES,
      edges: [],
      hyperedges: [
        {
          id: 'he_mood_dip',
          trigger: 'argument',
          summary: 'Tense family budget conversation',
          roles: [{ role: 'agent', entityId: 'ent_sam' }],
          temporal: { validFrom: '2026-12-09T12:00:00.000Z', validTo: null, invalidatedAt: null },
          lifecycle: 'ongoing',
          affect: { valence: -0.65, arousal: 0.7 },
          evidenceClaimIds: ['clm_dip'],
          domain: 'money',
          sensitivity: 'ordinary',
          belief: makeBelief(0.84),
          forgottenAt: null,
        },
      ],
      ferniOwes: [
        {
          id: 'owe_approaching',
          summary: 'Send Sam Rivera retirement allocation notes',
          dueAt: '2026-12-11T15:00:00.000Z',
          domain: 'money',
          sensitivity: 'ordinary',
          entityIds: ['ent_sam'],
          evidenceClaimIds: ['clm_owe_1'],
          belief: makeBelief(0.9),
          fulfilledAt: null,
          forgottenAt: null,
        },
        {
          id: 'owe_overdue',
          summary: 'Share calendar prep list',
          dueAt: '2026-12-08T15:00:00.000Z',
          domain: 'work',
          sensitivity: 'ordinary',
          entityIds: ['ent_sam'],
          evidenceClaimIds: ['clm_owe_2'],
          belief: makeBelief(0.92),
          fulfilledAt: null,
          forgottenAt: null,
        },
        {
          id: 'owe_forgotten',
          summary: 'Erased promise',
          dueAt: '2026-12-10T15:00:00.000Z',
          domain: 'general',
          sensitivity: 'ordinary',
          entityIds: ['ent_forgotten'],
          evidenceClaimIds: ['clm_owe_3'],
          belief: makeBelief(0.95),
          fulfilledAt: null,
          forgottenAt: null,
        },
      ],
      goalProgress: [
        {
          id: 'goal_stalled_slip',
          entityId: 'ent_biscuit',
          summary: 'Evening mobility routine',
          domain: 'health',
          sensitivity: 'ordinary',
          progress: 0.1,
          doneCount: 1,
          slippedCount: 5,
          daysSinceProgress: 18,
          evidenceClaimIds: ['clm_goal_1'],
          belief: makeBelief(0.85),
          forgottenAt: null,
        },
        {
          id: 'goal_stalled_zero',
          entityId: 'ent_sam',
          summary: 'Quarterly savings review',
          domain: 'money',
          sensitivity: 'ordinary',
          progress: 0,
          doneCount: 0,
          slippedCount: 0,
          daysSinceProgress: 15,
          evidenceClaimIds: ['clm_goal_2'],
          belief: makeBelief(0.8),
          forgottenAt: null,
        },
      ],
      tensionSignals: [
        {
          id: 'tens_1',
          summary: 'Multi-day sleep dip before presentation',
          entityIds: ['ent_sam'],
          domain: 'health',
          sensitivity: 'ordinary',
          severity: 0.75,
          evidenceClaimIds: ['clm_tens_1'],
          belief: makeBelief(0.86),
          forgottenAt: null,
        },
      ],
      streakSignals: [
        {
          id: 'streak_1',
          entityId: 'ent_biscuit',
          summary: 'Morning walk with Biscuit',
          domain: 'practice',
          sensitivity: 'ordinary',
          consecutiveCompletions: 5,
          evidenceClaimIds: ['clm_streak_1'],
          belief: makeBelief(0.9),
          forgottenAt: null,
        },
      ],
      env: FLAG_ON,
    });

    expect(
      out.predictions.some((p) => p.kind === 'Anticipation' && p.summary.includes('approaching'))
    ).toBe(true);
    expect(out.predictions.some((p) => p.kind === 'Risk' && p.summary.includes('overdue'))).toBe(
      true
    );
    expect(
      out.predictions.some((p) => p.kind === 'Risk' && p.summary.includes('Stalled goal'))
    ).toBe(true);
    expect(
      out.predictions.some((p) => p.kind === 'Opportunity' && p.summary.includes('Stalled goal'))
    ).toBe(true);
    expect(
      out.predictions.some((p) => p.kind === 'Risk' && p.summary.includes('tension signal'))
    ).toBe(true);
    expect(
      out.predictions.some((p) => p.kind === 'Risk' && p.summary.includes('Emotional strain'))
    ).toBe(true);
    expect(
      out.predictions.some(
        (p) => p.kind === 'Opportunity' && p.summary.includes('Celebration streak')
      )
    ).toBe(true);
    expect(out.predictions.some((p) => p.targetEntityIds.includes('ent_forgotten'))).toBe(false);

    for (const pred of out.predictions) {
      const { id, ...payload } = pred;
      expect(toOntologyPrediction(id, payload)).not.toBeNull();
    }
  });
});
