/**
 * Unit & integration tests for the Weekly Schema & Life-Arc Dream cadence:
 * multi-week trajectory shifts, recurring emotional/behavioral motifs,
 * long-term goal momentum, and concept-evolution port invocation hook.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, sam.rivera@example.com).
 */

import { describe, expect, it } from 'vitest';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';
import { firestoreDreamRunsStore, runDreamCadence } from '../index.js';
import {
  FLAG_ON,
  UID_SAM,
  createSafetyPort,
  createWeeklyPort,
  makeEpisode,
} from './dream-test-fixtures.js';

function liveRunsStore() {
  const fake = fakeFirestore();
  fake.docs.set(`bogle_users/${UID_SAM}`, { displayName: 'Sam Rivera' });
  return { ...fake, runsStore: firestoreDreamRunsStore(fake.db) };
}

describe('Weekly Schema & Life-Arc Dream cadence', () => {
  it('synthesizes trajectory shifts, recurring motifs, goal momentum, and invokes concept-evolution hook', async () => {
    const { runsStore } = liveRunsStore();
    const safetyPort = createSafetyPort({ forgetGeneration: 5 });
    const weeklyPort = createWeeklyPort({
      episodes: [
        makeEpisode({
          id: 'w1',
          occurredAt: '2026-11-16T12:00:00.000Z',
          domains: ['health'],
          emotionTags: ['tired'],
          valence: -0.5,
        }),
        makeEpisode({
          id: 'w2',
          occurredAt: '2026-11-23T12:00:00.000Z',
          domains: ['health'],
          emotionTags: ['tired'],
          valence: -0.3,
        }),
        makeEpisode({
          id: 'w3',
          occurredAt: '2026-11-30T12:00:00.000Z',
          domains: ['health'],
          emotionTags: ['tired', 'hopeful'],
          valence: 0.3,
        }),
        makeEpisode({
          id: 'w4',
          occurredAt: '2026-12-07T12:00:00.000Z',
          domains: ['health'],
          emotionTags: ['energized'],
          valence: 0.7,
        }),
      ],
      goals: [
        {
          goalEntityId: 'ent_goal_run',
          domain: 'health',
          completedCount: 9,
          slippedCount: 1,
          activeWeeks: 4,
          forgottenAt: null,
        },
        {
          goalEntityId: 'ent_goal_budget',
          domain: 'money',
          completedCount: 0,
          slippedCount: 4,
          activeWeeks: 3,
          forgottenAt: null,
        },
      ],
      openLabelCandidates: [
        {
          normalizedLabel: 'morning-trail-run',
          domain: 'health',
          instanceCount: 4,
          distinctSessions: 3,
        },
        {
          normalizedLabel: 'one-off-label',
          domain: 'general',
          instanceCount: 1,
          distinctSessions: 1,
        },
      ],
    });

    const result = await runDreamCadence(
      { runsStore, safetyPort, weeklyPort },
      { cadence: 'weekly', userId: UID_SAM, periodKey: 'weekly:2026-W50' },
      { env: FLAG_ON, now: () => new Date('2026-12-09T08:00:00.000Z') }
    );

    expect(result.status).toBe('completed');
    if (result.status !== 'completed') return;

    expect(result.runRecord.counts).toMatchObject({
      episodesReplayed: 4,
      trajectoryShiftsFound: 1,
      motifsDetected: 1,
      goalMomentumUpdated: 2,
      conceptHooksInvoked: 1,
    });
    expect(weeklyPort.recordLifeArcSynthesis).toHaveBeenCalledWith(
      UID_SAM,
      expect.objectContaining({
        periodKey: 'weekly:2026-W50',
        forgetGeneration: 5,
        trajectoryShifts: [expect.objectContaining({ domain: 'health', direction: 'rising' })],
        motifs: [
          expect.objectContaining({
            domain: 'health',
            tag: 'tired',
            distinctWeeks: 3,
            occurrenceCount: 3,
          }),
        ],
        goalMomentum: expect.arrayContaining([
          expect.objectContaining({ goalEntityId: 'ent_goal_run', momentum: 'accelerating' }),
          expect.objectContaining({ goalEntityId: 'ent_goal_budget', momentum: 'stalled' }),
        ]),
      })
    );
    expect(weeklyPort.invokeConceptEvolution).toHaveBeenCalledWith(
      UID_SAM,
      expect.objectContaining({
        periodKey: 'weekly:2026-W50',
        candidateCount: 1,
        domains: ['health'],
      })
    );
  });
});
