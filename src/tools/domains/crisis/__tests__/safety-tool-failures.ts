/**
 * Test support for CRISIS_TOOL_TYPED_FAILURE (#4744): each safety tool's fallback words as main
 * writes them, and a way to force a failure inside each tool's own try, so only its catch answers.
 */
import { vi } from 'vitest';

import { humanTransfer } from '../../../../services/human-transfer/index.js';
import { crisisLines } from '../../../../services/safety/index.js';
import { CRISIS_RESOURCES } from '../index.js';

export const FLAG = 'CRISIS_TOOL_TYPED_FAILURE';
export const L988 = crisisLines.LIFELINE_988;
export const CTL = crisisLines.CRISIS_TEXT_LINE;

export type ToolId =
  | 'provideCrisisResources'
  | 'guideGroundingExercise'
  | 'evaluateHumanTransfer'
  | 'connectToHumanExpert';

/** The fallback words each tool returns today, as written on main. */
export const WORDS: Record<ToolId, string> = {
  provideCrisisResources:
    `If you're in crisis or need support right now:\n\n` +
    `📞 **${L988.name}** - Call or text ${L988.phone} (24/7)\n` +
    `📱 **${CTL.name}** - ${CTL.text} (24/7)\n\n` +
    `You don't have to face this alone. These trained professionals are ready to help.`,
  guideGroundingExercise:
    `Let's slow down together.\n\n**Quick grounding: 5-4-3-2-1**\n\n` +
    `1. Name 5 things you can see\n2. Name 4 things you can touch\n` +
    `3. Name 3 things you can hear\n4. Name 2 things you can smell\n` +
    `5. Name 1 thing you can taste\n\nTake your time. I'm here with you.`,
  evaluateHumanTransfer:
    `**Assessment Error** - Returning default crisis resources:\n\n` +
    `📞 **${L988.name}** - Call or text ${L988.phone} (24/7)\n` +
    `📱 **${CTL.name}** - ${CTL.text} (24/7)\n\n` +
    `If there's any concern about safety, please surface these resources to the user.`,
  connectToHumanExpert:
    `I encountered an issue, but here are resources that can help:\n\n` +
    `📞 **${L988.phone}** - Crisis support (24/7)\n` +
    `📱 **211** - Local services\n` +
    `🌐 **psychologytoday.com** - Find therapists\n\n` +
    `I'm still here with you.`,
};

/** The arguments that make the tool fail inside its try (once forceFailure has run for it). */
export const FAILING_ARGS: Record<ToolId, Record<string, unknown>> = {
  provideCrisisResources: { crisisType: 'zz-no-such-type', urgency: 'immediate' },
  guideGroundingExercise: { technique: 'no-such-technique', intensity: 'severe' },
  evaluateHumanTransfer: { userStatement: 'a fictional line' },
  connectToHumanExpert: { transferType: 'crisis_immediate', userConsent: 'none' },
};

const boom = (): never => {
  throw new Error('forced failure');
};

/**
 * Makes `id` throw inside its try for any arguments it reads, until the returned restore runs.
 * provideCrisisResources falls back to the general-distress entry for a type it doesn't know, so
 * reading that entry throws; the transfer tools throw from the service they call first. The
 * grounding tool throws for FAILING_ARGS alone (no such technique).
 */
export function forceFailure(id: ToolId): () => void {
  switch (id) {
    case 'provideCrisisResources': {
      const key = 'general-distress';
      const kept = Object.getOwnPropertyDescriptor(CRISIS_RESOURCES, key);
      if (!kept) throw new Error(`CRISIS_RESOURCES has no ${key}`);
      Object.defineProperty(CRISIS_RESOURCES, key, { get: boom, configurable: true });
      return () => Object.defineProperty(CRISIS_RESOURCES, key, kept);
    }
    case 'guideGroundingExercise':
      return () => undefined;
    case 'evaluateHumanTransfer': {
      const spy = vi.spyOn(humanTransfer, 'evaluateTransferNeed').mockImplementation(boom);
      return () => spy.mockRestore();
    }
    case 'connectToHumanExpert': {
      const spy = vi.spyOn(humanTransfer, 'getAvailableServices').mockImplementation(boom);
      return () => spy.mockRestore();
    }
  }
}
