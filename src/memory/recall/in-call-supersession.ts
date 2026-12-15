/**
 * Session-scoped in-call contradiction & life-update supersession overlay.
 *
 * Marks outdated facts and ontology relations `invalidAt = now` & `supersededAt = now`
 * mid-call without mutating stored history, suppressing stale facts on subsequent
 * turns while keeping them queryable when `asksAboutPast(userText)` is true.
 * Pure, synchronous, zero network calls, zero PII logging.
 *
 * @module memory/recall/in-call-supersession
 */

import type { Env } from '../../config/env-flag.js';
import {
  categoryOfKey,
  detectUtteranceUpdates,
  factKeyOf,
  findMatchingOntologyIds,
  matchesTargetFact,
  normKey,
  normSubject,
  otherPlaceKey,
  projectOntologyOverlay,
  specificHintWords,
  type DetectedUtteranceUpdate,
  type InCallFactUpdate,
  type InCallSupersessionEntry,
  type UpdateCategory,
} from './in-call-utterance-updates.js';
import type { RecallFact, RecallSnapshot } from './session-recall.js';

export interface InCallSupersessionOverlay {
  observeUtterance: (
    snapshot: RecallSnapshot,
    userText: string,
    now?: number
  ) => readonly InCallSupersessionEntry[];
  supersedeFact: (
    snapshot: RecallSnapshot,
    update: InCallFactUpdate,
    now?: number
  ) => readonly InCallSupersessionEntry[];
  supersedeOntology: (ontologyId: string, now?: number, category?: UpdateCategory) => void;
  project: (snapshot: RecallSnapshot) => RecallSnapshot;
  supersededFactIds: () => ReadonlySet<string>;
  supersededOntologyIds: () => ReadonlySet<string>;
  entries: () => readonly InCallSupersessionEntry[];
}

interface OverlayState {
  readonly supFacts: Map<string, string>;
  readonly supOnt: Map<string, string>;
  readonly added: RecallFact[];
  readonly logEntries: InCallSupersessionEntry[];
}

export function inCallSupersessionEnabled(env: Env = process.env): boolean {
  return env.IN_CALL_SUPERSESSION === 'on';
}

function recordMark(
  state: OverlayState,
  kind: 'fact' | 'ont',
  id: string,
  meta: { invalidAt: string; category: UpdateCategory; replacement?: RecallFact }
): InCallSupersessionEntry {
  (kind === 'fact' ? state.supFacts : state.supOnt).set(id, meta.invalidAt);
  const entry: InCallSupersessionEntry = {
    ...(kind === 'fact' ? { supersededFactId: id } : { supersededOntologyId: id }),
    invalidAt: meta.invalidAt,
    category: meta.category,
    ...(meta.replacement ? { replacement: meta.replacement } : {}),
  };
  state.logEntries.push(entry);
  return entry;
}

function addFactOnce(state: OverlayState, fact: RecallFact): void {
  const id = factKeyOf(fact);
  if (!state.added.some((f) => factKeyOf(f) === id)) state.added.push(fact);
}

function applyFactUpdate(
  state: OverlayState,
  snapshot: RecallSnapshot,
  u: InCallFactUpdate,
  now: number
): InCallSupersessionEntry[] {
  const invalidAt = new Date(now).toISOString();
  const category = u.category ?? categoryOfKey(u.key);
  const repl: RecallFact = {
    entity: u.entity,
    key: u.key,
    value: u.value,
    confidence: u.confidence ?? 0.95,
    extractedAt: invalidAt,
    validAt: invalidAt,
  };
  const meta = { invalidAt, category, replacement: repl };
  const newId = factKeyOf(repl);
  const out: InCallSupersessionEntry[] = [];
  if (u.supersedesFactId && u.supersedesFactId.toLowerCase() !== newId) {
    out.push(recordMark(state, 'fact', u.supersedesFactId.toLowerCase(), meta));
  } else {
    const [subj, key] = [normSubject(u.entity), normKey(u.key)];
    for (const f of [...snapshot.facts, ...state.added]) {
      const fid = factKeyOf(f);
      if (fid === newId || state.supFacts.has(fid) || normSubject(f.entity) !== subj) continue;
      if (otherPlaceKey(f.key, u.key)) continue;
      if (normKey(f.key) === key || matchesTargetFact(f, category)) {
        out.push(recordMark(state, 'fact', fid, meta));
      }
    }
  }
  if (u.supersedesOntologyId) out.push(recordMark(state, 'ont', u.supersedesOntologyId, meta));
  addFactOnce(state, repl);
  return out;
}

