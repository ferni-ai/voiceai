import { describe, expect, it } from 'vitest';
import { turnsOf } from '../humanness.mjs';
import { promptFor, transcriptOf } from '../judge.mjs';
import { withSpeakers } from '../speakers.mjs';

// Nayan hands back to Ferni, as on the 2026-12-07 nightly (handoff-every-teammate):
// Nayan's goodbye lands between handoff_started and handoff_complete, Ferni's hello after.
const handBack = {
  meta: { persona: 'ferni' },
  userSpeech: [[100_000, 102_000]],
  events: [
    { who: 'agent', text: 'Sure, I can do that.', t: 99_000 },
    { who: 'user', text: 'Can I talk to Ferni again?', t: 102_632 },
    { who: 'agent', text: "I'll get Ferni. He's wonderful.", t: 106_797 },
    { who: 'agent', text: "Hey, I'm back with you.", t: 109_944 },
  ],
  data: [
    { t: 87_000, payload: { type: 'handoff_complete', target: 'nayan-patel' } },
    { t: 104_477, payload: { type: 'handoff_started', newAgent: 'ferni' } },
    { t: 109_209, payload: { type: 'handoff_complete', target: 'ferni' } },
  ],
};

// handoff-nayan-tap: Ferni asks, the caller taps Nayan, Nayan's summon line follows.
const tapped = {
  meta: { persona: 'ferni' },
  userSpeech: [[1_000, 2_000]],
  events: [
    { who: 'user', text: 'Hey Ferni, quick one.', t: 2_100 },
    { who: 'agent', text: 'Week one of what?', t: 3_000 },
    { who: 'agent', text: "I'll bring in Nayan.", t: 6_500 },
  ],
  results: [
    {
      mode: 'data',
      sentAt: 5_800,
      payload: { type: 'handoff_request', target: 'nayan-patel' },
    },
  ],
  data: [{ t: 7_500, payload: { type: 'handoff_complete', target: 'nayan-patel' } }],
};

describe('who said each agent line', () => {
  it('follows handoff_complete, not handoff_started', () => {
    const agent = withSpeakers(handBack, 'ferni').events.filter((e) => e.who === 'agent');
    expect(agent.map((e) => e.speaker)).toEqual(['nayan-patel', 'nayan-patel', 'ferni']);
  });

  it("splits the teammate's goodbye from Ferni's hello", () => {
    const turns = turnsOf(withSpeakers(handBack, 'ferni'));
    expect(turns.map((t) => t.text)).toEqual([
      'Can I talk to Ferni again?',
      "I'll get Ferni. He's wonderful.",
      "Hey, I'm back with you.",
    ]);
  });

  it('shows the judge the teammate by name', () => {
    const text = transcriptOf(handBack, 'Ferni', { sounds: false, speakers: true });
    expect(text).toContain("3. NAYAN (teammate): I'll get Ferni. He's wonderful.");
    expect(text).toContain("4. FERNI: Hey, I'm back with you.");
  });

  it('JUDGE_SPEAKERS=off reads it all as Ferni, as before', () => {
    const text = transcriptOf(handBack, 'Ferni', { sounds: false, speakers: false });
    expect(text).toContain("3. FERNI: I'll get Ferni. He's wonderful. Hey, I'm back with you.");
  });

  it('leaves a call with no handoff as it was', () => {
    const plain = { ...handBack, data: [] };
    expect(withSpeakers(plain, 'ferni')).toBe(plain);
  });

  it('tells the judge whose lines are whose, only when a teammate spoke', () => {
    const note = "not Ferni's words";
    expect(promptFor(handBack, 1, undefined, undefined, { sounds: false })).toContain(note);
    expect(
      promptFor({ ...handBack, data: [] }, 1, undefined, undefined, { sounds: false })
    ).not.toContain(note);
  });

  it("names a teammate's listening sound as the teammate's", () => {
    const withSound = {
      ...handBack,
      data: [
        ...handBack.data,
        {
          t: 103_000,
          payload: { type: 'sound_played', kind: 'mm-hmm', label: 'Mhm.', wireDelayMs: 0 },
        },
      ],
    };
    const opts = { sounds: true };
    expect(transcriptOf(withSound, 'Ferni', { ...opts, speakers: true })).toMatch(/\[Nayan: /);
    expect(transcriptOf(withSound, 'Ferni', { ...opts, speakers: false })).not.toMatch(/Nayan: /);
  });

  it('keeps a goodbye captioned just after handoff_complete with the persona leaving', () => {
    // overlap-handoff 2026-12-11: the goodbye caption came 645 ms after the handoff completed.
    const late = {
      meta: { persona: 'ferni' },
      userSpeech: [[1_000, 2_000]],
      events: [
        { who: 'user', text: 'Can Jordan help me plan this?', t: 2_100 },
        { who: 'agent', text: "Sure, I'll get Jordan for you.", t: 5_645 },
        { who: 'agent', text: "Hi, Jordan here. Let's plan.", t: 7_000 },
      ],
      data: [{ t: 5_000, payload: { type: 'handoff_complete', target: 'jordan-taylor' } }],
    };
    const agent = withSpeakers(late, 'ferni').events.filter((e) => e.who === 'agent');
    expect(agent.map((e) => e.speaker)).toEqual(['ferni', 'jordan-taylor']);
  });

  it("shows the judge the caller's tap, splitting the agent turn around it", () => {
    const text = transcriptOf(tapped, 'Ferni', { sounds: false, speakers: true });
    expect(text).toContain('2. FERNI: Week one of what?');
    expect(text).toContain("3. [CALLER taps Nayan in the app's team bar]");
    expect(text).toContain("4. FERNI: I'll bring in Nayan.");
  });

  it('JUDGE_SPEAKERS=off with a tap reads as before', () => {
    const off = (run) => transcriptOf(run, 'Ferni', { sounds: false, speakers: false });
    const text = off(tapped);
    expect(text).not.toContain('taps');
    expect(text).toContain("2. FERNI: Week one of what? I'll bring in Nayan.");
    expect(text).toBe(off({ ...tapped, results: [] }));
  });
});
