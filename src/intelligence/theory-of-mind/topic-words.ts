/**
 * The words of a topic that can tie a caller's remark to it: four letters or more, minus
 * everyday words that would tie a passing remark to an old topic. Shared by the mind
 * note's told-topic reminders (note.ts) and its predictions (prediction-note.ts).
 *
 * @module intelligence/theory-of-mind/topic-words
 */

const STOP = new Set([
  ...['about', 'their', 'there', 'they', 'with', 'from', 'that', 'this', 'have', 'just', 'really'],
  // Everyday words that would tie a passing remark to an old topic ("anyway, Monday...").
  ...['today', 'tomorrow', 'yesterday', 'week', 'weekend', 'month', 'year', 'time', 'morning'],
  ...['night', 'work', 'home', 'thing', 'things', 'stuff', 'good', 'going', 'gonna', 'like'],
  ...['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
]);
export const words = (s: string): Set<string> =>
  new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9']+/)
      .filter((w) => w.length >= 4 && !STOP.has(w))
  );
