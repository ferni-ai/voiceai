/**
 * Unit & integration tests for Micro-Dream and Deep Nightly Dream cadences:
 * (a) Micro-Dream incremental replay, entity/edge link updates, cue triggers & ego_v2 patch
 * (b) Deep Nightly Dream caller-local 02:00-04:00 window, contradiction healing,
 *     cross-domain synthesis & CallSheet/ego_v2 pre-warm trigger
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, sam.rivera@example.com).
 */

import { describe, expect, it } from 'vitest';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';
import { firestoreDreamRunsStore, isWithinNightlyLocalWindow, runDreamCadence } from '../index.js';
import {
  FLAG_ON,
  UID_SAM,
  createMicroPort,
  createNightlyPort,
  createSafetyPort,
  makeClaim,
  makeEpisode,
  makeHyperedge,
} from './dream-test-fixtures.js';

function liveRunsStore() {
  const fake = fakeFirestore();
  fake.docs.set(`bogle_users/${UID_SAM}`, { displayName: 'Sam Rivera' });
  return { ...fake, runsStore: firestoreDreamRunsStore(fake.db) };
}

describe('Micro-Dream cadence (post-call T+2-5m)', () => {
  it('replays eligible claims/hyperedges, updates links, extracts cues, and emits ego_v2 patch', async () => {
    const { runsStore } = liveRunsStore();
    const safetyPort = createSafetyPort({ forgetGeneration: 7 });
    const microPort = createMicroPort({
      callId: 'call_sam_101',
      endedAtIso: '2026-12-09T15:00:00.000Z',
      claims: [
        makeClaim({
          id: 'clm_mia_rel',
          subjectId: 'ent_sam',
          objectEntityId: 'ent_mia',
          attribute: 'relation',
          domain: 'people',
        }),
        makeClaim({
          id: 'clm_promise',
          subjectId: 'ent_sam',
          attribute: 'commitment',
          domain: 'dates',
          validFrom: '2026-12-10T14:00:00.000Z',
        }),
        makeClaim({ id: 'clm_forgotten', forgottenAt: '2026-12-09T14:00:00.000Z' }),
        makeClaim({ id: 'clm_persona', speaker: 'persona' }),
        makeClaim({ id: 'clm_callee', speaker: 'callee' }),
        makeClaim({ id: 'clm_quarantined', epistemicState: 'quarantined' }),
      ],
      hyperedges: [
        makeHyperedge({
          id: 'hyp_vet',
          participantEntityIds: ['ent_sam', 'ent_mia', 'ent_biscuit'],
          domain: 'dates',
          cueTrigger: {
            kind: 'date_before',
            fireAt: '2026-12-11T13:00:00.000Z',
            firedAt: null,
            cancelledAt: null,
          },
        }),
        makeHyperedge({ id: 'hyp_cancelled', lifecycle: 'cancelled' }),
      ],
    });

    const result = await runDreamCadence(
      { runsStore, safetyPort, microPort },
      {
        cadence: 'micro',
        userId: UID_SAM,
        callId: 'call_sam_101',
        periodKey: 'micro:call_sam_101',
      },
      { env: FLAG_ON, now: () => new Date('2026-12-09T15:03:00.000Z') }
    );

    expect(result.executed).toBe(true);
    expect(result.status).toBe('completed');
    if (result.status !== 'completed') return;

    expect(result.runRecord.counts).toMatchObject({
      claimsReplayed: 2,
      hyperedgesProcessed: 1,
      entityLinksUpdated: 4,
      cueTriggersExtracted: 2,
      egoPatchesEmitted: 1,
    });
    expect(microPort.emitEgoV2Patch).toHaveBeenCalledWith(
      UID_SAM,
      expect.objectContaining({
        callId: 'call_sam_101',
        forgetGeneration: 7,
        touchedEntityIds: ['ent_biscuit', 'ent_mia', 'ent_sam'],
        addedClaimIds: ['clm_mia_rel', 'clm_promise'],
        addedHyperedgeIds: ['hyp_vet'],
        activeCueCount: 2,
      })
    );
  });
});

