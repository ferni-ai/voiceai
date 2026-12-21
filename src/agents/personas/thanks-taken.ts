/**
 * THANKS_TAKEN=on (#3877): the caller thanks Ferni, or says something kind
 * about him, in the middle of a call. Live on dev, "Thanks. Really. Thank you.
 * You're a good listener." got the next cat joke on 2 of 2 calls: the
 * anti-assistant lines keep him off "you're welcome", and nothing tells him to
 * take the thanks at all. A friend takes it in a few words of their own.
 *
 * Not a goodbye ("thanks, bye" is call-farewell.ts's), and not a "thanks"
 * that thanks nobody here (NOT_THANKING). Whole words only. A missed thank-you
 * costs nothing; warmth for "thanks for nothing" costs the joke and the trust,
 * so any doubt reads as no thanks. A heavy turn is left out by the caller
 * (turn-extras.ts), which already reads it.
 *
 * @module agents/personas/thanks-taken
 */
import { callerSaysGoodbye } from '../shared/goodbye-phrases.js';

const THANKED =
  /\b(?:thanks|thank you|thank u|thx|appreciate (?:it|you|that|this)|(?:you'?re|you are) (?:a |such a |a really )?(?:good|great|lovely) (?:listener|friend)|you'?re the best)\b/i;

/** A "thanks" that thanks nobody on this call. Gaps are bounded; the text is capped. */
const NOT_THANKING: readonly RegExp[] = [
  // A decline: "no thanks", "thanks but no".
  /\bno,? thanks?\b|\bno thank you\b|\bthanks?,? but no\b/i,
  // A cause or another person: "thanks to the storm we lost power", "say thank you to her
  // teacher". "Thanks to you" still counts.
  /\bthank(?:s| you) to (?!you\b)/i,
  // Sarcasm is read from its shape, after any thanks ("thanks", "thanks so much", "thanks a ton"):
  // thanked FOR a harm ("thanks for absolutely nothing", "for wasting my whole afternoon");
  // "thanks for not wasting my time" still counts;
  /\bthank(?:s| you)(?: so much| a (?:lot|bunch|ton|million))? for (?:(?!not\b|never\b)[a-z']+ ){0,2}(?:nothing|wast\w*|ruin\w*)\b/i,
  // then "now" and a thing that stopped working, or a cost to the caller ("great, thanks, now the
  // car won't start", "thanks a lot, now I have to start over", "now I'm late"); "thanks, now I
  // don't feel so alone" and "now it doesn't seem so scary" carry no cost, so they count;
  /\bthank(?:s| you)\b[^.!?]{0,40}?\bnow (?:(?:the|my|it|it's|its|this|that|everything) [^.!?]{0,30}?\b(?:(?:won'?t|doesn'?t|can'?t|isn'?t) (?:start|work|working|turn on|open|load|run)|stopped working|broke\w*|ruin\w*|dead|stuck)|(?:i|we) (?:have to|had to|need to|gotta|got to|can'?t|am stuck|are stuck|have no|lost)|(?:i'm|we're) (?:late|stuck|screwed|locked out))\b/i,
  // or a sarcastic opener ("gee, thanks", "oh great, thanks a million"). "Great, thanks" counts.
  /\b(?:(?:gee|geez|jeez)|(?:oh|just|well|wow),? (?:great|perfect|wonderful|lovely|fantastic|terrific|super)),? thanks?\b/i,
  // Someone else forgot or refused it: "my daughter forgot to say thanks". "I forgot" counts.
  /\b(?!i\b)[a-z]+ (?:forgot|forgets|refused|refuses|failed|fails) to (?:say|send) (?:thanks|thank you)\b/i,
  // A thanks with an errand for someone in the room: "thanks buddy, leave it by the door".
  /\bthank(?:s| you)(?:,? [a-z]+)?,? (?:leave|put|set|keep|grab|take|bring|hand|drop|pass) (?:it|them|that|this|those|the)\b/i,
  // Passed on, not said: "my mom says thanks", "my sister said thank you". "I said thanks" and
  // "I never said thank you" count (the caller is the one speaking).
  /\b(?<!\bi )(?!i\b)[a-z]+ (?:says|said|sends|sent) (?:her |his |their )?(?:thanks|thank you)\b/i,
  // Relayed: someone else asked for it ("she said to tell you thanks", "my mom told me to say
  // thank you"), or it is their thanks ("pass on his thanks"). "I wanted to say thanks" counts.
  /\b(?:(?!i\b)[a-z]+ (?:says|said)|(?:told|asked|wants|wanted|reminded) (?:me|us)) to(?: [a-z']+){0,3} (?:thanks|thank you)\b/i,
  /\b(?:his|her|their) thanks\b/i,
  // Thanks as a verb about other people: "nobody ever thanks me", "she thanks everyone".
  /\bthanks (?:me|him|her|them|us|anyone|anybody|everyone|everybody|nobody|people|his|their)\b/i,
  // A negation before the thanks, inside one clause: "he didn't even bother to say thanks",
  // "nobody says thank you anymore", "not a single thank you". Kept: "I can't say thank you
  // enough", "to thank you" ("I don't know how to thank you"), and a fresh thanks after a so, but
  // or and ("I never said thank you last time, so thank you"). A comma ends the clause.
  /\b(?:didn'?t|don'?t|doesn'?t|never|won'?t|wouldn'?t|not|nobody|no one|without)\b(?: [a-z']+){0,4} (?<!\bto )(?:thanks|thank you)\b(?! enough\b)(?![^.!?]{0,40}?\b(?:so|but|and|anyway),? (?:thanks|thank you)\b)/i,
  // A thing, not a thanks: "I sent a thank you card", "thank-you notes".
  /\bthank[ -]?you (?:cards?|notes?|letters?|gifts?|messages?|emails?|texts?)\b/i,
  // Said to someone in the room. Without punctuation, a known name: "thanks honey put it down".
  // An endearment before Ferni's name is still for Ferni ("thank you dear ferni").
  /\bthank(?:s| you),? (?:honey|hon|babe|baby|sweetie|sweetheart|darling|dear|mom|mommy|mama|dad|daddy|kiddo)\b(?! ferni\b)/i,
  // With punctuation, any one-word name that isn't one for Ferni or a sincere word: "thanks,
  // love." or "thank you grandma!" read as said to someone else; "thanks, buddy." still counts.
  // Without a comma before it, the word must end the sentence ("thanks before, but" is no name).
  /\bthank(?:s| you)(?:,|(?= [a-z]+\s*(?:[.!?]|$))) (?!(?:ferni|buddy|friend|man|dude|pal|mate|again|too|much|enough|though|anyway|anyways|ok|okay|yeah|yes)\b)(?![a-z]+ly\b)[a-z]+(?=\s*(?:[,.!?]|$))/i,
];

/** A thank-you is read from the end of a long turn: where "anyway, thank you" is. */
const THANKS_READ_CHARS = 600;

/** A sincere thank-you or kind word to Ferni that isn't a goodbye or a "thanks" to nobody. */
export function callerThanked(text: string): boolean {
  const said = text.slice(-THANKS_READ_CHARS);
  return THANKED.test(said) && !NOT_THANKING.some((p) => p.test(said)) && !callerSaysGoodbye(text);
}

export const THANKS_TAKEN_LINE =
  'They just thanked you or said something kind about you. Take it in a few words of your own (shy, teasing or warm; not "you\'re welcome", "anytime" or "happy to help") before anything else. Don\'t step past it to your next line.';
