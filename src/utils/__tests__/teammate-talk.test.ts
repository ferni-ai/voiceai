/**
 * Talk to a teammate is not the caller's life; talk about someone they know who shares
 * a teammate's name is. Synthetic lines in the prod shape of 2026-10-13.
 */
import { describe, expect, it, vi } from 'vitest';
import { DISPLAY_NAMES } from '../../personas/persona-ids.js';
import { TEAM_MEMBERS } from '../../services/team-unlocks.js';
import { HEARD_AS as HANDOFF_SPELLINGS } from '../../tools/handoff/teammate-names.js';
import {
  HEARD_AS,
  TEAM_FIRST_NAMES,
  asksForTeammate,
  callerOwnWords,
  isTeammateTalk,
  lifeMoments,
  onlyTeammateTalk,
  teammatesOnCall,
} from '../teammate-talk.js';

describe('isTeammateTalk', () => {
  it("knows a stored moment or thread about going to a teammate, the model's wording too", () => {
    for (const text of [
      'Made a decision to "I\'m going to talk to Jordan"',
      'Made a decision to talk to Jordan',
      'Did you ever talk to Jordan about those plans?',
      'Ask if they talked to Jordan about the plans',
      'Expressed concern about "Hey Jordan, can you help me do some planning"',
      'expressed concern about "hey jordan can you help me do some planning"',
      'Made a decision to "I\'m going to talk to Jordan about planning this weekend"',
      'User decided to talk to Jordan about their plans',
      'Made a decision to talk to Jordan about the trip',
      'Wants Jordan to help plan the party',
      'Ask how the planning with Jordan went',
      'Follow up on their conversation with Jordan',
    ]) {
      expect(isTeammateTalk(text), text).toBe(true);
    }
  });

  it('keeps a moment about their life, or about someone they know with that name', () => {
    for (const text of [
      'Made a decision to "I\'m going to quit my job"',
      'Opened up about "My friend Jordan is moving away and I feel lost"',
      'Ask how the talk with their sister Maya went',
      'Expressed concern about "Hey Jordan, my mom is in the hospital"',
      'Celebrated "I asked Alex out and she said yes"',
      "Follow up on Jordan's wedding",
      'Ask how Jordan, their brother, is doing',
    ]) {
      expect(isTeammateTalk(text), text).toBe(false);
    }
  });

  it('is never teammate talk when life news is anywhere in it', () => {
    for (const news of [
      'my mom had a stroke',
      'my wife left me',
      'my brother relapsed',
      'she was abused as a kid',
      'we lost an embryo in IVF',
      'she had a miscarriage',
      'the breakup is hard',
      'I lost my job',
      'I had a panic attack',
      "I've been depressed",
      "I'm struggling",
      'my dad is losing his job',
      'my sister is losing her job',
    ]) {
      const text = `Decided to talk to Jordan. ${news}`;
      expect(isTeammateTalk(text), text).toBe(false);
    }
  });

  it('filters moments only when read: the stored list is left as it was', () => {
    const stored = [{ summary: 'Made a decision to talk to Jordan' }, { summary: 'Quit the job' }];
    expect(lifeMoments(stored), 'flag off: as on main').toEqual(stored);
    vi.stubEnv('TEAMMATE_TALK_FILTER', 'on');
    expect(lifeMoments(stored)).toEqual([{ summary: 'Quit the job' }]);
    vi.unstubAllEnvs();
    expect(stored).toHaveLength(2);
  });
});

describe('the roster', () => {
  it('is the team in persona-ids, with the spellings the handoff tools use', () => {
    const team = [
      'ferni',
      'peter-john',
      'alex-chen',
      'maya-santos',
      'jordan-taylor',
      'nayan-patel',
    ];
    expect([...TEAM_FIRST_NAMES]).toEqual(
      team.map((id) => DISPLAY_NAMES[id as keyof typeof DISPLAY_NAMES].toLowerCase())
    );
    expect(HANDOFF_SPELLINGS).toEqual(HEARD_AS);
    const ids = new Set(TEAM_MEMBERS.map((m) => m.memberId as string));
    for (const id of Object.values(HEARD_AS)) expect(ids.has(id), id).toBe(true);
  });
});

