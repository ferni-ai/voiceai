/**
 * The heartbeat thinker's planner (HEARTBEAT_SPECULATIVE_THINKER): from the caller's words so far,
 * the read-only lookups worth starting before they finish. Rules only, no model call. Each item
 * names a real tool and the arguments the reply model would pass for the same ask, so a result
 * can later be matched to the model's own call on name and arguments alone.
 *
 * Covered: the calendar (today or the week), a named person's contact card, and what the caller
 * told Ferni before about a topic or a named person. Email and money are left out on purpose:
 * reading them because the caller only mentioned them is not worth the privacy cost.
 *
 * @module agents/cognition/dual-process/speculative-plan
 */
import type {
  ReadOnlyLookupHint,
  SinglePassTurnClassification,
} from '../../../understanding/index.js';
import type { SpeculativePlanItem } from './heartbeat-thinker.js';

const WEEK = /\b(?:this|next) week\b|\btomorrow\b|\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/i;
const RELATION =
  /\bmy (?:mom|mum|mother|dad|father|sister|brother|wife|husband|partner|son|daughter|friend|boss|aunt|uncle|grandma|grandpa|cousin|neighbou?r|coach|doctor|therapist) ([A-Z][a-z]+)\b/;
const NAMED_CONTACT =
  /\b(?:(?:number|contact info|email|address) for ([A-Z][a-z]+(?: [A-Z][a-z]+)?)|([A-Z][a-z]+(?: [A-Z][a-z]+)?)'s (?:number|phone|email|address))\b/;
const RECALL_TOPIC =
  /\b(?:remember (?:when|what|about|that)|last time we talked about|did i (?:mention|tell you about)|what did i say about)\s+((?:[\w'-]+\s*){1,6})/i;

/** One lookup per tool and arguments in a turn: a changed day or name is a new lookup. */
const lookupKey = (name: string, args: Record<string, string>): string =>
  `${name}:${JSON.stringify(Object.entries(args).sort(([a], [b]) => a.localeCompare(b)))}`;

/** Up to six words, lower-cased, with no trailing filler, so the same ask gives the same topic. */
function topicOf(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\b(?:um+|uh+|like|so|and|the|a)$/u, '')
    .trim();
}

export function planSpeculativeLookups(
  classification: SinglePassTurnClassification,
  partialText: string
): readonly SpeculativePlanItem[] {
  const items: SpeculativePlanItem[] = [];
  const add = (name: string, args: Record<string, string>): void => {
    items.push({
      spec: { name, readOnly: true },
      domain: lookupKey(name, args),
      queryHint: '',
      args,
    });
  };
  const hints = new Set<ReadOnlyLookupHint>(classification.lookupHints);
  if (hints.has('calendar'))
    add(WEEK.test(partialText) ? 'getCalendarWeek' : 'getCalendarToday', {});
  const contact = NAMED_CONTACT.exec(partialText);
  const contactName = contact?.[1] ?? contact?.[2];
  if (contactName) add('getContactInfo', { name: contactName });
  const topic = RECALL_TOPIC.exec(partialText)?.[1];
  if (topic && topicOf(topic)) add('recallFromMemory', { topic: topicOf(topic) });
  const person = RELATION.exec(partialText)?.[1];
  if (person && !items.some((i) => i.args?.topic === person))
    add('recallFromMemory', { topic: person });
  return items;
}
