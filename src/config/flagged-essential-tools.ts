/**
 * Tools that are essential (never capped out, tool-config.ts isEssentialTool) only while the
 * flag that adds them is on.
 *
 * @module config/flagged-essential-tools
 */
import { flagOn } from './env-flag.js';

/** On every persona while CALL_JOURNAL is on (agents/multi-agent/call-journal-tools.ts). */
export const CALL_JOURNAL_TOOLS: readonly string[] = ['journal', 'addGratitude'];
const callJournalToolsOn = (): boolean => flagOn('CALL_JOURNAL') && flagOn('JOURNAL_ONE_STORE');

/** True for a tool its flag adds before the cap, while that flag is on. */
export function isFlaggedEssentialTool(toolName: string): boolean {
  if (CALL_JOURNAL_TOOLS.includes(toolName)) return callJournalToolsOn();
  // agents/multi-agent/call-capture-tool.ts
  if (toolName === 'setCallCaptureConsent') return flagOn('CALL_CAPTURE_CONSENT');
  // agents/multi-agent/name-sound-tool.ts
  if (toolName === 'rememberHowToSayName') return flagOn('SAY_NAMES_RIGHT');
  return false;
}
