/**
 * Unit tests for W2 domain-owning persona routing, #4664 post-event transitions,
 * and `firedAt != null` cue suppression.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, sam@example.com).
 */

import { describe, expect, it } from 'vitest';
import {
  domainOwnerPersona,
  runMomentRadar,
  type PredictionDomain,
  type RadarEdgeInput,
  type RadarHyperedgeInput,
  type RadarPersonaId,
} from '../index.js';
import { NOW_ISO, RADAR_ENTITIES, makeBelief } from './fixtures.js';

const FLAG_ON = { PREDICTIVE_COMPANION: 'on' };

describe('W2 domain-owning persona routing', () => {
  const EXPECTED: ReadonlyArray<readonly [PredictionDomain, RadarPersonaId]> = [
    ['work', 'alex-chen'],
    ['health', 'maya-santos'],
    ['practice', 'maya-santos'],
    ['dates', 'jordan-taylor'],
    ['money', 'peter-john'],
    ['people', 'ferni'],
    ['general', 'ferni'],
  ];

  it.each(EXPECTED)('routes %s domain to %s and honors explicit override', (domain, persona) => {
    expect(domainOwnerPersona(domain)).toBe(persona);

    const edge: RadarEdgeInput = {
      id: `edg_${domain}`,
      fromId: 'ent_sam',
      toId: 'ent_mia',
      predicate: 'supports',
      views: ['causal'],
      temporal: { validFrom: '2026-12-01T00:00:00.000Z', validTo: null, invalidatedAt: null },
      strength: 0.9,
      belief: makeBelief(0.85),
      valence: 0.6,
      domain,
      sensitivity: 'ordinary',
      supportingClaimIds: ['clm_domain'],
      forgottenAt: null,
    };

    const routed = runMomentRadar({
      userId: 'u_sam_rivera',
      nowIso: NOW_ISO,
      entities: RADAR_ENTITIES,
      edges: [edge],
      hyperedges: [],
      env: FLAG_ON,
    });
    expect(routed.predictions).toHaveLength(1);
    expect(routed.predictions[0]!.intervention.ownerPersonaId).toBe(persona);

    const overridden = runMomentRadar({
      userId: 'u_sam_rivera',
      nowIso: NOW_ISO,
      entities: RADAR_ENTITIES,
      edges: [edge],
      hyperedges: [],
      ownerPersonaId: 'nayan-patel',
      env: FLAG_ON,
    });
    expect(overridden.predictions[0]!.intervention.ownerPersonaId).toBe('nayan-patel');
  });
});

