import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ferniEnergyFor } from '../../../speech/tts-gateway/director/ferni-energy.js';
import { helpAskLine, newHelpAskState } from '../ferni-asks-help.js';
import { playfulLine } from '../ferni-playful.js';
import { withPlayful } from '../ferni-playful-turn.js';
import { soundsLow } from '../ferni-self-share.js';
import { ferniStateTurn } from '../ferni-state.js';
import {
  TEAM_LIFE_CANON,
  teamHelpAskFor,
  teamLivingStateOn,
  teamTimeZoneFor,
} from '../team-life-canon.js';
import { withTurnReminder } from '../turn-request.js';

function makeChat(turns: Array<{ role: 'user' | 'assistant'; text: string }>): llm.ChatContext {
  return {
    items: turns.map((t) => ({ type: 'message', role: t.role, textContent: t.text })),
  } as unknown as llm.ChatContext;
}

describe('teammate living state, evolving threads, reciprocity, and playfulness', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  it('keeps every teammate day detail and thread beat free of low-mood phrasing', () => {
    for (const [personaId, canon] of Object.entries(TEAM_LIFE_CANON)) {
      expect(canon.dayDetails.length, `${personaId} dayDetails`).toBeGreaterThanOrEqual(4);
      expect(canon.threads.length, `${personaId} threads`).toBeGreaterThanOrEqual(1);
      for (const detail of canon.dayDetails) {
        expect(soundsLow(detail.text), `${personaId}: ${detail.text}`).toBe(false);
      }
      for (const thread of canon.threads) {
        for (const beat of thread.beats) {
          expect(soundsLow(beat), `${personaId}/${thread.id}: ${beat}`).toBe(false);
        }
      }
    }
  });

  it('stays off for teammates when TEAM_VOICES is off', () => {
    const env = { FERNI_STATE: 'on', FERNI_PLAYFUL: 'on', TEAM_VOICES: 'off' };
    expect(teamLivingStateOn('alex-chen', env)).toBe(false);
    const session = { userData: { personaId: 'alex-chen', services: { sessionId: 'off-1' } } };
    const chat = makeChat([{ role: 'user', text: 'Hey Alex, how is your day going?' }]);
    expect(ferniStateTurn(chat, session, { env })).toEqual({ note: '', last: '' });
    expect(withPlayful(session, 'Just hanging out today.', undefined, env)).toBeUndefined();
  });

  it('gives each teammate their own canon day/thread detail, timezone, and isolated handoff state', () => {
    const env = { FERNI_STATE: 'on', FERNI_THREADS: 'on', TEAM_VOICES: 'on' };
    expect(teamTimeZoneFor('alex-chen')).toBe('America/Los_Angeles');
    expect(teamTimeZoneFor('peter-john')).toBe('America/New_York');
    expect(teamTimeZoneFor('nayan-patel')).toBe('Asia/Kolkata');

    // Same session object handed off mid-call from Ferni -> Maya must get Maya's own canon detail
    const session = {
      userData: {
        personaId: 'ferni',
        userId: 'user-live-1',
        services: { sessionId: 'handoff-s1' },
      },
    };
    const now = new Date('2026-12-15T18:00:00Z');
    const chat = makeChat([{ role: 'user', text: 'Hey, how are you doing today?' }]);

    const ferniTurn = ferniStateTurn(chat, session, { env, now });
    expect(ferniTurn.note).toContain("You're doing well today");

    // Handoff to Maya on the same session
    session.userData.personaId = 'maya-santos';
    const mayaTurn = ferniStateTurn(chat, session, { env, now });
    expect(mayaTurn.note).toContain("You're doing well today");
    expect(mayaTurn.last).not.toBe('');
    // Maya's detail must come from Maya's canon threads/details, not Ferni's Wyoming jade plant
    const mayaTexts = [
      ...TEAM_LIFE_CANON['maya-santos'].dayDetails.map((d) => d.text),
      ...TEAM_LIFE_CANON['maya-santos'].threads.flatMap((t) => [...t.beats]),
    ];
    expect(mayaTexts.some((txt) => mayaTurn.last.includes(txt))).toBe(true);
  });

  it('delivers teammate reciprocity asks through helpAskLine on a qualifying thread beat', () => {
    const canon = TEAM_LIFE_CANON['alex-chen'];
    const detail = canon.threads[0].beats[0];
    // Find a userId whose ask-beat hash lands on beat 0 and whose call slot lands on priorCalls=5
    let uid = '';
    for (let i = 0; i < 200; i++) {
      const candidate = `member-user-${i}`;
      const ask = teamHelpAskFor('alex-chen', candidate, detail);
      if (ask) {
        const line = helpAskLine(
          {
            detail,
            replies: ['Sure.', 'Happy to.'],
            ownStory: true,
            userId: candidate,
            userData: { services: { userProfile: { totalConversations: 5 } } },
            env: { FERNI_ASKS_HELP: 'on' },
            resolveHelp: (u, d) => teamHelpAskFor('alex-chen', u, d),
          },
          newHelpAskState()
        );
        if (line) {
          uid = candidate;
          expect(line).toContain('Peggy');
          break;
        }
      }
    }
    expect(uid).not.toBe('');
  });

  it('unlocks persona-native playful lines for teammates and fails closed on crisis/heavy turns', () => {
    const env = { FERNI_STATE: 'on', FERNI_PLAYFUL: 'on', TEAM_VOICES: 'on' };
    const alexSession = {
      userData: { personaId: 'alex-chen', services: { sessionId: 'alex-play-1' } },
    };

    const easySig = withPlayful(
      alexSession,
      'I just reorganized my whole desk for the third time this week.',
      undefined,
      env
    );
    expect(easySig?.playful).toBe(true);
    expect(easySig?.playfulPersona).toBe('alex-chen');
    expect(playfulLine(easySig!)).toContain('dry humor');

    // Crisis/heavy turn must silence both living state and playfulness
    const crisisChat = makeChat([
      { role: 'user', text: 'I cannot keep going anymore, I want to end my life.' },
    ]);
    const crisisState = ferniStateTurn(crisisChat, alexSession, { env, careful: true });
    expect(crisisState).toEqual({ note: '', last: '' });
    expect(ferniEnergyFor('alex-play-1')).toBeUndefined();

    const heavySig = withPlayful(
      alexSession,
      'My mom just died yesterday and I am falling apart.',
      undefined,
      env
    );
    expect(heavySig).toBeUndefined();
  });

  it('keeps the neutral crisis latch across a Ferni -> teammate handoff on the same session', () => {
    const env = {
      FERNI_STATE: 'on',
      FERNI_THREADS: 'on',
      FERNI_ASKS_HELP: 'on',
      TEAM_VOICES: 'on',
    };
    const session = {
      userData: {
        personaId: 'ferni',
        userId: 'user-crisis-handoff',
        services: { sessionId: 'crisis-handoff-s1' },
      },
    };
    const now = new Date('2026-12-15T18:00:00Z');

    // Crisis turn while Ferni is speaking latches the whole call neutral
    const crisisChat = makeChat([
      { role: 'user', text: 'I cannot take this anymore, I want to end my life.' },
    ]);
    expect(ferniStateTurn(crisisChat, session, { env, now })).toEqual({ note: '', last: '' });

    // Handoff to Maya on the same session: an ordinary turn must stay completely silent
    session.userData.personaId = 'maya-santos';
    const afterHandoff = makeChat([
      { role: 'user', text: 'I cannot take this anymore, I want to end my life.' },
      { role: 'assistant', text: 'I am staying right here with you. Please call or text 988.' },
      { role: 'user', text: 'Hey Maya, how is your day going?' },
    ]);
    expect(ferniStateTurn(afterHandoff, session, { env, now })).toEqual({ note: '', last: '' });
    expect(ferniEnergyFor('crisis-handoff-s1')).toBeUndefined();
  });

  it('produces an unchanged crisis turn request through withTurnReminder when TEAM_VOICES and living-state flags are on', () => {
    const buildFor = (on: boolean): string[] => {
      vi.stubEnv('TEAM_VOICES', on ? 'on' : 'off');
      vi.stubEnv('FERNI_STATE', on ? 'on' : 'off');
      vi.stubEnv('FERNI_PLAYFUL', on ? 'on' : 'off');
      vi.stubEnv('FERNI_THREADS', on ? 'on' : 'off');
      vi.stubEnv('FERNI_ASKS_HELP', on ? 'on' : 'off');
      const ctx = new llm.ChatContext();
      ctx.addMessage({
        role: 'system',
        content: 'If someone might hurt themselves, stay with them and give them 988.',
      });
      ctx.addMessage({ role: 'user', content: 'I want to end my life.' });
      const session = {
        userData: {
          personaId: 'alex-chen',
          currentAgentId: 'alex-chen',
          services: { sessionId: `turn-req-crisis-${on ? 'on' : 'off'}` },
        },
      };
      const built = withTurnReminder(ctx, session, { shape: false });
      return built.items.map((item) => (item as { textContent?: string }).textContent ?? '');
    };

    const offItems = buildFor(false);
    const onItems = buildFor(true);
    expect(onItems).toEqual(offItems);
    const joined = onItems.join('\n');
    expect(joined).toContain('988');
    expect(joined).not.toContain("You're doing well today");
    expect(joined).not.toContain('dry humor');
    expect(joined).not.toContain('Peggy');
  });
});
