/**
 * Where what was said on earlier calls is found (RECALL_EVERY_CALL). The search index holds
 * vectors and where each passage is, never its words: those are read from the call itself, so a
 * deleted transcript can't be quoted.
 *
 * @module memory/ports/said-store
 */
export interface SaidTurn {
  id: string;
  who: 'caller' | 'ferni';
  text: string;
}

export interface SaidCall {
  id: string;
  /** When the call started (ISO). */
  at: string;
  turns: SaidTurn[];
}

/** Characters `from` up to `to` of one turn. */
export interface PassagePlace {
  turn: string;
  from: number;
  to: number;
}

export interface IndexedCall {
  id: string;
  at: string;
  model: string;
  /** How many topics the caller had asked to forget when its passages were last checked. */
  topics: number;
  places: PassagePlace[];
  /** One for each place, in the same order. */
  vectors: Int8Array[];
}

export interface SaidStore {
  /** Indexed calls, newest first, read only until they hold `enough` passages. */
  indexed: (userId: string, enough: number) => Promise<IndexedCall[]>;
  /** Ids of calls that started before `before`, newest first, without hang-ups. */
  callIds: (userId: string, before: Date) => Promise<string[]>;
  /** One call's turns, in order; undefined when it is gone. */
  call: (userId: string, callId: string) => Promise<SaidCall | undefined>;
  /** One turn; undefined when it is gone. */
  turn: (userId: string, callId: string, turnId: string) => Promise<SaidTurn | undefined>;
  save: (userId: string, call: IndexedCall) => Promise<void>;
  /** Takes a call out of the index; the call itself is untouched. */
  remove: (userId: string, callId: string) => Promise<void>;
}
