import { llm } from '@livekit/agents';
import { describe, expect, it } from 'vitest';
import { withFrontierTurnNote } from '../../personas/caller-turn.js';
import type { TrackedCommitment } from '../commitment-verifier.js';
import { buildEarnedPushbackNote, earnedPushbackCoachingOn } from '../earned-pushback-note.js';
import type { LiveCallBehaviorsInput } from '../live-call-behaviors.js';
import { consumePreRingBriefing, installPreRingPrefetch } from '../pre-ring-prefetch.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 20, 18, 0, 0);

function makeCommitment(overrides: Partial<TrackedCommitment> = {}): TrackedCommitment {
  return {
    id: 'c-1',
    userId: 'user-ep-1',
    owner: 'self',
    summary: 'Call Alex about the Q1 budget',
    dueAtMs: NOW - 4 * DAY_MS,
    status: 'overdue',
    createdAtMs: NOW - 6 * DAY_MS,
    ...overrides,
  };
}

function makeBehaviorInput(sessionId: string, userId = 'user-ep-1'): LiveCallBehaviorsInput {
  return {
    session: {},
    sessionWithEvents: {},
    sessionId,
    userId,
    activePersona: 'ferni',
    cleanupFunctions: [],
    sessionEventHandlers: [],
  } as unknown as LiveCallBehaviorsInput;
}

describe('EARNED_PUSHBACK_COACHING', () => {
  it('defaults off and leaves installPreRingPrefetch completely inert when both flags are off', () => {
    expect(earnedPushbackCoachingOn({})).toBe(false);
    expect(
      buildEarnedPushbackNote({
        commitments: [makeCommitment()],
        nowMs: NOW,
        env: {},
      })
    ).toBeNull();

    const detach = installPreRingPrefetch(
      makeBehaviorInput('sess-ep-off'),
      {},
      {
        getCommitments: () => [makeCommitment()],
        nowMs: NOW,
      }
    );
    expect(detach).toBeNull();
    expect(consumePreRingBriefing('sess-ep-off')).toBeNull();
  });

  it('ignores fresh open loops, short <72h single slips, and third-party commitments', () => {
    const envOn = { EARNED_PUSHBACK_COACHING: 'on' };
    expect(
      buildEarnedPushbackNote({
        commitments: [
          makeCommitment({ status: 'open', dueAtMs: NOW + DAY_MS }),
          makeCommitment({
            id: 'c-tp',
            owner: 'third_party',
            counterparty: 'Clinic',
            status: 'overdue',
            dueAtMs: NOW - 5 * DAY_MS,
          }),
        ],
        nowMs: NOW,
        env: envOn,
      })
    ).toBeNull();

    expect(
      buildEarnedPushbackNote({
        commitments: [makeCommitment({ dueAtMs: NOW - 12 * 60 * 60 * 1000 })],
        nowMs: NOW,
        env: envOn,
      })
    ).toBeNull();
  });

  it('surfaces warm earned honesty for repeated overdue self-commitments with healthy agency', () => {
    const envOn = { EARNED_PUSHBACK_COACHING: 'on' };
    const note = buildEarnedPushbackNote({
      commitments: [
        makeCommitment({
          id: 'c-old',
          summary: 'Have the hard talk with Alex',
          dueAtMs: NOW - 5 * DAY_MS,
        }),
        makeCommitment({ id: 'c-new', summary: 'Schedule dentist visit', dueAtMs: NOW - DAY_MS }),
      ],
      nowMs: NOW,
      env: envOn,
      agencySignalsOverride: {
        independentDecisionsCount: 8,
        realWorldFollowThroughRate: 0.78,
        calmEnergyScore: 0.75,
        humanConnectionRatio: 0.8,
        reassuranceLoopCount: 0,
        unsolicitedCheckInDependency: 0.05,
        windowDays: 14,
      },
    });
    expect(note).toContain('2 overdue promises');
    expect(note).toContain('Have the hard talk with Alex');
    expect(note).toContain('avoid flattering avoidance');
    expect(note).not.toContain('autonomy-first');
  });

  it('softens pushback into an autonomy-first Socratic prompt when agency guardrail fires', () => {
    const envOn = { EARNED_PUSHBACK_COACHING: 'on' };
    const note = buildEarnedPushbackNote({
      commitments: [makeCommitment({ summary: 'Send proposal draft', dueAtMs: NOW - 4 * DAY_MS })],
      nowMs: NOW,
      env: envOn,
      agencySignalsOverride: {
        independentDecisionsCount: 0,
        realWorldFollowThroughRate: 0.1,
        calmEnergyScore: 0.3,
        humanConnectionRatio: 0.2,
        reassuranceLoopCount: 8,
        unsolicitedCheckInDependency: 0.85,
        windowDays: 14,
      },
    });
    expect(note).toContain('autonomy-first');
    expect(note).toContain('never give directives');
  });

  it('wires end-to-end through installPreRingPrefetch into caller-turn.ts withFrontierTurnNote', () => {
    const envOn = { EARNED_PUSHBACK_COACHING: 'on' };
    const input = makeBehaviorInput('sess-ep-e2e');
    const detach = installPreRingPrefetch(input, envOn, {
      getEvents: () => [],
      getCommitments: () => [
        makeCommitment({ id: 'c-1', summary: 'Call Mom back', dueAtMs: NOW - 4 * DAY_MS }),
        makeCommitment({ id: 'c-2', summary: 'File expense report', dueAtMs: NOW - 2 * DAY_MS }),
      ],
      nowMs: NOW,
    });
    expect(detach).not.toBeNull();

    const chatCtx = llm.ChatContext.empty();
    chatCtx.addMessage({ role: 'user', content: 'Hey Ferni, busy Monday again.' });
    const enriched = withFrontierTurnNote(chatCtx, 'sess-ep-e2e', envOn);
    const devText = enriched.items
      .filter((i) => i.type === 'message' && i.role === 'developer')
      .map((i) => (i.type === 'message' ? i.textContent : ''))
      .join('\n');

    expect(devText).toContain('Situational briefing:');
    expect(devText).toContain('Earned honesty');
    expect(devText).toContain('Call Mom back');
    // One-shot consumption on Turn 1
    expect(consumePreRingBriefing('sess-ep-e2e')).toBeNull();
    detach?.();
  });
});
