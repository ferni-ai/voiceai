/**
 * Every fact in the one store, searchable by meaning from the first turn
 * (ONE_STORE_VECTORS=on, with MEMORY_ONE_STORE=on and SEMANTIC_RECALL=on).
 *
 * Recall embedded the newest 300 facts at call start, so an older one was found only by its
 * own words. Here each fact, as a full sentence (fact-sentence.ts), has a stored vector of about
 * 1 KB. All of them load with the facts, so a search covers the whole store in memory and asks the database nothing more.
 *
 * It keeps itself up to date: facts without a vector are embedded at call start, up to
 * MAX_FRESH, and saved for next time, and vectors no fact reads as any more (changed, retired
 * or forgotten) are deleted. No writer has to know about it.
 *
 * @module memory/recall/one-store-index
 */
import { createHash } from 'crypto';
import { flagOn, type Env } from '../../config/env-flag.js';
import { withTimeout } from '../../utils/async.js';
import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { FactVectorStore, StoredFactVector } from '../ports/fact-vector-store.js';
import { factSentence, relationsOf } from './fact-sentence.js';
import { memoryOneStoreMode, oneStoreWholeRecallOn } from './one-store-reader.js';
import { factSearchModel, type RecallItem } from './semantic-recall.js';
import { factId, type RecallFact, type RecallStore } from './session-recall.js';

const log = createLogger({ module: 'OneStoreIndex' });

/** Facts embedded per call start; a store being filled for the first time takes a few calls. */
const MAX_FRESH = 300;
/** Past this the call starts without stored vectors. */
const LOAD_TIMEOUT_MS = 1500;

export function oneStoreVectorsOn(env: Env = process.env): boolean {
  return flagOn('ONE_STORE_VECTORS', env) && memoryOneStoreMode(env) === 'on';
}

/** The id a sentence's vector is stored under. */
const sentenceId = (sentence: string): string =>
  createHash('sha256').update(sentence).digest('hex').slice(0, 32);

/** A vector as int8, scaled to its largest number. Cosine is the same to about 0.001. */
export function toInt8(v: readonly number[]): Int8Array {
  const top = v.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  return Int8Array.from(v, (x) => (top === 0 ? 0 : Math.round((x / top) * 127)));
}

export interface OneStoreIndex {
  /** The store to load the snapshot from; the vectors are read beside the facts. */
  store: RecallStore;
  /** What the semantic index holds: every fact with a vector, and the newest without one. */
  items: (facts: readonly RecallFact[]) => RecallItem[];
  /** Saves the vectors just made and deletes those no fact reads as. Never throws. */
  keep: (made: ReadonlyMap<string, ArrayLike<number>>) => Promise<void>;
}

export function createOneStoreIndex(
  base: RecallStore,
  vectors: FactVectorStore,
  userId: string,
  model: Promise<string> = factSearchModel()
): OneStoreIndex {
  let stored: StoredFactVector[] = [];
  let loaded = false;
  /** By the fact's id: the sentence id it is stored under. */
  const fresh = new Map<string, string>();
  let wanted = new Set<string>();

  const load = async (): Promise<void> => {
    try {
      const [name, all] = await withTimeout(
        Promise.all([model, vectors.load(userId)]),
        LOAD_TIMEOUT_MS,
        'Fact vectors'
      );
      // Another model's vectors count as missing: keep() writes over them
      stored = all.filter((v) => v.model === name);
      loaded = true;
    } catch (error) {
      log.warn(errorFields(error), 'Fact vectors not read: the newest facts are embedded afresh');
    }
  };

  return {
    store: {
      ...base,
      facts: async (u) => base.facts(u),
      summaries: async (u) => base.summaries(u),
      ...(base.forgotten && { forgotten: async (u: string) => base.forgotten!(u) }),
      canonicalFacts: async (u) => {
        const [docs] = await Promise.all([base.canonicalFacts?.(u) ?? [], load()]);
        return docs;
      },
    },
    items(facts) {
      const relations = relationsOf(facts);
      const byId = new Map(stored.map((v) => [v.id, v.vector]));
      const out: RecallItem[] = [];
      wanted = new Set();
      for (const f of facts) {
        const text = factSentence(f, relations);
        const id = sentenceId(text);
        wanted.add(id);
        const vector = byId.get(id);
        if (vector) out.push({ id: factId(f), text, vector });
        else if (fresh.size < MAX_FRESH) {
          fresh.set(factId(f), id);
          out.push({ id: factId(f), text });
        }
      }
      return out;
    },
    async keep(made) {
      // Vectors that couldn't be read may all still be good: change nothing
      if (!loaded || wanted.size === 0) return;
      try {
        const name = await model;
        const add = [...fresh].flatMap(([fact, id]) => {
          const v = made.get(fact);
          return v ? [{ id, model: name, vector: toInt8(Array.from(v)) }] : [];
        });
        // Only when every fact was loaded can one without a fact be called stale
        const stale = oneStoreWholeRecallOn()
          ? stored.filter((v) => !wanted.has(v.id)).map((v) => v.id)
          : [];
        if (add.length > 0) await vectors.save(userId, add);
        if (stale.length > 0) await vectors.remove(userId, stale);
        log.info({ kept: stored.length, added: add.length, removed: stale.length }, 'Fact vectors');
      } catch (error) {
        log.warn(errorFields(error), 'Fact vectors not saved');
      }
    },
  };
}
