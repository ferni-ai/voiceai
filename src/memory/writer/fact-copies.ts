/**
 * Which canonical facts were made from one person's dynamic facts, for removing that person.
 *
 * A canonical key can lose part of a name ("Łukasz" is filed as "entity:ukasz", "Ольга Smith"
 * as "entity:smith"), so the key alone can miss them or point at another Smith. A v2 fact names
 * the dynamic facts it came from (`sourceRefs`). A v1 fact doesn't, so it is matched by the key
 * and value the writer makes from the dynamic fact, with FACT_NAMES_ANY_SCRIPT on or off.
 *
 * @module memory/writer/fact-copies
 */
import { extractSourceRefs } from '../adapters/firestore/forget-cascade-helpers.js';
import { normalizeValue, valueKey } from '../facts/fact.js';
import { mapDynamicFact } from './facts-dual-write.js';

type Data = Readonly<Record<string, unknown>>;

interface MadeFrom {
  theirs: boolean;
  others: boolean;
  /** Some source, or a v1 fact's key and value, is in no noted dynamic fact. */
  unclaimed: boolean;
  /** It names its sources, all dynamic facts, and none of them was noted. */
  orphaned: boolean;
}

export interface FactCopies {
  /** Note a dynamic fact, and whether it is about the person being removed. */
  add: (id: string, doc: Data, aboutThem: boolean) => void;
  /** Whose noted dynamic facts a canonical fact came from, and which sources no one's are. */
  madeFrom: (fact: Data) => MadeFrom;
}

/** The kind ("person" or "entity") is left out: it depends on what else the call said. */
const filedAs = (subjectId: string, value: string): string =>
  `${subjectId.replace(/^\w+:/, '')}\n${valueKey(value)}`;

/** As the writer files it under either flag setting: the fact may be from before a flag changed. */
function keysFor(id: string, doc: Data): string[] {
  const keys = [`dynamic_facts:${id}`];
  for (const FACT_NAMES_ANY_SCRIPT of ['on', 'off']) {
    const mapped = mapDynamicFact(doc, '', id, undefined, { FACT_NAMES_ANY_SCRIPT });
    if (mapped.op === 'noop' || mapped.proposal.subjectId === 'self') continue;
    const { subjectId, attribute, value } = mapped.proposal;
    keys.push(filedAs(subjectId, normalizeValue(attribute, value) ?? value));
  }
  return keys;
}

export function createFactCopies(): FactCopies {
  const theirs = new Set<string>();
  const others = new Set<string>();
  const madeFrom = (fact: Data): MadeFrom => {
    const refs = extractSourceRefs(fact).map((ref) => `${ref.collection}:${ref.id}`);
    const keys =
      refs.length > 0 ? refs : [filedAs(String(fact.subjectId ?? ''), String(fact.value ?? ''))];
    const noOnes = (k: string): boolean => !theirs.has(k) && !others.has(k);
    return {
      theirs: keys.some((k) => theirs.has(k)),
      others: keys.some((k) => others.has(k)),
      unclaimed: keys.some(noOnes),
      orphaned: refs.length > 0 && refs.every((k) => k.startsWith('dynamic_facts:') && noOnes(k)),
    };
  };
  return {
    add: (id, doc, aboutThem) => {
      for (const k of keysFor(id, doc)) (aboutThem ? theirs : others).add(k);
    },
    madeFrom,
  };
}
