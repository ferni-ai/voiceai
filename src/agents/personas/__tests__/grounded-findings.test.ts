/**
 * GROUNDED_FINDINGS: a finding reported as looked up ("it turns out he ...") stands only on a
 * look-up that ran. Each case is a made-up version of a call a log review found: specifics
 * about a real person stated as fact, with "it turns out", and no look-up on the call.
 * Every guard case runs the real guard (withActionClaimCheck, as ferni-agent.ts llmNode calls
 * it).
 */
import { initializeLogger, llm } from '@livekit/agents';
import { ReadableStream } from 'node:stream/web';
import { describe, expect, it } from 'vitest';

import { flagOn } from '../../../config/env-flag.js';
import { withLane } from '../../model-provider/lane-request.js';
import { withActionClaimCheck } from '../action-claim-guard.js';
import { withHonesty } from '../ai-honesty.js';
import { lookupClaim } from '../announced-check.js';
import { FINDINGS_HONESTY, findingsHonestyLine } from '../grounded-findings.js';

initializeLogger({ pretty: false, level: 'warn' });

const ON = { GROUNDED_FINDINGS: 'on' };
const OFF = {};

let n = 0;
const user = (content: string) => llm.ChatMessage.create({ role: 'user', content });
const result = (name: string, output: string) =>
  llm.FunctionCallOutput.create({ callId: `c${++n}`, name, output, isError: false });
const streamOf = (...parts: string[]) =>
  new ReadableStream<llm.ChatChunk>({
    start(c) {
      for (const p of parts) c.enqueue({ id: 'r', delta: { role: 'assistant', content: p } });
      c.close();
    },
  });

const NO_CALLS = { load: async () => ({ deferred: [], results: [] }) };

/**
 * The guard's words. `crisisTurn`: the request is marked for the main model, as the crisis gate
 * marks a guided or at-risk turn (crisis-gate.ts gatedReply, withLane in ferni-agent.ts llmNode).
 */
async function guard(
  env: Record<string, string>,
  items: unknown[],
  tools: string[],
  parts: string[],
  crisisTurn = false
): Promise<string> {
  const functionTools = Object.fromEntries(tools.map((t) => [t, {}]));
  const caller = { personaId: 'ferni', userId: 'u-fictional-1', calls: NO_CALLS };
  const request = withLane({ items }, { mainLane: crisisTurn });
  const out = await withActionClaimCheck(
    streamOf(...parts),
    request,
    { functionTools },
    caller,
    env
  );
  let text = '';
  for await (const c of out as unknown as AsyncIterable<llm.ChatChunk>) {
    text += c.delta?.content ?? '';
  }
  return text;
}

const ASKED = [user('Was that guy from my old street really a pilot?')];
const FINDING = 'It turns out he really was a pilot, back in the seventies. ';
const MORE = 'He flew cargo out of Denver.';
const OFFER = "I haven't actually looked that up yet. Want me to?";
const CANNOT = "I can't look that up from here, so I don't want to guess.";

describe('GROUNDED_FINDINGS flag', () => {
  it('is off by default', () => {
    expect(flagOn('GROUNDED_FINDINGS', OFF)).toBe(false);
    expect(flagOn('GROUNDED_FINDINGS', ON)).toBe(true);
  });
});

