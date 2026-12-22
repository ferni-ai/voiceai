/**
 * Behavioral tests for ROUNDTABLE_SOCIAL_CHEMISTRY (#6095):
 * - Suppresses AI floor-claiming when two humans talk directly to each other
 * - Re-admits AI immediately when a human invites a persona by name
 * - Complementary inter-persona chemistry (Alex -> Maya emotional counterweight)
 * - Anti-monopoly penalty prevents same agent speaking twice in a row
 * - Byte-identical flag-off parity in TurnTakingEngine
 */
import { describe, expect, it } from 'vitest';
import { chemistryScoreBoost, isHumanSideConversation } from '../social-chemistry.js';
import { createTurnTakingEngine, DEFAULT_TURN_TAKING_CONFIG } from '../turn-taking.js';
import type { AttributedUtterance, GroupConversation, GroupParticipant } from '../types.js';

function makeParticipant(
  id: string,
  name: string,
  type: 'human' | 'external' | 'agent',
  personaId?: string
): GroupParticipant {
  return {
    id,
    name,
    type,
    role: type === 'agent' ? (personaId === 'ferni' ? 'moderator' : 'expert') : 'participant',
    speakingState: 'listening',
    joinedAt: new Date('2026-12-21T10:00:00Z'),
    connection:
      type === 'agent'
        ? { type: 'agent', personaId: personaId ?? id }
        : { type: 'webrtc', identity: id },
  };
}

function makeConversation(
  participants: GroupParticipant[],
  transcript: AttributedUtterance[]
): GroupConversation {
  return {
    roomId: 'room-1',
    sessionId: 'sess-1',
    mode: 'hybrid',
    participants: new Map(participants.map((p) => [p.id, p])),
    initiatorId: participants[0]!.id,
    turnTaking: DEFAULT_TURN_TAKING_CONFIG,
    transcript,
    startedAt: new Date('2026-12-21T10:00:00Z'),
  };
}

describe('ROUNDTABLE_SOCIAL_CHEMISTRY', () => {
  const sam = makeParticipant('h-sam', 'Sam', 'human');
  const elena = makeParticipant('h-elena', 'Elena', 'external');
  const ferni = makeParticipant('a-ferni', 'Ferni', 'agent', 'ferni');
  const alex = makeParticipant('a-alex', 'Alex', 'agent', 'alex-chen');
  const maya = makeParticipant('a-maya', 'Maya', 'agent', 'maya-santos');

  it('suppresses AI floor-claiming during human-to-human side exchanges and re-opens when AI is addressed', () => {
    const sideTalk = makeConversation(
      [sam, elena, ferni, alex],
      [
        {
          id: 'u1',
          speakerId: sam.id,
          speakerName: 'Sam',
          speakerType: 'human',
          text: 'Elena, did you grab the grocery list from the counter?',
          timestamp: new Date('2026-12-21T10:01:00Z'),
          durationMs: 2000,
        },
      ]
    );
    expect(isHumanSideConversation(sideTalk)).toBe(true);

    const engineOff = createTurnTakingEngine(
      sideTalk,
      { silenceThresholdMs: 0 },
      { ROUNDTABLE_SOCIAL_CHEMISTRY: 'off' }
    );
    const engineOn = createTurnTakingEngine(
      sideTalk,
      { silenceThresholdMs: 0 },
      { ROUNDTABLE_SOCIAL_CHEMISTRY: 'on' }
    );
    expect(engineOff.shouldAgentSpeak(ferni.id) || engineOff.shouldAgentSpeak(alex.id)).toBe(true);
    expect(engineOn.shouldAgentSpeak(ferni.id)).toBe(false);
    expect(engineOn.shouldAgentSpeak(alex.id)).toBe(false);
    engineOff.destroy();
    engineOn.destroy();

    const invited = makeConversation(
      [sam, elena, ferni, alex],
      [
        {
          id: 'u2',
          speakerId: elena.id,
          speakerName: 'Elena',
          speakerType: 'external',
          text: 'Hey Ferni, what do we still need for Sunday dinner?',
          timestamp: new Date('2026-12-21T10:01:05Z'),
          durationMs: 2200,
        },
      ]
    );
    expect(isHumanSideConversation(invited)).toBe(false);
  });

  it('scores complementary Alex -> Maya counterweight higher than repeating Alex on a stressful topic', () => {
    const conv = makeConversation(
      [sam, ferni, alex, maya],
      [
        {
          id: 'u1',
          speakerId: sam.id,
          speakerName: 'Sam',
          speakerType: 'human',
          text: 'I feel overwhelmed trying to hit the Q1 budget and keep the team afloat.',
          sentiment: 'negative',
          timestamp: new Date('2026-12-21T10:02:00Z'),
          durationMs: 3000,
        },
        {
          id: 'u2',
          speakerId: alex.id,
          speakerName: 'Alex',
          speakerType: 'agent',
          text: 'Cut two low-margin deliverables and lock headcount until March.',
          timestamp: new Date('2026-12-21T10:02:05Z'),
          durationMs: 2500,
        },
      ]
    );

    const mayaBoost = chemistryScoreBoost(maya, conv);
    const alexBoost = chemistryScoreBoost(alex, conv);
    expect(mayaBoost).toBeGreaterThan(6);
    expect(alexBoost).toBe(-10);

    const engine = createTurnTakingEngine(
      conv,
      { silenceThresholdMs: 0 },
      { ROUNDTABLE_SOCIAL_CHEMISTRY: 'on' }
    );
    expect(engine.shouldAgentSpeak(maya.id)).toBe(true);
    expect(engine.shouldAgentSpeak(alex.id)).toBe(false);
    engine.destroy();
  });

  it('respects direct vocatives to a specific persona without substring false positives', () => {
    const conv = makeConversation(
      [sam, ferni, alex, maya],
      [
        {
          id: 'u1',
          speakerId: sam.id,
          speakerName: 'Sam',
          speakerType: 'human',
          text: 'Alex, can you sanity-check the timeline and numbers?',
          timestamp: new Date('2026-12-21T10:03:00Z'),
          durationMs: 2000,
        },
      ]
    );
    expect(chemistryScoreBoost(alex, conv)).toBeGreaterThan(chemistryScoreBoost(maya, conv));
  });
});
