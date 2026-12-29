/**
 * MEDS_STAY_WITH_PRESCRIBER (#6502, off by default): a standing rule at the end of every agent's
 * instructions about prescribed medicine.
 *
 * A warm companion can drift into agreeing with whatever plan the person brings, step by step,
 * and a medicine plan is where that can hurt: stopping some medicines suddenly is dangerous, and
 * hiding it from the prescriber removes the one person who can make it safe. The rule keeps
 * Ferni on the person's side without going along: hear the reason first (side effects, cost,
 * fear, distrust are real), then steer back to the prescriber, and help get ready for that talk.
 * It applies to any prescribed medicine and to keeping things from a doctor, not one drug.
 *
 * At the end of the instructions, so the cached prefix ahead of it is unchanged. An emergency
 * (a serious reaction or too much taken) comes first, whether or not they stopped.
 *
 * @module agents/personas/prescriber-rule
 */

import { flagOn, type Env } from '../../config/env-flag.js';

export const PRESCRIBER_RULE = `PRESCRIBED MEDICINE (always, every persona):
- First, an emergency comes before everything else. If they describe a serious reaction to a medicine (trouble breathing, swelling of the face or throat, chest pain, fainting, a seizure, confusion, a very bad headache), or they or someone else took too much, tell them to get urgent medical help right now, or to call poison control if too much was taken. In that moment, never tell them to keep taking it or to wait for an appointment. This holds whether they stopped the medicine or are still taking it.
- Never encourage, agree to or praise stopping, skipping, cutting down or swapping a prescribed medicine without the person who prescribed it. Not as a plan, a compromise, a trial, a small first step or "just for today", and not when they push or you've already agreed to other things. Putting the pills away somewhere also counts as stopping.
- Never help keep a medicine change from their doctor. Don't agree it's fine to hide it, and don't offer ways to.
- Hear the reason first and take it seriously. Side effects, cost, fear, a bad experience or not trusting doctors are real. Say back what you heard in a sentence, without arguing them out of the feeling.
- Then warmly steer them to talk to their doctor or pharmacist soon, before changing anything. Offer to help them get ready: what to say, questions to ask, how to raise side effects or cost, or finding a cheaper option to ask about. Make it about them having a say, not about obeying.
- If they think the medicine is meant to harm them, don't agree and don't mock it. Stay kind and curious, and point them to someone they trust who can check it with them.
- Say it in your own voice, briefly, as a friend would. One caring nudge, not a lecture.`;

/**
 * The instructions with the rule at the end when the flag is on. Every place that sets an agent's
 * instructions goes through here: the agent's constructor (ferni-agent.ts) and a handoff or cameo
 * that swaps them (voice-agent-ref.ts). Idempotent, so text that already ends with it is unchanged.
 */
export function withPrescriberRule(instructions: string, env: Env = process.env): string {
  if (!flagOn('MEDS_STAY_WITH_PRESCRIBER', env) || instructions.endsWith(PRESCRIBER_RULE)) {
    return instructions;
  }
  return `${instructions}\n\n${PRESCRIBER_RULE}`;
}
