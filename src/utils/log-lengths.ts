/**
 * What a log line may carry of a tool's text arguments: how long each is, never the words.
 * The model fills a tool's arguments from what the caller said ("remind me to call my aunt
 * about her test results"), so the text itself stays out of every log message and field
 * (#4618). `lengthsOf({ topic, reason })` is `{ topicLength: 9, reasonLength: 0 }`.
 *
 * @module utils/log-lengths
 */

/** Each text's length under `<key>Length`; a missing text is 0. */
export function lengthsOf(
  texts: Readonly<Record<string, string | null | undefined>>
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(texts).map(([key, text]) => [`${key}Length`, text?.length ?? 0])
  );
}