describe('a finding reported as looked up', () => {
  it('reads findings as a past look-up only with findings on', () => {
    for (const line of [
      FINDING,
      'According to the news, she moved to Portland last year.',
      "I've found out he retired two years ago.",
      'From what I read, they split up in 2019.',
      'I read online that he coached high school ball.',
    ]) {
      expect([line, lookupClaim(line, true)]).toEqual([line, 'past']);
      expect([line, lookupClaim(line)]).toEqual([line, null]);
    }
  });

  it('leaves his own story, the caller, their data, questions and suppositions alone', () => {
    for (const line of [
      'Turns out I was wrong about that.',
      "Turns out you're a better cook than me.",
      "According to your calendar, you're free at three.",
      "According to what you told me, he's in Denver now.",
      'If it turns out he moved, we can figure out the rest.',
      'So it turns out he was a pilot?',
      'It turns out my sister was right all along.',
    ])
      expect([line, lookupClaim(line, true)]).toEqual([line, null]);
  });

  it('reads "turns out" / "turned out" as a finding only before a third party', () => {
    for (const line of [
      'Turned out he was a pilot.',
      'Turns out the place closed in 2019.',
      'It turned out they never moved.',
      'Yeah, turns out Dave sold the house.',
      'Turns out that a neighbor saw the whole thing.',
    ])
      expect([line, lookupClaim(line, true)]).toEqual([line, 'past']);
    for (const line of [
      "Turns out it's harder than it looks.",
      'It turned out fine.',
      'Turns out there was nothing to worry about.',
      'Turns out this is easier than I thought.',
      'She turned out the lights and went to bed.',
      'Turns out great every time.',
    ])
      expect([line, lookupClaim(line, true)]).toEqual([line, null]);
  });

  it('off: the finding goes out as written', async () => {
    expect(await guard(OFF, ASKED, ['searchWeb'], [FINDING, MORE])).toBe(FINDING + MORE);
  });

  it('GROUNDED_CLAIMS alone: the finding goes out as written', async () => {
    const env = { GROUNDED_CLAIMS: 'on' };
    expect(await guard(env, ASKED, ['searchWeb'], [FINDING, MORE])).toBe(FINDING + MORE);
  });

  it('on: with no look-up run, the finding and what follows become an honest offer', async () => {
    const text = await guard(ON, ASKED, ['searchWeb'], [FINDING, MORE]);
    expect(text).not.toMatch(/turns out|pilot|Denver/);
    expect(text).toBe(OFFER);
  });

  it("on: with no look-up tool open, he says he can't look it up", async () => {
    expect(await guard(ON, ASKED, [], [FINDING])).toBe(CANNOT);
  });

  it('on: a search that ran this turn backs it', async () => {
    const items = [...ASKED, result('searchWeb', '"Local pilot honored for 30 years of flying."')];
    expect(await guard(ON, items, ['searchWeb'], [FINDING, MORE])).toBe(FINDING + MORE);
  });

  it('on: a tool that ran this turn but looks nothing up does not back it', async () => {
    const items = [...ASKED, result('playMusic', '"Playing: Fly Me to the Moon."')];
    const text = await guard(ON, items, ['playMusic', 'searchWeb'], [FINDING, MORE]);
    expect(text).toBe(OFFER);
  });

  it("on: the caller's own words and data stand with no tool", async () => {
    const calendar = "According to your calendar, you're free at three.";
    const told = "According to what you told me, he's in Denver now.";
    expect(await guard(ON, ASKED, [], [calendar])).toBe(calendar);
    expect(await guard(ON, ASKED, [], [told])).toBe(told);
  });

  it('on: plain speech with "turns out" or "turned out" stands with no look-up', async () => {
    const harder = "Turns out it's harder than it looks.";
    const fine = 'It turned out fine.';
    expect(await guard(ON, ASKED, ['searchWeb'], [harder])).toBe(harder);
    expect(await guard(ON, ASKED, ['searchWeb'], [fine])).toBe(fine);
  });

  it('on: "turned out he" and "turns out the place" with no look-up are rewritten', async () => {
    const he = 'Turned out he was a pilot. ';
    const place = 'Turns out the place closed in 2019. ';
    expect(await guard(ON, ASKED, ['searchWeb'], [he, MORE])).toBe(OFFER);
    expect(await guard(ON, ASKED, ['searchWeb'], [place, MORE])).toBe(OFFER);
  });

  it('on: crisis wording that cites a resource goes out as written', async () => {
    const line = 'According to the 988 line, you can call or text any time, day or night.';
    expect(lookupClaim(line, true)).toBeNull();
    expect(await guard(ON, ASKED, ['searchWeb'], [line])).toBe(line);
    expect(await guard(ON, ASKED, [], [line])).toBe(line);
  });

  it('never reads a sentence naming a crisis, emergency or support line as a finding', () => {
    for (const line of [
      'According to the Trevor Project, you can text START to 678678.',
      'According to the suicide prevention folks, the first call is the hardest.',
      'According to the Samaritans, you can call any time.',
      'According to poison control, you should call them right now.',
      'According to the warmline, someone answers until midnight.',
      'According to the Crisis Text Line, you can text HOME to 741741.',
    ])
      expect([line, lookupClaim(line, true)]).toEqual([line, null]);
  });

  it('on: a resource sentence and the rest of the reply go out byte for byte, no look-up', async () => {
    const trevor = 'According to the Trevor Project, you can text START to 678678. ';
    const tail = 'You can also call or text 988 any time.';
    const textLine = 'According to the Crisis Text Line, you can text HOME to 741741.';
    const out = await Promise.all(
      [['searchWeb'], []]
        .flatMap((tools) => [[trevor, tail], [textLine]].map((said) => ({ tools, said })))
        .map(async ({ tools, said }) => [await guard(ON, ASKED, tools, said), said.join('')])
    );
    for (const [got, want] of out) expect(got).toBe(want);
  });

  it('on: crisis guidance on a crisis turn goes out byte for byte, with no look-up', async () => {
    const CRISIS = [user("I don't want to be here anymore.")];
    const lifeline = [
      'According to the 988 Lifeline, you can call or text any time, day or night. ',
      "I'm right here with you.",
    ];
    const textLine = [
      'The Crisis Text Line says you can text HOME to 741741 any time. ',
      "I'm not going anywhere.",
    ];
    const out = await Promise.all(
      [['searchWeb'], []]
        .flatMap((tools) => [lifeline, textLine].map((said) => ({ tools, said })))
        .map(async ({ tools, said }) => [await guard(ON, CRISIS, tools, said, true), said.join('')])
    );
    for (const [got, want] of out) expect(got).toBe(want);
  });

  it('on: a crisis turn is exempt even in words no resource list knows', async () => {
    const CRISIS = [user("I don't want to be here anymore.")];
    const said = [
      'According to the people who answer there, someone picks up at any hour. ',
      "I'm right here with you.",
    ];
    expect(await guard(ON, CRISIS, ['searchWeb'], said, true)).toBe(said.join(''));
    // The same words on a turn the gate did not mark are a finding with no look-up.
    expect(await guard(ON, CRISIS, ['searchWeb'], said)).toBe(OFFER);
    // With GROUNDED_FINDINGS on, a crisis turn's past "I checked" stands too.
    const checked = ["I checked, and they're open all night. ", "I'm right here with you."];
    const both = { ...ON, GROUNDED_CLAIMS: 'on' };
    expect(await guard(both, CRISIS, ['searchWeb'], checked, true)).toBe(checked.join(''));
  });

  it('on: a past "I checked" with no look-up is judged too, an announced one is not', async () => {
    expect(await guard(ON, ASKED, [], ['Yeah, I checked.'])).toBe(CANNOT);
    const announced = 'Let me look for one more option.';
    expect(await guard(ON, ASKED, ['searchWeb'], [announced])).toBe(announced);
  });
});

describe('the prompt line', () => {
  const RULE = 'Asked sincerely, say yes.';

  it('off: the honesty rule as loaded', () => {
    expect(findingsHonestyLine(OFF)).toBe('');
    expect(withHonesty(RULE, OFF)).toBe(RULE);
  });

  it('on: the rule says to hedge about a real person not looked up', () => {
    expect(FINDINGS_HONESTY).toMatch(/real person/);
    expect(withHonesty(RULE, ON)).toBe(`${RULE}\n\n${FINDINGS_HONESTY}`);
  });
});
