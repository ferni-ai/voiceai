import { describe, expect, it } from 'vitest';
import { callerThanked, THANKS_TAKEN_LINE } from '../thanks-taken.js';
import { extrasFor, regexSignals } from '../turn-extras.js';

// The line from rt-1114-thanks-so-much that got the next cat joke on 2 of 2 dev calls (#3877).
const SINCERE = "Thanks. Really. Thank you. You're a good listener.";

/** extrasFor on a share, with a fixed draw so only the env differs between runs. */
function extras(text: string, env: Record<string, string | undefined>, crisisRisk = false) {
  const signals = { ...regexSignals(text, 'share'), crisisRisk };
  return extrasFor(text, 'share', 'answer', false, () => 0.99, env, signals);
}

describe('callerThanked', () => {
  it('hears a mid-call thank-you or kind word', () => {
    for (const t of [
      SINCERE,
      "Sorry. Thank you for letting me tell you this. I know it's silly.",
      'Thanks, that helps.',
      'I really appreciate it.',
      "You're the best.",
      'you are such a good friend',
    ]) {
      expect(callerThanked(t), t).toBe(true);
    }
  });

  it('leaves out goodbyes, declines and look-alike words', () => {
    for (const t of [
      'Thanks, bye!',
      'Okay thanks, talk soon.',
      'thank you, goodnight',
      'No thanks, I already ate.',
      'no thank you',
      'Thanks but no thanks.',
      'Thanksgiving was a whole thing this year.',
      'She thanked me for the leaf.',
      'my roommate keeps eating my yogurt',
    ]) {
      expect(callerThanked(t), t).toBe(false);
    }
  });

  it('leaves out "thanks to" a cause, but not "thanks to you"', () => {
    expect(callerThanked('thanks to my boss i got fired')).toBe(false);
    expect(callerThanked('thanks to the storm we lost power all week')).toBe(false);
    expect(callerThanked('Thanks to you I finally slept last night.')).toBe(true);
  });

  it('leaves out a sarcastic thanks, but not a sincere thanks a lot', () => {
    expect(callerThanked('thanks for nothing')).toBe(false);
    expect(callerThanked('gee, thanks')).toBe(false);
    expect(callerThanked('gee, thanks a lot for reminding me')).toBe(false);
    expect(callerThanked("thanks a lot, now it's broken")).toBe(false);
    expect(callerThanked('thanks a lot for ruining my day')).toBe(false);
    expect(callerThanked('well thanks a lot for nothing')).toBe(false);
    expect(callerThanked("yeah thanks a ton, now i'm late")).toBe(false);
    expect(callerThanked('Thanks a lot for listening to all that.')).toBe(true);
    expect(callerThanked('Thanks a ton, that really helped.')).toBe(true);
    expect(callerThanked('Thanks a million for staying on with me.')).toBe(true);
  });

  it('reads sarcasm from its shape after any thanks, but keeps the sincere look-alikes', () => {
    for (const t of [
      'oh great, thanks a million',
      'thanks for absolutely nothing',
      'thanks so much for wasting my whole afternoon',
      "great, thanks, now the car won't start",
      'thanks, now the wifi stopped working',
      'wow thanks a lot, now i have to start over',
      'thanks a lot, now we have to wait another week',
    ]) {
      expect(callerThanked(t), t).toBe(false);
    }
    for (const t of [
      'Great, thanks, that helps.',
      'wow, thanks!',
      'thanks for not wasting my time',
      'thank you for reminding me to breathe',
      "thanks, now I don't feel so alone",
      "thanks, now it doesn't seem so scary",
      'thanks, now i can finally sleep',
    ]) {
      expect(callerThanked(t), t).toBe(true);
    }
  });

  it('leaves out a thanks someone else forgot, or one said to someone else', () => {
    expect(callerThanked('my daughter forgot to say thank you to her teacher')).toBe(false);
    expect(callerThanked('he forgot to say thanks')).toBe(false);
    expect(callerThanked('I said thank you to the nurse')).toBe(false);
    expect(callerThanked('I forgot to say thanks last time, so thanks.')).toBe(true);
  });

  it('leaves out a thanks with an errand for someone in the room', () => {
    expect(callerThanked('thanks buddy, leave it by the door')).toBe(false);
    expect(callerThanked('thank you, sir, keep the change')).toBe(false);
    expect(callerThanked('thanks buddy, that means a lot')).toBe(true);
    expect(callerThanked("thanks, I'll take it from here")).toBe(true);
  });

  it('leaves out thanks passed on from someone else, but not the caller saying it', () => {
    expect(callerThanked('my mom says thanks')).toBe(false);
    expect(callerThanked('my sister said thank you for the advice')).toBe(false);
    expect(callerThanked('I said thanks and I meant it.')).toBe(true);
    expect(callerThanked('I just wanted to say thank you.')).toBe(true);
  });

  it('leaves out a thanks someone else asked for, or that is theirs', () => {
    for (const t of [
      'my mom told me to say thank you',
      'she said to tell you thanks',
      'my mom wants me to tell you thank you',
      'he says to tell you thanks',
      'dad told me to pass on his thanks',
      'pass along their thanks',
    ]) {
      expect(callerThanked(t), t).toBe(false);
    }
  });

  it('leaves out thanks as a verb about other people', () => {
    for (const t of [
      'nobody ever thanks me',
      'she thanks everyone but me',
      'he thanks his mom every sunday',
    ]) {
      expect(callerThanked(t), t).toBe(false);
    }
  });

  it('leaves out a thanks after a negation in the same clause, but not "how to thank you"', () => {
    for (const t of [
      "he didn't even say thanks",
      'my kids never say thank you',
      'my boss never says thank you',
      'he never said thank you',
      "he didn't even bother to say thanks",
      'nobody says thank you anymore',
      'not a single thank you from him',
    ]) {
      expect(callerThanked(t), t).toBe(false);
    }
    for (const t of [
      "I can't say thank you enough.",
      "I don't say thank you enough, so thank you.",
      "I don't know how to thank you.",
      'I never got the chance to thank you.',
      'i never said thank you last time, so thank you',
      "I don't think I can say thank you enough.",
      "I didn't say thanks before, but thank you",
    ]) {
      expect(callerThanked(t), t).toBe(true);
    }
  });

  it('leaves out a thank-you card or note, but not a thank-you said beside one', () => {
    expect(callerThanked('i sent a thank you card to my aunt')).toBe(false);
    expect(callerThanked('i wrote thank you notes all afternoon')).toBe(false);
    expect(callerThanked('i have to write thank-you cards tonight')).toBe(false);
    expect(callerThanked('Thank you, that note you gave me helped.')).toBe(true);
  });

  it('leaves out a thanks to someone in the room, but not one to Ferni', () => {
    for (const t of [
      'thanks, honey, put it on the table',
      'thanks honey put it on the table',
      'thanks babe love you',
      'thank you dear',
      'thank you grandma!',
      'thank you, mom',
      'thanks, babe',
      'thanks, love.',
      'thank you, grandma!',
      'thanks, bud, grab the door',
    ]) {
      expect(callerThanked(t), t).toBe(false);
    }
    for (const t of [
      'Thanks, buddy, that helped.',
      'Thanks, Ferni.',
      'Thanks, really.',
      'thanks again.',
      'thank you dear ferni',
      'thanks before, but honestly it helped',
    ]) {
      expect(callerThanked(t), t).toBe(true);
    }
  });

  it("leaves out a decline that isn't the whole turn", () => {
    expect(callerThanked("no thanks, i'm good")).toBe(false);
  });

  it('reads a long turn from its tail: a 200 KB story reads as its last sentence', () => {
    const story = 'We drove out past the lake and the radio kept cutting out. '.repeat(3400);
    for (const end of [SINCERE, 'thanks for nothing', 'and that was the whole trip.']) {
      const long = `${story}${end}`;
      expect(long.length).toBeGreaterThan(200_000);
      expect(callerThanked(long), end).toBe(callerThanked(end));
    }
    expect(callerThanked(`${story}${SINCERE}`)).toBe(true);
    expect(callerThanked(`Thank you. ${story}`)).toBe(false);
  });
});

