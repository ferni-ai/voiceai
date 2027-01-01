/**
 * SELF_STORY_PAST_NARRATION (#3846): which of Ferni's own lines count as a story he told about
 * himself (told-this-call.ts selfStories). With the flag off the reading is main's SELF_STORY,
 * byte for byte.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tellsOwnStory } from '../self-story.js';
import { toldThisCall } from '../told-this-call.js';

const stories = (line: string): number =>
  toldThisCall([
    { speaker: 'user', text: 'Hey, how is it going.' },
    { speaker: 'ferni', text: line },
  ]).selfStories;

/** Lines that are his own stories with the flag on. */
const HIS_STORIES = [
  'I used to walk down to the river every morning.',
  'Back when I was teaching, the kids called me Mr. F.',
  'My grandmother used to make bread on Sundays.',
  'My buddy and I drove out to Wyoming.',
  'One time I got lost in Osaka for a whole day.',
  'Years ago I worked a night shift at a bakery.',
  "I'll never forget the first time I saw the ocean.",
  'Oh man, so I once locked myself out in the snow.',
  'We had this old dog named Biscuit.',
  'My dad taught me to fish off the dock.',
  'I remember the summer the lake froze early.',
  'When I was a kid, I collected bottle caps.',
  'There was this little diner near my old place.',
  'Tanaka-san once told me the trick is patience.',
  'Last spring I tried to grow tomatoes and failed.',
  'I had a neighbor who whistled every single morning.',
  'Funny thing, I once sang at a wedding by accident.',
  'My sister and I used to race to the mailbox.',
  'This one winter, the pipes froze and I slept in my coat.',
  'Honestly? I once spent a whole weekend fixing a radio.',
  "I've never forgotten the first time I saw snow.",
  'I remember you could smell the bakery from my old street.',
  'I remember you know the summer the lake froze.',
  'Years ago if I remember right I worked at a bakery.',
  'When I was thinking about leaving my old job I spent a year in Lisbon.',
  '‘Cause I used to walk to my mom’s house.',
  "'Cause I used to love the kids' songs.",
  'One time, I got lost in Osaka.',
  'Years ago, I worked at a bakery.',
  'Last winter, my dad and I fixed the roof.',
  'Last winter my dad was sick for a month.',
  'One time we drove all the way to the coast.',
  'Years ago I was a cook in a diner.',
  'Years ago we used to camp by the lake.',
  // An irregular past or a perfect form after the subject.
  'Years ago, I taught kids to swim.',
  'Last winter I broke my arm.',
  'One time my dad gave me a knife.',
  'Years ago we froze in a tent.',
  'One time I spoke at a funeral.',
  'One time we sold lemonade on the corner.',
  "One time I'd driven all night.",
  "Years ago I'd never seen snow.",
  "One time we'd gone camping.",
  "One time I'd been working all night.",
  "Years ago I'd loved that diner.",
  "Years ago I'd been sick for a month.",
  "Last winter we'd been snowed in for days.",
  // "Since" right before the marker is what the check reads: here "that" sits between them.
  'Ever since that one time I got lost in Osaka, I carry a map.',
];

