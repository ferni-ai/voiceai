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
  /(?:(?<!\b(?:can'?t|couldn'?t|the|a|to|worth)\s)\bwait|\b(?:hold on|hang on|one sec(?:ond)?|give me a sec|what'?s the word(?:\s+for)?|how do i say|let me think|before you(?:\s+answer)?|trying to|gonna|wanna|gotta))\s*[.,!?]*$/i;

const UNPUNCTUATED_WORD_SEARCH_RE = /\b(?:you know,?\s*that|kind of|sort of)\s*,?$/i;

const DETERMINER_TRAILING_RE = /\b(?:a|an|the|my|your|our|their|its)\s*\.?$/i;

const DETERMINER_MODIFIER_RE =
  /\b(?:the|a|an|my|this|that)\s+(?:bigger|smaller|other|next|first|second|third|new|old|little|whole|weirdest)\s*\.?$/i;

const OPEN_CONTRACTION_RE =
  /\b(?:that'?s|it'?s|i'?m|he'?s|she'?s|we'?re|they'?re|there'?s|who'?s|what'?s)\s*\.?$/i;

const CONDITIONAL_OR_WH_MODAL_RE =
  /\b(?:if\s+\w+\s+(?:should|would|could|might|will|can|had|have|has|did|do|were|was|are|is)|what\s+(?:would|should|could|will|did|does|is|are))\s*\.?$/i;

const PERIOD_DANGLING_CONNECTOR_RE =
  /\b(?:and|but|or|although|unless|until|while|whether|if|when|um|uh|er|erm|like|into|onto|from|without|between)\s*\.?$/i;

const PERIOD_DANGLING_OF_RE = /(?<!\b(?:kind|sort|heard|proud|sure|tired|sick)\s)\bof\s*\.?$/i;

const PERIOD_DANGLING_BECAUSE_RE = /(?<!\bjust\s)\bbecause\s*\.?$/i;
const PERIOD_DANGLING_ABOUT_RE = /(?<!\b(?:talking|all)\s)\babout\s*\.?$/i;
const PERIOD_DANGLING_FOR_RE = /(?<!\b(?:it'?s|that'?s|what'?s|that|it|this)\s)\bfor\s*\.?$/i;
const PERIOD_DANGLING_BEFORE_RE =
  /(?<!\b(?:ever|never|that|this|it|here|there|once|twice|times|seen|been|heard|done|happened)\s)\bbefore\s*\.?$/i;

const UNPUNCTUATED_CONNECTOR_RE =
  /\b(?:and|but|or|so|because|since|while|although|if|when|where|whether|that|which|who|to|for|with|from|in|on|at|of|about|before|after|into|onto|the|a|an|my|your|his|her|our|their|its|this|these|those|like|well|actually|um|uh|er|erm|just|really|gonna|wanna|gotta|should|would|could|might|must|had|have|has|was|were|is|are|am)\s*$/i;

const SHORT_DANGLING_FRAG_RE =
  /^(?:(?:um|uh|so|well|like|and|but|or|wait|actually|alright|okay|ok|yeah)[,\s]+)*(?:had|have|has|should|would|could|might|was|were|is|are|am|did|do|does|um|uh|er|erm|like|so|well|wait|and|but|or|because|if|when|to|for|with|of|in|on|at|about|before|after|the|a|an|my|that|this)\s*[.?!]*$/i;

const MID_THOUGHT_PATTERNS: readonly RegExp[] = [
  TRAILING_OPEN_PUNCT_RE,
  WORD_SEARCH_STALL_RE,
  UNPUNCTUATED_WORD_SEARCH_RE,
  DETERMINER_TRAILING_RE,
  DETERMINER_MODIFIER_RE,
  OPEN_CONTRACTION_RE,
  CONDITIONAL_OR_WH_MODAL_RE,
  PERIOD_DANGLING_CONNECTOR_RE,
  PERIOD_DANGLING_OF_RE,
  PERIOD_DANGLING_BECAUSE_RE,
  PERIOD_DANGLING_ABOUT_RE,
  PERIOD_DANGLING_FOR_RE,
  PERIOD_DANGLING_BEFORE_RE,
  SHORT_DANGLING_FRAG_RE,
  UNPUNCTUATED_CONNECTOR_RE,
];

/**
 * True when `transcript` ends mid-clause or mid-word-search, even if streaming STT
 * auto-inserted a trailing period or question mark during a 1.0-1.3 s thinking pause.
 */
export function isIncompleteMidThoughtClause(transcript: string): boolean {
  const clean = transcript.trim().replace(/["')\]]+$/, '');
  return clean.length > 0 && MID_THOUGHT_PATTERNS.some((re) => re.test(clean));
}