describe('#4664 post-event transitions and firedAt suppression', () => {
  it('emits follow-ups for recently-elapsed upcoming->happened, date_after, and event_completed, and skips firedAt!=null or stale events', () => {
    const hyperedges: RadarHyperedgeInput[] = [
      {
        id: 'he_passed_yesterday',
        trigger: 'interview',
        summary: 'Sam Rivera final round interview',
        roles: [{ role: 'agent', entityId: 'ent_sam' }],
        temporal: {
          validFrom: '2026-12-08T14:00:00.000Z',
          validTo: '2026-12-08T15:00:00.000Z',
          invalidatedAt: null,
        },
        lifecycle: 'upcoming',
        affect: { valence: 0.2, arousal: 0.6 },
        evidenceClaimIds: ['clm_int'],
        domain: 'work',
        sensitivity: 'ordinary',
        belief: makeBelief(0.88),
        forgottenAt: null,
      },
      {
        id: 'he_date_after',
        trigger: 'surgery_recovery',
        summary: 'Check in after Mia knee PT',
        roles: [{ role: 'recipient', entityId: 'ent_mia' }],
        temporal: { validFrom: '2026-12-08T10:00:00.000Z', validTo: null, invalidatedAt: null },
        lifecycle: 'happened',
        affect: { valence: 0.1, arousal: 0.4 },
        cueTrigger: {
          kind: 'date_after',
          fireAt: '2026-12-08T18:00:00.000Z',
          firedAt: null,
          cancelledAt: null,
        },
        evidenceClaimIds: ['clm_pt'],
        domain: 'health',
        sensitivity: 'ordinary',
        belief: makeBelief(0.86),
        forgottenAt: null,
      },
      {
        id: 'he_event_completed',
        trigger: 'milestone',
        summary: 'Biscuit agility class completed',
        roles: [{ role: 'agent', entityId: 'ent_biscuit' }],
        temporal: { validFrom: '2026-12-09T10:00:00.000Z', validTo: null, invalidatedAt: null },
        lifecycle: 'happened',
        affect: { valence: 0.7, arousal: 0.4 },
        cueTrigger: {
          kind: 'event_completed',
          fireAt: '2026-12-09T12:00:00.000Z',
          firedAt: null,
          cancelledAt: null,
        },
        evidenceClaimIds: ['clm_agility'],
        domain: 'practice',
        sensitivity: 'ordinary',
        belief: makeBelief(0.9),
        forgottenAt: null,
      },
      {
        id: 'he_already_fired',
        trigger: 'anniversary',
        summary: 'Already fired birthday cue',
        roles: [{ role: 'recipient', entityId: 'ent_mia' }],
        temporal: { validFrom: '2026-12-11T18:00:00.000Z', validTo: null, invalidatedAt: null },
        lifecycle: 'upcoming',
        affect: { valence: 0.8, arousal: 0.5 },
        cueTrigger: {
          kind: 'date_before',
          fireAt: '2026-12-11T18:00:00.000Z',
          leadDays: 5,
          firedAt: '2026-12-09T09:00:00.000Z',
          cancelledAt: null,
        },
        evidenceClaimIds: ['clm_fired'],
        domain: 'dates',
        sensitivity: 'ordinary',
        belief: makeBelief(0.92),
        forgottenAt: null,
      },
      {
        id: 'he_stale_past',
        trigger: 'old_trip',
        summary: 'Long-past October trip',
        roles: [{ role: 'agent', entityId: 'ent_sam' }],
        temporal: {
          validFrom: '2026-10-01T10:00:00.000Z',
          validTo: '2026-10-02T10:00:00.000Z',
          invalidatedAt: null,
        },
        lifecycle: 'upcoming',
        affect: { valence: 0.4, arousal: 0.2 },
        evidenceClaimIds: ['clm_old'],
        domain: 'general',
        sensitivity: 'ordinary',
        belief: makeBelief(0.9),
        forgottenAt: null,
      },
    ];

    const out = runMomentRadar({
      userId: 'u_sam_rivera',
      nowIso: NOW_ISO,
      entities: RADAR_ENTITIES,
      edges: [],
      hyperedges,
      postEventWindowDays: 3,
      env: FLAG_ON,
    });

    const emittedHyperedgeIds = out.predictions.flatMap((p) => p.targetHyperedgeIds);
    expect(emittedHyperedgeIds).toContain('he_passed_yesterday');
    expect(emittedHyperedgeIds).toContain('he_date_after');
    expect(emittedHyperedgeIds).toContain('he_event_completed');
    expect(emittedHyperedgeIds).not.toContain('he_already_fired');
    expect(emittedHyperedgeIds).not.toContain('he_stale_past');

    const passed = out.predictions.find((p) =>
      p.targetHyperedgeIds.includes('he_passed_yesterday')
    )!;
    expect(passed.kind).toBe('Anticipation');
    expect(passed.intervention.ownerPersonaId).toBe('alex-chen');

    const dateAfter = out.predictions.find((p) => p.targetHyperedgeIds.includes('he_date_after'))!;
    expect(dateAfter.kind).toBe('Prediction');
    expect(dateAfter.intervention.ownerPersonaId).toBe('maya-santos');
  });
});
