/**
 * The coaching owner's prompt injections for one Ferni turn, used when
 * COACH_REFLECT_FIRST is on. It runs the same coaching analysis as the legacy
 * path (once, same arguments, so goal and style signals are still recorded),
 * and injects the coaching context without the Socratic block, the goal
 * check-in question or the "gently expand" emotion line.
 */
import type { ContextInjection } from '../../../../types/context-injection-types.js';
import { analyzeForCoaching, getCoachingContextForLLM } from '../../index.js';

export function buildCoachingReplyInjections(input: {
  caller: string;
  userText: string;
}): ContextInjection[] {
  const { caller, userText } = input;
  const injections: ContextInjection[] = [];

  analyzeForCoaching(caller, userText, { currentPersona: 'ferni' });

  const coachingContext = getCoachingContextForLLM(caller, {
    currentPersona: 'ferni',
    userMessage: userText,
    omitQuestionPrompts: true,
  });
  if (coachingContext) {
    injections.push({ category: 'coaching', content: coachingContext, priority: 72 });
  }

  return injections;
}
