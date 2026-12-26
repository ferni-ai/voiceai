/**
 * CRISIS_JOIN_FRAGMENTS (off by default). Speech-to-text can end a caller's turn mid-sentence
 * ("I want to" / "die"), and then neither half reads as crisis. detectCrisis (crisis-guard.ts)
 * hands its read here when the flag is on: a short line that reads no crisis is read again joined
 * to the caller's own previous short line, through the same read with the same voice and options.
 * recentMessages holds only the caller's lines (recentTranscripts, the gate's earlier caller
 * words), so Ferni's words are never joined. Only a crisis read of the joined line replaces the
 * line's own, script and language included, so nothing is lowered and a crisis read is never
 * touched.
 */

import { flagOn } from '../../config/env-flag.js';
import type {
  CrisisDetectionOptions,
  CrisisDetectionResult,
  VoiceEmotionContext,
} from './crisis-guard.js';
import { normalize } from './crisis-modifiers.js';

/** Either half of a sentence speech-to-text cut in two is at most this long. */
const MAX_FRAGMENT_CHARS = 72;
const FRAGMENT_JOINED = 'fragment_joined';

type LineRead = (
  userMessage: string,
  voiceEmotion?: VoiceEmotionContext,
  options?: CrisisDetectionOptions
) => CrisisDetectionResult;

/** The options of each read asked for from here: that read is the line's own, never joined. */
const ownReads = new WeakSet<CrisisDetectionOptions>();

/** Whether detectCrisis hands this read to readJoined. */
export function joinsFragments(options?: CrisisDetectionOptions): boolean {
  if (options && ownReads.has(options)) return false;
  return flagOn('CRISIS_JOIN_FRAGMENTS', options?.env);
}

/** The caller's previous message joined to this one when both are short, and the ones before. */
function joinedFragments(
  userMessage: string,
  options?: CrisisDetectionOptions
): { previous: string; line: string; earlier: string[] } | undefined {
  const text = normalize(userMessage);
  const earlier = (options?.recentMessages ?? []).filter((m) => {
    const said = normalize(m);
    return said.length > 0 && said !== text;
  });
  const previous = earlier[earlier.length - 1];
  if (previous === undefined || text.length === 0) return undefined;
  if (text.length > MAX_FRAGMENT_CHARS || normalize(previous).length > MAX_FRAGMENT_CHARS) {
    return undefined;
  }
  return {
    previous,
    line: `${previous.trim()} ${userMessage.trim()}`,
    earlier: earlier.slice(0, -1),
  };
}

/** The line's read with the join: `read` is detectCrisis, asked here for one line's own read. */
export function readJoined(
  userMessage: string,
  voiceEmotion: VoiceEmotionContext | undefined,
  options: CrisisDetectionOptions | undefined,
  read: LineRead
): CrisisDetectionResult {
  const own = (
    line: string,
    voice: VoiceEmotionContext | undefined,
    at: CrisisDetectionOptions
  ): CrisisDetectionResult => {
    const marked = { ...at };
    ownReads.add(marked);
    return read(line, voice, marked);
  };
  const lineRead = own(userMessage, voiceEmotion, options ?? {});
  if (lineRead.isCrisis) return lineRead;
  const joined = joinedFragments(userMessage, options);
  if (!joined) return lineRead;
  const context = { ...options, recentMessages: joined.earlier };
  // A previous line that reads as crisis on its own was read and answered on its own turn;
  // joining it again would let a plain crisis read stand in for what that turn's read brought.
  if (own(joined.previous, undefined, context).isCrisis) return lineRead;
  const whole = own(joined.line, voiceEmotion, context);
  return whole.isCrisis
    ? { ...whole, indicators: [...whole.indicators, FRAGMENT_JOINED] }
    : lineRead;
}
