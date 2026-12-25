/**
 * A call's turns cut into passages short enough to search and quote (RECALL_EVERY_CALL).
 *
 * @module memory/recall/said-passages
 */
import type { PassagePlace, SaidCall, SaidTurn } from '../ports/said-store.js';

const PASSAGE_CHARS = 300;
/** "Yeah." and "Sounds good." say nothing worth finding. */
const MIN_WORDS = 4;

const words = (text: string): number => text.split(/\s+/).filter(Boolean).length;

/** Where each passage of a turn is: whole sentences together up to the limit, long ones cut at a space. */
export function placesIn(turn: SaidTurn): PassagePlace[] {
  const out: PassagePlace[] = [];
  const { text } = turn;
  let from = 0;
  while (from < text.length) {
    let to = Math.min(text.length, from + PASSAGE_CHARS);
    if (to < text.length) {
      const room = text.slice(from, to);
      const sentence = Math.max(...['. ', '? ', '! '].map((end) => room.lastIndexOf(end) + 1));
      const cut = sentence > 0 ? sentence : room.lastIndexOf(' ');
      if (cut > 0) to = from + cut;
    }
    if (words(text.slice(from, to)) >= MIN_WORDS) out.push({ turn: turn.id, from, to });
    from = to;
  }
  return out;
}

/** What is embedded for a passage: when, who and the words. */
export function passageText(
  call: Pick<SaidCall, 'at'>,
  turn: SaidTurn,
  place: PassagePlace
): string {
  const who = turn.who === 'caller' ? 'I said' : 'You told me';
  return `${call.at.slice(0, 10)}, ${who}: ${turn.text.slice(place.from, place.to).trim()}`;
}
