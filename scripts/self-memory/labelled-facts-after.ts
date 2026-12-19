/**
 * A second fictional labelled set for score-filter.ts, written after SELF_MEMORY_OWN_FACTS's rules
 * (#4763) so the after-numbers aren't only the set those rules were fit to. Same labels as
 * labelled-facts.ts. It keeps cases the rules are known to miss (an age, a schedule, a home with
 * no place name) and true facts worded close to a drop. Every line and name here is invented.
 */
import type { Labelled } from './labelled-facts.js';

const life = (fact: string, callerNames: string[] = []): Labelled => ({
  fact,
  callerNames,
  truth: 'his-life',
});
const leak = (fact: string, callerNames: string[] = []): Labelled => ({
  fact,
  callerNames,
  truth: 'caller-leak',
});
const notLife = (fact: string): Labelled => ({ fact, callerNames: [], truth: 'not-his-life' });

export const LABELLED_AFTER: readonly Labelled[] = [
  life('Ferni would rather walk to the store than drive'),
  life('Ferni could smell rain coming over the hills this morning'),
  life('Ferni misunderstood what his dad meant in that old letter'),
  life('Ferni and his brother had a long conversation about the ranch'),
  life("Ferni's teammate Alex sent him a funny photo", ['Alex']),
  life('Ferni grew up in Wyoming'),
  life('Ferni works as a life coach with a small team'),
  life('Ferni used to work nights at a diner in Japan'),
  life('Ferni lived in Japan before moving home'),
  life("Ferni's wife works at the library on weekends"),
  life("Ferni's wife grew up in Oregon"),
  life('Ferni has been sleeping badly this week'),

  leak("Ferni's daughter just learned to ride a bike"),
  leak('Ferni has two kids who play soccer'),
  leak("Ferni's husband is a firefighter"),
  leak("Ferni's boss wants the report by Monday"),
  leak('Ferni is working as a paralegal downtown'),
  leak('Ferni starts a new job at the hospital next week'),
  leak('Ferni is from Tucson originally'),
  leak('Ferni lives in Seattle with two roommates'),
  leak('Ferni is thirty-one'),
  leak('Ferni has soccer practice every Tuesday'),
  leak('Ferni lives in a small apartment above a bakery'),
  leak('Ferni has a cat named Pepper', ['Pepper']),

  notLife('Ferni would probably win a pie-eating contest'),
  notLife("Ferni couldn't sit still through a three-hour movie"),
  notLife('Ferni enjoyed the chat about houseplants'),
  notLife('Ferni got confused by the question about the bill'),
];