describe('teammatesOnCall', () => {
  const on = (role: string, content: string) => [...teammatesOnCall([{ role, content }])];

  it('hears a teammate speaking as themself', () => {
    expect(on('assistant', "Hi, I'm Jordan. What are we planning?")).toEqual(['jordan']);
    expect(on('assistant', 'Peter here, what can I do?')).toEqual(['peter']);
  });

  it("never takes presence from the caller's own line, a name and a comma included", () => {
    expect(on('user', 'Maya, my sister, had a baby girl yesterday')).toEqual([]);
    expect(on('user', 'hey jorden can you help')).toEqual([]);
    expect(on('user', "I'm Jordan")).toEqual([]);
  });

  it('does not take a name said about someone for a teammate on the call', () => {
    expect(on('assistant', "It's Maya's birthday soon, right?")).toEqual([]);
    expect(on('user', 'Jordan got a new job')).toEqual([]);
    expect(on('assistant', 'Jordan would know more about that.')).toEqual([]);
  });
});

describe('asksForTeammate', () => {
  it('hears a live ask for a teammate, or a teammate named to them', () => {
    for (const line of [
      'can I talk to Alex',
      'put me through to Maya',
      'is Peter around?',
      'hey Jordan, can you help me plan my week',
      'hey jordan can you help me plan my week',
      'nayan please',
      'Nayan?',
      'can i talk to jorden real quick',
      'go back to Ferni',
      'that was great, thanks Maya',
      'I got laid off, can I talk to Peter',
      'Maya, I had a rough day',
      "I'm fine. Jordan, can you help me plan",
      'can you get Maya to help me with my calendar',
      'can you get Maya again',
    ])
      expect(asksForTeammate(line), line).toBe(true);
  });

  it('leaves picking someone up after school or at a time as their own plans', () => {
    for (const line of ['get Maya after school', 'get Maya at 3', 'grab Maya after school'])
      expect(asksForTeammate(line), line).toBe(false);
  });

  it('leaves picking someone up after an activity as their own plans', () => {
    for (const line of ['get Maya after practice', 'grab Maya after soccer'])
      expect(asksForTeammate(line), line).toBe(false);
  });

  it('leaves picking someone up at a clock time as their own plans', () => {
    for (const line of ['get Maya at noon', 'get Maya at 10', 'get Maya at 3pm'])
      expect(asksForTeammate(line), line).toBe(false);
  });

  it('leaves picking someone up at a place as their own plans', () => {
    for (const line of ['get Maya at the station', 'I need to get Maya at the bus stop'])
      expect(asksForTeammate(line), line).toBe(false);
  });

  it('still hears an ask to bring a teammate in after something', () => {
    for (const line of [
      'can you get Maya after this call',
      'get Maya after we finish',
      'can you get Maya after I hang up',
      "get Maya after we're done here",
      'can you get Maya after this',
      'could you get Maya after lunch',
      'grab Maya after this call',
      'get me Maya after this call',
    ])
      expect(asksForTeammate(line), line).toBe(true);
  });

  it('still hears an ask to bring a teammate in at some point in the call', () => {
    for (const line of [
      'can you get Maya at some point',
      'get Maya at the end of the call',
      'can you get Maya at the start of next call',
      'get Maya at some point',
      'can you get Maya at the end of the call',
      'get Maya at the start',
    ])
      expect(asksForTeammate(line), line).toBe(true);
  });

  it('keeps "get Maya after schoolwork" an ask: only the whole activity word is a pickup', () => {
    expect(asksForTeammate('get Maya after schoolwork')).toBe(true);
  });

  it('reads "can you get Maya after school" as picking up a child, not an ask', () => {
    expect(asksForTeammate('can you get Maya after school')).toBe(false);
  });

  it('keeps "can you get Maya after work" an ask: it could be either, so it stays with the handoff', () => {
    expect(asksForTeammate('can you get Maya after work')).toBe(true);
  });

  it('leaves picking someone up at a time said in words as their own plans', () => {
    for (const line of [
      'get Maya at three',
      'get Maya at three thirty',
      'get Maya at half past six',
      'get Maya at quarter to five',
      "get Maya at six o'clock",
      'get Maya at six o’clock',
      'get Maya at five forty-five',
    ])
      expect(asksForTeammate(line), line).toBe(false);
  });

  it('leaves picking someone up after their own activity as their own plans', () => {
    for (const line of [
      'get Maya after her practice',
      'get Maya after ballet',
      'get Maya after swim practice',
      'get Maya after his piano lesson',
      'grab Maya after band',
      'get Maya after swimming',
      'get Maya after her lessons',
    ])
      expect(asksForTeammate(line), line).toBe(false);
  });

  it('keeps "at one point" an ask: "one" there is not a time', () => {
    expect(asksForTeammate('get Maya at one point')).toBe(true);
  });

  it('hears a time then something to do on the call as an ask', () => {
    for (const line of [
      'get Maya at 3 to look at my budget',
      'get Maya at 3 to weigh in',
      'get Maya at 3 so she can help',
      'get Maya at 3 to walk me through it',
      'get Maya at three to help',
      'get Maya at half past six to help',
    ])
      expect(asksForTeammate(line), line).toBe(true);
  });

  it('hears it the same when the time has "pm", "o\'clock" or minutes on it', () => {
    for (const line of [
      'get Maya at 3:30 to help',
      'get Maya at 3 pm to help',
      'get Maya at 3pm to help',
      'get Maya at 3:30 to join us',
      'get Maya at three thirty to help',
      'get Maya at three fifteen to help',
      'get Maya at five forty-five to help',
      "get Maya at six o'clock to help",
      'get Maya at six oclock to help',
      'get Maya at 3 p.m to help',
    ])
      expect(asksForTeammate(line), line).toBe(true);
  });

  it('hears any minute word, "<minutes> to <hour>" or a part of the day before "to help" as an ask', () => {
    for (const line of [
      'get Maya at six twenty to help',
      'get Maya at three thirty-five to help',
      'get Maya at five fifty to help',
      'get Maya at three oh five to help',
      'get Maya at ten to five to help',
      'get Maya at three in the afternoon to help',
      'get Maya at three tomorrow to help',
      'get Maya at six tonight to help',
      'get Maya at 3 tomorrow to help',
      'get Maya at noon to help',
      'get Maya at seven am to help',
      'get Maya at six o’clock to help',
      'get Maya at six thirty pm to help',
      'get Maya at eleven to help',
    ])
      expect(asksForTeammate(line), line).toBe(true);
  });

  it('leaves the same times without anything to do on the call as their own plans', () => {
    for (const line of [
      'get Maya at six twenty',
      'get Maya at three thirty-five',
      'get Maya at five fifty',
      'get Maya at three oh five',
      'get Maya at ten to five',
      'get Maya at three in the afternoon',
      'get Maya at three tomorrow',
      'get Maya at six tonight',
      'get Maya at eleven',
      'get Maya at noon',
      'get Maya at seven am',
      'get Maya at ten to five to pick up her brother',
    ])
      expect(asksForTeammate(line), line).toBe(false);
  });

  it('hears digit minutes or a dotted "p.m." before "to help" as an ask', () => {
    for (const line of [
      'get Maya at three 30 to help',
      'get Maya at six 20 so she can help',
      'get Maya at 8 30 to help',
      'get Maya at 8.30 to help',
      'get Maya at 18 30 to help',
      'get Maya at 8 30 pm to help',
      'get Maya at 8:30 p.m. to help',
      'get Maya at 7 a.m. so she can help',
      'can you grab Maya at 8 p.m. to look at my budget',
      'get Maya at 8:30ish to help',
    ])
      expect(asksForTeammate(line), line).toBe(true);
  });

  it('leaves digit minutes or a dotted "p.m." without anything to do on the call as their own plans', () => {
    for (const line of [
      'get Maya at three 30',
      'get Maya at 8 30',
      'get Maya at 8.30',
      'get Maya at 18 30',
      'get Maya at 8:30 p.m.',
      'get Maya at 8:30 p.m. to pick up her brother',
      'get Maya at 7 a.m. so she can go to her lesson',
      "Maya's dad can get Maya at 8 p.m. to help out",
      "I'm meeting Maya at 8 p.m. to help her pack",
    ])
      expect(asksForTeammate(line), line).toBe(false);
  });

  it('keeps none of the words of a timed ask that hands off, however it is split', () => {
    for (const line of [
      'get Maya at 8:30 p.m. to help',
      'get Maya at 3 p.m., to help',
      'get Maya at 8:30 p.m., to help',
      "I'll get Maya at 8 p.m. to help me plan",
      'can you grab Maya at 7 a.m. so she can help',
      'get Maya at six 20. To help me',
      "I'm going to get Maya at quarter to 9, to look at my budget",
    ]) {
      expect(asksForTeammate(line), line).toBe(true);
      expect(onlyTeammateTalk(line), line).toBe(true);
      expect(isTeammateTalk(line), line).toBe(true);
      expect(callerOwnWords(line), line).toBe('');
    }
  });

  it('keeps the words of a timed line with life news, someone they know, or no ask', () => {
    for (const line of [
      'I got laid off, get Maya at 8 p.m. to help',
      'my mom died, get Maya at six 20. To help me',
      "Maya's dad can get Maya at 8 p.m. to help out",
      "I'm meeting Maya at 8 p.m. to help her pack",
      'get Maya at 8:30 p.m.',
    ]) {
      expect(onlyTeammateTalk(line), line).toBe(false);
      expect(isTeammateTalk(line), line).toBe(false);
      expect(callerOwnWords(line), line).toBe(line);
    }
  });

  it('leaves "ish" or a bare colon after a digit time as their own plans', () => {
    for (const line of [
      'get Maya at 8:30ish',
      'grab Maya at 8:30ish',
      'get Maya at 8:30ish to pick up her brother',
      'get Maya at 8:30ish, to the dentist',
      'get Maya at 8:',
      'get Maya at 12:',
    ])
      expect(asksForTeammate(line), line).toBe(false);
  });

  it('hears a sentence break between the time and something to do on the call as an ask', () => {
    for (const line of [
      'get Maya at six 20. To help me',
      'get Maya at half past 8. to help',
      'get Maya at quarter to 9, to look at my budget',
      'can you grab Maya at ten to 5; so she can help',
    ])
      expect(asksForTeammate(line), line).toBe(true);
  });

  it('leaves a sentence break before an errand as their own plans', () => {
    for (const line of [
      'get Maya at six 20. To pick up her brother',
      'get Maya at quarter to 9, to pick up her brother',
      'get Maya at ten to 5; so she can rest',
    ])
      expect(asksForTeammate(line), line).toBe(false);
  });

  it('leaves a time then an errand as their own plans', () => {
    for (const line of [
      'get Maya at 3 to pick up her brother',
      'get Maya at 3:30 to pick up her brother',
      'get Maya at three to pick up her brother',
      'get Maya at 3 to take her to soccer',
      'get Maya at 3 to go to the dentist',
      'get Maya at 3 to walk the dog',
      'get Maya at 3 so she can go to her lesson',
    ])
      expect(asksForTeammate(line), line).toBe(false);
  });

  it('leaves Ferni named to himself, and someone in their life who shares a name', () => {
    for (const line of [
      'hey Ferni, long day',
      'Ferni, I finally finished the painting',
      'my friend Alex is visiting',
      'I talked to Maya yesterday',
      "Jordan's wedding was lovely",
      'Peter told me he is moving',
      "it's been a long day",
      '',
    ])
      expect(asksForTeammate(line), line).toBe(false);
  });
});

describe('callerOwnWords', () => {
  it('keeps picking someone up as their own words, not teammate talk', () => {
    const line = 'I have to get Maya from daycare';
    expect(callerOwnWords(line)).toBe(line);
  });

  it('keeps picking someone up at a time as their own words', () => {
    const line = 'I have to get Maya at 3';
    expect(callerOwnWords(line)).toBe(line);
  });

  it('keeps picking someone up at a time said in words, or after an activity, as their own words', () => {
    for (const line of ['I have to get Maya at three', 'I have to get Maya after ballet'])
      expect(callerOwnWords(line), line).toBe(line);
  });
});
