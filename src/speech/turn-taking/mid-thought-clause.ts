/**
 * Mid-thought / word-search clause detector shared across EOT & endpointing controllers.
 *
 * Detects incomplete mid-clause stalls — including STT auto-punctuated fragments
 * (e.g. `"if they had."`, `"if I should."`, `"What's the word for?"`, `"Wait, before you."`,
 * `"to the bigger."`, `"Alright, that's."`, `"What would."`) — so endpointing holds past
 * 1.0-1.3 s thinking pauses without adding any delay to complete punctuated sentences.
 *
 * @module speech/turn-taking/mid-thought-clause
 */

/** Minimum hold window (ms) for an incomplete mid-thought / word-search clause. */
export const MID_THOUGHT_HOLD_MS = 1500;

const TRAILING_OPEN_PUNCT_RE = /(?:,|\.{2,}|--|—|…)\s*$/;

const WORD_SEARCH_STALL_RE =
  /\b(?:wait|hold on|hang on|one sec(?:ond)?|give me a sec|what'?s the word(?:\s+for)?|how do i say|let me think|before you(?:\s+answer)?|you know,?\s*that|trying to|kind of|sort of|gonna|wanna|gotta)\s*[.,!?]*$/i;

const DETERMINER_TRAILING_RE = /\b(?:a|an|the|my|your|our|their|its)\s*\.?$/i;

const DETERMINER_MODIFIER_RE =
  /\b(?:the|a|an|my|this|that)\s+(?:bigger|smaller|other|next|first|second|third|new|old|little|whole|same|weirdest)\s*\.?$/i;

const OPEN_CONTRACTION_RE =
  /\b(?:that'?s|it'?s|i'?m|he'?s|she'?s|we'?re|they'?re|there'?s|who'?s|what'?s)\s*\.?$/i;

const CONDITIONAL_OR_WH_MODAL_RE =
  /\b(?:if\s+\w+\s+(?:should|would|could|might|will|can|had|have|has|did|do|were|was|are|is)|what\s+(?:would|should|could|will|did|does|is|are))\s*\.?$/i;

const PERIOD_DANGLING_CONNECTOR_RE =
  /\b(?:and|but|or|although|though|unless|until|while|whether|if|when|um|uh|er|erm|like|of|into|onto|from|without|between|through)\s*\.?$/i;

const PERIOD_DANGLING_BECAUSE_RE = /(?<!\bjust\s)\bbecause\s*\.?$/i;
const PERIOD_DANGLING_ABOUT_RE = /(?<!\b(?:talking|all)\s)\babout\s*\.?$/i;
const PERIOD_DANGLING_FOR_RE = /(?<!\b(?:it'?s|that'?s|what'?s)\s)\bfor\s*\.?$/i;
const PERIOD_DANGLING_BEFORE_RE =
  /(?<!\b(?:ever|never|that|this|it|here|there|once|twice|times|seen|been|heard|done|happened)\s)\bbefore\s*\.?$/i;

const UNPUNCTUATED_CONNECTOR_RE =
  /\b(?:and|but|or|so|because|since|while|though|although|if|when|where|whether|that|which|who|to|for|with|from|in|on|at|of|about|before|after|into|onto|the|a|an|my|your|his|her|our|their|its|this|these|those|like|well|actually|um|uh|er|erm|just|really|gonna|wanna|gotta|should|would|could|might|must|had|have|has|was|were|is|are|am)\s*$/i;

const SHORT_DANGLING_FRAG_RE =
  /^(?:(?:um|uh|so|well|like|and|but|or|wait|actually|alright|okay|ok|yeah)[,\s]+)*(?:had|have|has|should|would|could|might|was|were|is|are|am|did|do|does|um|uh|er|erm|like|so|well|wait|and|but|or|because|if|when|to|for|with|of|in|on|at|about|before|after|the|a|an|my|that|this)\s*[.?!]*$/i;

/**
 * True when `transcript` ends mid-clause or mid-word-search, even if streaming STT
 * auto-inserted a trailing period or question mark during a 1.0-1.3 s thinking pause.
 */
export function isIncompleteMidThoughtClause(transcript: string): boolean {
  const clean = transcript.trim().replace(/["')\]]+$/, '');
  if (!clean) return false;
  if (
    TRAILING_OPEN_PUNCT_RE.test(clean) ||
    WORD_SEARCH_STALL_RE.test(clean) ||
    DETERMINER_TRAILING_RE.test(clean) ||
    DETERMINER_MODIFIER_RE.test(clean) ||
    OPEN_CONTRACTION_RE.test(clean) ||
    CONDITIONAL_OR_WH_MODAL_RE.test(clean) ||
    PERIOD_DANGLING_CONNECTOR_RE.test(clean) ||
    PERIOD_DANGLING_BECAUSE_RE.test(clean) ||
    PERIOD_DANGLING_ABOUT_RE.test(clean) ||
    PERIOD_DANGLING_FOR_RE.test(clean) ||
    PERIOD_DANGLING_BEFORE_RE.test(clean) ||
    SHORT_DANGLING_FRAG_RE.test(clean)
  ) {
    return true;
  }
  return UNPUNCTUATED_CONNECTOR_RE.test(clean);
}
