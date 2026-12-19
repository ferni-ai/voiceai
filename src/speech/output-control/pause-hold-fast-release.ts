import { flagOn } from '../../config/env-flag.js';

const FAST_COMPLETE_SENTENCE_RE = /[.!]["')\]]*\s*$/;
const FAST_SETUP_TAIL_RE =
  /(?:this morning|last night|onto my \w+|all day|just now|a second ago|yesterday|have to tell you|gotta tell you|guess what happened|wait till you hear)[.!?"')\]]*\s*$/i;

/**
 * Release redundant Turn-1 pause-hold on complete punctuated non-setup fast sentences
 * when `FAST_LANE_ZERO_TOOLS=on` and the caller has already been quiet >= 550 ms.
 */
export function canReleaseCompleteFastSentence(
  words: string,
  stopToCommitMs: number | null,
  env: Record<string, string | undefined> = process.env
): boolean {
  if (!flagOn('FAST_LANE_ZERO_TOOLS', env)) return false;
  const clean = words.trim();
  if (!clean || stopToCommitMs === null || stopToCommitMs < 550) return false;
  if (!FAST_COMPLETE_SENTENCE_RE.test(clean) || FAST_SETUP_TAIL_RE.test(clean)) return false;
  return clean.split(/\s+/).length >= 4;
}
