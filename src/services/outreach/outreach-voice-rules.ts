/**
 * Pure brand-hygiene rules and channel length limits for OutreachVoiceCompiler.
 *
 * @module services/outreach/outreach-voice-rules
 */

export type OutreachCompileChannel = 'sms' | 'push' | 'email' | 'in_app' | 'voicemail';

export type OutreachSurface =
  | 'morning-brief'
  | 'follow-up-texts'
  | 'reminder-texts'
  | 'proactive-channels'
  | 'calendar-briefing-job'
  | 'daily-outreach';

const CHANNEL_MAX_CHARS: Readonly<Record<OutreachCompileChannel, number>> = {
  sms: 300,
  push: 120,
  in_app: 320,
  voicemail: 500,
  email: 2000,
};

const EMOJI_REGEX =
  /[\p{Extended_Pictographic}\p{Regional_Indicator}\u{FE0E}\u{FE0F}\u{20E3}\u{2600}-\u{27BF}]/gu;

interface ForbiddenRule {
  readonly pattern: RegExp;
  readonly replacement: string;
}

const FORBIDDEN_RULES: readonly ForbiddenRule[] = [
  {
    pattern: /\b(?:virtual assistant|ai assistant|language model|as an a\.?i\.?)\b/gi,
    replacement: '',
  },
  {
    pattern:
      /\b(?:a\.i\.|ai|chat\x62ots?|assistants?|\x62ots?|algorithms?|platforms?|solu\x74ions?|func\x74ionalit(?:y|ies)|users?)\b/gi,
    replacement: '',
  },
  { pattern: /\b(?:lever\x61g|util\x69z)(?:e|ing|ed)\b/gi, replacement: 'use' },
  {
    pattern:
      /\b(?:just checking in|checking in to see|friendly reminder|as a reminder)\b[,:\-\u2013\u2014.!?]*\s*/gi,
    replacement: '',
  },
  { pattern: /\bdon'?t hesitate to reach out\b[.!?]*\s*/gi, replacement: '' },
  { pattern: /\bper my last\b[^,.!?]*[,.!?]*\s*/gi, replacement: '' },
  { pattern: /\byou missed\b/gi, replacement: 'when you are ready for' },
  { pattern: /\byou failed to\b/gi, replacement: 'whenever you want to' },
  { pattern: /\bwhy haven'?t you\b/gi, replacement: 'have you had a chance to' },
];

export function stripEmojis(text: string): string {
  return text
    .replace(EMOJI_REGEX, '')
    .replace(/\u200D/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function sanitizeForbiddenPhrases(text: string): { text: string; strippedCount: number } {
  let strippedCount = 0;
  let current = text;
  for (const { pattern, replacement } of FORBIDDEN_RULES) {
    pattern.lastIndex = 0;
    const matches = current.match(pattern);
    if (matches !== null) {
      strippedCount += matches.length;
      current = current.replace(pattern, replacement);
    }
    pattern.lastIndex = 0;
  }
  const normalized = current
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,;:]){2,}/g, '$1')
    .replace(/^[\s,.;:\-\u2013\u2014!?]+/, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return {
    text: normalized ? normalized.charAt(0).toUpperCase() + normalized.slice(1) : normalized,
    strippedCount,
  };
}

export function enforceChannelLength(
  text: string,
  channel: OutreachCompileChannel,
  maxCharsOverride?: number
): { text: string; truncated: boolean } {
  const channelLimit = CHANNEL_MAX_CHARS[channel];
  const limit =
    typeof maxCharsOverride === 'number' && maxCharsOverride > 0
      ? Math.min(channelLimit, maxCharsOverride)
      : channelLimit;
  if (text.length <= limit) return { text, truncated: false };
  const slice = text.slice(0, limit);
  const minBoundary = Math.floor(limit * 0.55);
  const sentenceEnd = Math.max(
    slice.lastIndexOf('. '),
    slice.lastIndexOf('? '),
    slice.lastIndexOf('! ')
  );
  if (sentenceEnd >= minBoundary) {
    return { text: slice.slice(0, sentenceEnd + 1).trim(), truncated: true };
  }
  const wordEnd = slice.lastIndexOf(' ');
  const cut = (wordEnd >= minBoundary ? slice.slice(0, wordEnd) : slice)
    .replace(/[\s,;:.\-\u2013\u2014]+$/, '')
    .trim();
  return { text: cut, truncated: true };
}