describe('Deep Nightly Dream cadence (caller-local 02:00-04:00)', () => {
  it('enforces caller-local 02:00-04:00 window and skips gracefully outside window unless forced', async () => {
    expect(
      isWithinNightlyLocalWindow(new Date('2026-12-09T07:30:00.000Z'), 'America/New_York')
    ).toEqual({
      inWindow: true,
      localHour: 2,
    });
    expect(
      isWithinNightlyLocalWindow(new Date('2026-12-09T19:00:00.000Z'), 'America/New_York')
    ).toEqual({
      inWindow: false,
      localHour: 14,
    });
    expect(isWithinNightlyLocalWindow(new Date('2026-12-09T07:30:00.000Z'), null)).toEqual({
      inWindow: false,
      localHour: null,
    });
    expect(
      isWithinNightlyLocalWindow(new Date('2026-12-09T07:30:00.000Z'), 'Invalid/Zone')
    ).toEqual({
      inWindow: false,
      localHour: null,
    });

    const { runsStore } = liveRunsStore();
    const safetyPort = createSafetyPort();
    const nightlyPort = createNightlyPort({ episodes: [], activeClaims: [] });

    const skipped = await runDreamCadence(
      { runsStore, safetyPort, nightlyPort },
      {
        cadence: 'nightly',
        userId: UID_SAM,
        periodKey: 'nightly:2026-12-09',
        callerTimeZone: 'America/New_York',
      },
      { env: FLAG_ON, now: () => new Date('2026-12-09T19:00:00.000Z') }
    );
    expect(skipped.status).toBe('skipped');
    if (skipped.status === 'skipped') {
      expect(skipped.skipReason).toBe('outside_local_window');
      expect(skipped.runRecord?.skipReason).toBe('outside_local_window');
    }
    expect(nightlyPort.loadNightlyInputs).not.toHaveBeenCalled();

    const ranInWindow = await runDreamCadence(
      { runsStore, safetyPort, nightlyPort },
      {
        cadence: 'nightly',
        userId: UID_SAM,
        periodKey: 'nightly:2026-12-09',
        callerTimeZone: 'America/New_York',
      },
      { env: FLAG_ON, now: () => new Date('2026-12-09T07:30:00.000Z') }
    );
    expect(ranInWindow.status).toBe('completed');
    expect(nightlyPort.triggerPrewarm).toHaveBeenCalledTimes(1);
  });

  it('heals contradictions without silent loss, synthesizes cross-domain links, and pre-warms CallSheet/ego_v2', async () => {
    const { runsStore } = liveRunsStore();
    const safetyPort = createSafetyPort({ forgetGeneration: 4 });
    const nightlyPort = createNightlyPort({
      episodes: [
        makeEpisode({
          id: 'ep_1',
          occurredAt: '2026-12-08T09:00:00.000Z',
          domains: ['work', 'health'],
          entityIds: ['ent_sam'],
        }),
        makeEpisode({
          id: 'ep_2',
          occurredAt: '2026-12-08T20:00:00.000Z',
          domains: ['people'],
          entityIds: ['ent_sam', 'ent_mia'],
        }),
        makeEpisode({ id: 'ep_forgotten', forgottenAt: '2026-12-08T21:00:00.000Z' }),
      ],
      activeClaims: [
        makeClaim({
          id: 'clm_city_old',
          attribute: 'city',
          normalizedValueHash: 'hash_dallas',
          confidence: 0.65,
          variance: 0.08,
          recordedAt: '2026-11-01T10:00:00.000Z',
        }),
        makeClaim({
          id: 'clm_city_new',
          attribute: 'city',
          normalizedValueHash: 'hash_austin',
          confidence: 0.9,
          variance: 0.02,
          recordedAt: '2026-12-08T10:00:00.000Z',
        }),
        makeClaim({
          id: 'clm_emp_user',
          attribute: 'employer',
          normalizedValueHash: 'hash_northwind',
          domain: 'work',
          editedByUser: true,
          confidence: 0.9,
          variance: 0.02,
          recordedAt: '2026-12-01T10:00:00.000Z',
        }),
        makeClaim({
          id: 'clm_emp_other',
          attribute: 'employer',
          normalizedValueHash: 'hash_acme',
          domain: 'work',
          confidence: 0.88,
          variance: 0.03,
          recordedAt: '2026-12-08T12:00:00.000Z',
        }),
      ],
    });

    const result = await runDreamCadence(
      { runsStore, safetyPort, nightlyPort },
      {
        cadence: 'nightly',
        userId: UID_SAM,
        periodKey: 'nightly:2026-12-09',
        callerTimeZone: 'America/New_York',
        forceWindow: true,
      },
      { env: FLAG_ON, now: () => new Date('2026-12-09T14:00:00.000Z') }
    );

    expect(result.status).toBe('completed');
    if (result.status !== 'completed') return;

    expect(result.runRecord.counts).toMatchObject({
      episodesReplayed: 2,
      contradictionsDetected: 2,
      contradictionsHealed: 2,
      prewarmsTriggered: 1,
    });
    expect(result.runRecord.counts.crossDomainLinksFound).toBeGreaterThanOrEqual(3);
    expect(nightlyPort.applyContradictionResolutions).toHaveBeenCalledWith(
      UID_SAM,
      expect.arrayContaining([
        expect.objectContaining({
          action: 'supersede',
          winnerClaimId: 'clm_city_new',
          supersededClaimId: 'clm_city_old',
          preserveHistory: true,
        }),
        expect.objectContaining({
          action: 'flag_contested',
          claimIds: ['clm_emp_user', 'clm_emp_other'],
          preserveHistory: true,
          reason: 'user_edited_protected',
        }),
      ])
    );
    expect(nightlyPort.triggerPrewarm).toHaveBeenCalledWith(
      UID_SAM,
      expect.objectContaining({
        periodKey: 'nightly:2026-12-09',
        forgetGeneration: 4,
        targetArtifacts: ['call_sheet', 'ego_v2'],
      })
    );
  });
});