/** Lines that are not his stories with the flag on. */
const NOT_HIS = [
  "I think that's a really good plan.",
  "I'd love to hear how it went.",
  'I remember you said your interview was Tuesday.',
  'How did the move go?',
  'You told me once you hate mornings.',
  "I'm glad you called.",
  'That reminds me of what you said about your brother.',
  'Back in a second, let me think about that.',
  'Where did you grow up?',
  'When I was asking about your week, what came to mind?',
  'I spent a minute thinking about what you said.',
  "I've never been to Japan.",
  "If I ever get to Wyoming, I'll send you a postcard.",
  'You said "I used to love running" so do you miss it?',
  'If I lived closer, I would come help you move.',
  "Your mom said 'back when I was your age' and you laughed.",
  'Years ago, you said, you lived in Ohio.',
  'I remember you were nervous about Tuesday.',
  'When I was thinking about your trip, I got curious.',
  'Years ago, I think you lived in Ohio.',
  'I think years ago you lived in Ohio.',
  'One time, I bet you were nervous.',
  'Last winter you moved, I think.',
  'I wonder if years ago you knew.',
  'One time you went to Osaka, I heard.',
  'Years ago, my guess is you were busy.',
  "Years ago, we'd never have talked like this.",
  'Last winter, I hope you stayed warm.',
  'Years ago, I remember you said, you lived in Ohio.',
  'Years ago, you told me I was shy.',
  // Report and thought verbs are not a story, in the past or the perfect.
  'Years ago, I thought you lived in Ohio.',
  'One time, I knew you were nervous.',
  'Years ago, I said you would.',
  'Last winter, I felt you were sad.',
  'One time I heard you sing.',
  "One time I'd say you were right.",
  "One time I'd come along.",
  "One time I'd need a map.",
  "Years ago I'd known you.",
  "One time I'd heard that.",
  "Last winter I'd told you.",
  "Last winter I've been wondering about you.",
  "Years ago I'd been thinking you lived in Ohio.",
  "One time I'd been told you were sick.",
  "Years ago I've decided to quit.",
  "One time I'd realized you were right.",
  "Last winter I've noticed you were tired.",
  "I'd been hoping to see you since last winter.",
  // The present perfect is about now, not a story, even beside a time marker.
  "Years ago I've been to Osaka.",
  "I've missed you since last winter.",
  "We've talked a lot since last winter.",
  "I've had a cold since last winter.",
  "I've been here for you since last winter.",
  "One time, I've been told, you sang.",
  // "Since last winter" says how long, not when: not a story, in the past perfect or the past.
  "I'd been worried about you since last winter.",
  "I'd been here for you since last winter.",
  'I was worried about you since last winter.',
  "I'd been nervous about you ever since one time you fell.",
  "I'd been a fan of yours since years ago.",
  // A known cost of the check: a real story told with "ever since one time" no longer counts.
  'Ever since one time I got lost in Osaka, I carry a map.',
];

describe('with SELF_STORY_PAST_NARRATION on', () => {
  beforeEach(() => vi.stubEnv('SELF_STORY_PAST_NARRATION', 'on'));
  afterEach(() => vi.unstubAllEnvs());

  it.each(HIS_STORIES)('his own story counts: %s', (line) => {
    expect(stories(line)).toBe(1);
  });

  it('reads each clause, so a caller clause does not hide his story', () => {
    expect(stories('Like you said, I once drove all night to see the ocean.')).toBe(1);
  });

  it.each(NOT_HIS)('not a story of his: %s', (line) => {
    expect(stories(line)).toBe(0);
  });
});

describe('with SELF_STORY_PAST_NARRATION off', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ['unset', undefined],
    ['off', 'off'],
  ])("keeps main's reading when %s", (_, value) => {
    if (value) vi.stubEnv('SELF_STORY_PAST_NARRATION', value);
    expect(stories('I remember you said your interview was Tuesday.')).toBe(1);
    expect(stories('One time I got lost in Osaka for a whole day.')).toBe(0);
  });
});

/** Main's SELF_STORY (told-this-call.ts before #3846), copied as it was. */
const MAIN_SELF_STORY =
  /\b(I remember|I used to|when I was|back when|back in|my old|taught me|reminds me of|I grew up|I lived|I spent|there was this|after [\w-]+ (passed|died))\b/i;

describe("flag off is main's SELF_STORY", () => {
  it('reads every line above exactly as main did', () => {
    const PROBE_LINES = [...HIS_STORIES, ...NOT_HIS];
    expect(PROBE_LINES).toHaveLength(108);
    for (const env of [{}, { SELF_STORY_PAST_NARRATION: 'off' }]) {
      const got = PROBE_LINES.map((line) => tellsOwnStory(line, env));
      expect(got).toEqual(PROBE_LINES.map((line) => MAIN_SELF_STORY.test(line)));
    }
    // The control: with the flag on some of these lines read differently.
    const on = PROBE_LINES.filter(
      (line) =>
        tellsOwnStory(line, { SELF_STORY_PAST_NARRATION: 'on' }) !== MAIN_SELF_STORY.test(line)
    );
    expect(on.length).toBeGreaterThan(0);
  });
});