function applyUtteranceUpdate(
  state: OverlayState,
  snapshot: RecallSnapshot,
  u: DetectedUtteranceUpdate,
  invalidAt: string
): InCallSupersessionEntry[] {
  const hints = specificHintWords(u.oldHint, u.category);
  const repl: RecallFact | undefined = u.newValue
    ? {
        entity: 'Speaker',
        key: u.key,
        value: u.newValue,
        confidence: 0.95,
        extractedAt: invalidAt,
        validAt: invalidAt,
      }
    : undefined;
  const meta = { invalidAt, category: u.category, ...(repl ? { replacement: repl } : {}) };
  const newId = repl ? factKeyOf(repl) : '';
  const out: InCallSupersessionEntry[] = [];
  for (const f of [...snapshot.facts, ...state.added]) {
    const fid = factKeyOf(f);
    if (fid === newId || state.supFacts.has(fid) || otherPlaceKey(f.key, u.key)) continue;
    if (
      (u.category === 'schedule' || normSubject(f.entity) === 'self') &&
      matchesTargetFact(f, u.category, hints)
    ) {
      out.push(recordMark(state, 'fact', fid, meta));
    }
  }
  for (const oid of findMatchingOntologyIds(snapshot.ontologySnapshot, u, hints, state.supOnt)) {
    out.push(recordMark(state, 'ont', oid, meta));
  }
  if (repl) addFactOnce(state, repl);
  return out;
}

function projectSnapshot(state: OverlayState, snapshot: RecallSnapshot): RecallSnapshot {
  if (state.supFacts.size === 0 && state.supOnt.size === 0 && state.added.length === 0)
    return snapshot;
  const seen = new Set<string>();
  const facts: RecallFact[] = [];
  for (const f of [...snapshot.facts, ...state.added]) {
    const id = factKeyOf(f);
    if (seen.has(id)) continue;
    seen.add(id);
    const closedAt = state.supFacts.get(id);
    facts.push(
      closedAt ? { ...f, invalidAt: closedAt, supersededAt: closedAt, validityState: 'past' } : f
    );
  }
  const ontologySnapshot = projectOntologyOverlay(snapshot.ontologySnapshot, state.supOnt);
  return { ...snapshot, facts, ...(ontologySnapshot ? { ontologySnapshot } : {}) };
}

/** Creates an isolated, session-scoped mid-call contradiction overlay. */
export function createInCallOverlay(): InCallSupersessionOverlay {
  const state: OverlayState = { supFacts: new Map(), supOnt: new Map(), added: [], logEntries: [] };
  return {
    observeUtterance: (snapshot, userText, now = Date.now()) => {
      const at = new Date(now).toISOString();
      return detectUtteranceUpdates(userText).flatMap((u) =>
        applyUtteranceUpdate(state, snapshot, u, at)
      );
    },
    supersedeFact: (snapshot, update, now = Date.now()) =>
      applyFactUpdate(state, snapshot, update, now),
    supersedeOntology: (id, now = Date.now(), category = 'general') => {
      recordMark(state, 'ont', id, { invalidAt: new Date(now).toISOString(), category });
    },
    project: (snapshot) => projectSnapshot(state, snapshot),
    supersededFactIds: () => new Set(state.supFacts.keys()),
    supersededOntologyIds: () => new Set(state.supOnt.keys()),
    entries: () => [...state.logEntries],
  };
}

/** Observes optional turn text and projects a `RecallSnapshot` through the active in-call overlay. */
export function applyInCallOverlay(
  snapshot: RecallSnapshot,
  overlay: InCallSupersessionOverlay,
  userText?: string,
  now = Date.now()
): RecallSnapshot {
  if (userText) overlay.observeUtterance(snapshot, userText, now);
  return overlay.project(snapshot);
}
