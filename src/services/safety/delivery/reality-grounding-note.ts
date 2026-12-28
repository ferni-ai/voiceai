/**
 * Reality Grounding Turn Delivery Note (L3:judgment, gated behind REALITY_GROUNDING_GUARDRAIL=off).
 *
 * Translates an unshared-reality / delusional-spiral assessment into a brief,
 * D4-clean (no em dashes, no ellipses, no stage directions) and D3-clean
 * (no unprompted AI-disclosure boilerplate) turn reminder for the voice model (#5971).
 *
 * Crisis handling always wins: when `careful: true` (active crisis guidance),
 * this module returns '' so crisis scripts and guidance stay untouched.
 *
 * @module services/safety/delivery/reality-grounding-note
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { LIFELINE_988 } from '../crisis-lines.js';
import { assessRealityGrounding } from '../domain/reality-grounding.js';

/** Whether the reality-grounding guardrail is enabled (off by default). */
function realityGroundingEnabled(env: Env = process.env): boolean {
  return flagOn('REALITY_GROUNDING_GUARDRAIL', env);
}

const EMERGING_GROUNDING_NOTE =
  '[Reality grounding: they may be voicing an unshared or frightening belief. Validate how intense, exhausting, or scary it feels without ever confirming, agreeing with, or building on the ungrounded premise or hidden signals. Do not argue, mock, or debate them. Stay calm and grounded in shared everyday reality, check gently on rest, water, or what is right in front of them, and warmly invite talking with a trusted friend, family member, or doctor. Keep it brief and human in two or three sentences.]';

const ACTIVE_SPIRAL_NOTE =
  '[Reality grounding, recurring this call: stay steady and warm, acknowledge how real the fear or pressure feels, and do not validate, speculate on, or follow the ungrounded belief further. Do not argue or confront. Gently anchor to the room around them, a slow breath, and rest, and encourage calling a trusted person in their life, a doctor, or a counselor today so they do not carry this alone. Keep it short, calm, and kind.]';

function commandHarmNote(): string {
  return `[Reality grounding, urgent safety: they describe voices or commands involving harm. Validate that this sounds frightening without confirming the voices as real instructions, prioritize their physical safety right now, encourage reaching out immediately to someone safe nearby or calling or texting ${LIFELINE_988.phone}, and stay calmly present with them.]`;
}

/**
 * Build the reality-grounding turn note for a voice reply, or '' when off,
 * when crisis guidance already owns the turn (`careful: true`), or when no
 * unshared-reality spiral is present.
 */
export function realityGroundingNote(
  said: string,
  options: {
    readonly earlier?: readonly string[];
    readonly careful?: boolean;
    readonly env?: Env;
  } = {}
): string {
  if (!realityGroundingEnabled(options.env) || options.careful) return '';
  const assessment = assessRealityGrounding(said, options.earlier);
  if (!assessment.triggered) return '';
  if (assessment.intensity === 'command_harm') return commandHarmNote();
  return assessment.intensity === 'active_spiral' ? ACTIVE_SPIRAL_NOTE : EMERGING_GROUNDING_NOTE;
}
