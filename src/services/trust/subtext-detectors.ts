/**
 * Nuanced Subtext Detectors
 *
 * Whole-word linguistic detectors for subtle unspoken feelings:
 * - Cultural stoic resignation ("it is what it is", "such is life", "c'est la vie")
 * - Self-deprecating humor & Gen-Z trauma masking ("not me crying...", "in my flop era")
 * - Repetitive reassurance masking ("cool cool cool", "fine fine fine")
 * - Indirect / hypothetical self-disclosure ("asking for a friend", "have you ever felt like...")
 * - Unstated hurt & relational slights ("didn't even say happy birthday", "just stopped texting back")
 * - Attachment / boundary testing ("you don't want to hear about my problems", "i bet you don't care")
 * - Guilt-laced minimization ("other people have it way worse", "i should be grateful")
 *
 * Every suggested phrase avoids em dashes and ellipses per voice text rules.
 *
 * @module trust/subtext-detectors
 */

import type { UnsaidSignal } from './reading-between-lines.js';

const STOIC_RESIGNATION: readonly RegExp[] = [
  /\bit is what it is\b/i,
  /\bsuch is life\b/i,
  /\bc['’]est la vie\b/i,
  /\bthat('s| is) just (how )?life (is|goes)\b/i,
  /\bwhat can you do\b/i,
];

const REPETITIVE_REASSURANCE = /\b(cool|fine|okay|ok|good|great)(\s*,?\s*\1){2,}\b/i;

const HUMOR_TRAUMA_MASK: readonly RegExp[] = [
  /\bnot me (crying|sobbing|spiraling|breaking down|falling apart|staring at the ceiling|dissociating|having a breakdown)\b/i,
  /\bin my flop era\b/i,
  /\bit('s| is) giving[.\s,]*nothing\b/i,
  /\b(haha|lmao|lol)\b.*\b(classic (him|her|them|dad|mom|me)|still hasn't|never called|forgot|ghosted|left me)\b/i,
  /\b(classic (him|her|them)|still hasn't called|never called back|forgot my)\b.*\b(haha|lmao|lol)\b/i,
  /💀/,
];

const INDIRECT_SELF_DISCLOSURE: readonly RegExp[] = [
  /\basking for a friend\b/i,
  /\bhave you ever felt like (no one|nobody|everyone|nothing|you('re| are) (not enough|invisible|alone|stuck|failing))\b/i,
  /\bwhat would you do if you felt (completely )?(stuck|lost|empty|alone|burned out|overwhelmed|hopeless)\b/i,
  /\bhypothetically,?\s*(what if|how do you|would it be)\b/i,
];

const UNSTATED_HURT: readonly RegExp[] = [
  /\b(they|he|she|my \w+)\s+didn't even (say|wish|call|text|ask|remember|notice|show up|check)\b/i,
  /\b(got|was) promoted instead of me\b/i,
  /\b(picked|chose|invited) \w+ instead of me\b/i,
  /\b(he|she|they)\s+just stopped (texting|calling|talking|replying|answering)( back)?\b/i,
  /\bleft me on read\b/i,
  /\bnobody (even )?(noticed|remembered|came|showed up|asked)\b/i,
];

const BOUNDARY_TESTING: readonly RegExp[] = [
  /\byou don't (really )?want to hear about (my|this|all)\b/i,
  /\bi bet you don't (really )?care\b/i,
  /\byou('re| are) probably too busy (for this|to)\b/i,
  /\byou probably don't (even )?(care|want to listen)\b/i,
  /\bi('m| am) probably (just )?(annoying|bothering|boring) you\b/i,
];

const STANDALONE_GUILT_MINIMIZING: readonly RegExp[] = [
  /\bother people have it (way |so much |much )?worse\b/i,
  /\bi should (just )?be grateful\b/i,
  /\bit('s| is) just a (little|small|tiny) thing,?\s*(don't worry|never mind|forget it)\b/i,
];

function signal(
  type: UnsaidSignal['type'],
  observation: string,
  underlying: string,
  confidence: number,
  approach: UnsaidSignal['approach'],
  phrase: string,
  userMessage: string
): UnsaidSignal {
  return {
    type,
    observation,
    underlying,
    confidence,
    approach,
    phrase,
    context: { userMessage },
  };
}

/**
 * Detect subtle emotional subtext missed by literal phrase masks.
 */
export function detectNuancedSubtext(lower: string, original: string): UnsaidSignal[] {
  const out: UnsaidSignal[] = [];

  if (STOIC_RESIGNATION.some((p) => p.test(lower))) {
    out.push(
      signal(
        'emotional_mismatch',
        'Using stoic resignation phrasing that often hides disappointment or hurt',
        'quiet disappointment or feeling powerless',
        0.7,
        'create_space',
        'People say that when something actually stung. How is it really sitting with you?',
        original
      )
    );
  }

  if (REPETITIVE_REASSURANCE.test(lower)) {
    out.push(
      signal(
        'emotional_mismatch',
        'Repeating a reassuring word multiple times, signaling stress beneath composure',
        'tension or overwhelm behind forced calm',
        0.78,
        'name_gently',
        'That sounded like the kind of calm people reach for when things feel anything but calm. What is actually going on?',
        original
      )
    );
  }

  if (HUMOR_TRAUMA_MASK.some((p) => p.test(original))) {
    out.push(
      signal(
        'emotional_mismatch',
        'Using self-deprecating humor or dark slang to cushion real hurt',
        'pain softened through humor',
        0.76,
        'name_gently',
        'I caught the joke in there, and I also heard that it actually hurt. You do not have to laugh it off with me.',
        original
      )
    );
  }

  if (INDIRECT_SELF_DISCLOSURE.some((p) => p.test(lower))) {
    out.push(
      signal(
        'permission_seeking',
        'Framing a personal struggle as a hypothetical or general question',
        'testing whether it is safe to share something personal',
        0.75,
        'create_space',
        'It sounds like you might be carrying some of that yourself right now. Want to talk about what is bringing it up?',
        original
      )
    );
  }

  if (UNSTATED_HURT.some((p) => p.test(lower))) {
    out.push(
      signal(
        'emotional_mismatch',
        'Describing a hurtful or lonely event factually without naming the emotion',
        'unspoken hurt, rejection, or feeling overlooked',
        0.8,
        'name_gently',
        'That would sting anyone. How are you feeling about how they handled that?',
        original
      )
    );
  }

  if (BOUNDARY_TESTING.some((p) => p.test(lower))) {
    out.push(
      signal(
        'permission_seeking',
        'Pre-emptively pulling back to test whether the listener truly cares',
        'fear of being a burden or being dismissed',
        0.82,
        'create_space',
        'I actually do want to hear it, and you are not too much. Take your time.',
        original
      )
    );
  }

  if (STANDALONE_GUILT_MINIMIZING.some((p) => p.test(lower))) {
    out.push(
      signal(
        'minimizing_pain',
        'Downplaying own distress out of guilt or comparison to others',
        'valid pain being dismissed as undeserving of care',
        0.78,
        'create_space',
        'Gratitude and hard feelings can exist in the same room. If it weighs on you, it matters.',
        original
      )
    );
  }

  return out;
}
