/**
 * Whether a hint's text was written for a person to read.
 *
 * The agent's hint payloads have carried text that was never meant for the
 * screen: the memory prompt block ("[MEMORY CONTEXT - Use naturally if
 * relevant] • (possible) ..."), a detector's regex source, and snake_case keys
 * such as "user_reflection". A whisper shows nothing rather than any of those.
 */
const PROMPT_MARKUP = /\[[A-Z][A-Z _-]{3,}\]/; // [MEMORY CONTEXT ...], [PROACTIVE MEMORY OPPORTUNITY]
const CONFIDENCE_TAG = /\((?:certain|likely|possible)\)/i;
const REGEX_SOURCE = /\\[bswdBSWD]|\(\?[:=!<]|[|^$]\)|\[\^/;
const MACHINE_KEY = /^[a-z]+(?:_[a-z]+)+$/;

export function isReadableHint(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed === '') return false;
  return (
    !PROMPT_MARKUP.test(trimmed) &&
    !CONFIDENCE_TAG.test(trimmed) &&
    !REGEX_SOURCE.test(trimmed) &&
    !MACHINE_KEY.test(trimmed)
  );
}