describe('THANKS_TAKEN in extrasFor', () => {
  it('on: adds the take-the-thanks line on a sincere thank-you', () => {
    const out = extras(SINCERE, { THANKS_TAKEN: 'on' });
    expect(out.lines).toContain(THANKS_TAKEN_LINE);
    expect(out.fired).toContain('thanks_taken');
  });

  it('off or unset: the extras are exactly what they were without the flag', () => {
    const unset = extras(SINCERE, {});
    const off = extras(SINCERE, { THANKS_TAKEN: 'off' });
    expect(unset.lines).not.toContain(THANKS_TAKEN_LINE);
    expect(unset.fired).not.toContain('thanks_taken');
    expect(off).toEqual(unset);
  });

  it('on: changes nothing else, and draws nothing from the random source', () => {
    let draws = 0;
    const counted = () => {
      draws += 1;
      return 0.99;
    };
    const signals = regexSignals(SINCERE, 'share');
    const on = extrasFor(
      SINCERE,
      'share',
      'answer',
      false,
      counted,
      { THANKS_TAKEN: 'on' },
      signals
    );
    const onDraws = draws;
    draws = 0;
    const off = extrasFor(SINCERE, 'share', 'answer', false, counted, {}, signals);
    expect(onDraws).toBe(draws);
    expect(on.lines.filter((l) => l !== THANKS_TAKEN_LINE)).toEqual(off.lines);
    expect(on.fired.filter((f) => f !== 'thanks_taken')).toEqual(off.fired);
  });

  it('on: no line for a goodbye, a turn without thanks, or a call with crisis risk', () => {
    expect(extras('Okay thanks, talk soon.', { THANKS_TAKEN: 'on' }).fired).not.toContain(
      'thanks_taken'
    );
    expect(extras('Today she brought me a leaf.', { THANKS_TAKEN: 'on' }).fired).not.toContain(
      'thanks_taken'
    );
    expect(extras(SINCERE, { THANKS_TAKEN: 'on' }, true).fired).not.toContain('thanks_taken');
  });

  it('on: no line on a heavy turn, or after a heavy one, a sincere thanks included', () => {
    const grief = "my dad died last month. thanks, i'll be fine";
    expect(callerThanked(grief)).toBe(true); // the words alone read as thanks
    expect(extras(grief, { THANKS_TAKEN: 'on' }).fired).not.toContain('thanks_taken');
    const signals = { ...regexSignals('Thanks, that helps.', 'share'), heavy: true };
    const after = extrasFor(
      'Thanks, that helps.',
      'share',
      'answer',
      false,
      () => 0.99,
      { THANKS_TAKEN: 'on' },
      signals
    );
    expect(after.fired).not.toContain('thanks_taken');
    expect(extras('Thanks, that helps.', { THANKS_TAKEN: 'on' }).fired).toContain('thanks_taken');
  });
});
