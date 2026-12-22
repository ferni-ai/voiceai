/**
 * Pure L3:expression selector for persona-distinct, D4-clean, session-anti-repeat
 * spontaneous micro-speech (tool waits, post-lookup bridges, mind-paced bridges,
 * and mid-thought pivots).
 *
 * Session-scoped Fisher-Yates bags guarantee no phrase repeats within a call
 * until the persona's full bank rotates, and never repeats back-to-back across
 * bag refills. Returns `null` when `grave` is true so casual fillers never play
 * during heavy moments.
 *
 * @module speech/spontaneous/domain/spontaneous-speech
 */
import {
  normalizeSpontaneousPersonaId,
  SPONTANEOUS_VOICE_BANKS,
  type SpontaneousSpeechKind,
} from './persona-banks.js';

interface SpontaneousSpeechRequest {
  readonly kind: SpontaneousSpeechKind;
  readonly personaId?: string | null;
  /** Session object (tracked via WeakMap) or string session ID (bounded Map). */
  readonly sessionKey?: object | string | null;
  /** When true (heavy / solemn moment), stay quietly present instead of emitting a filler. */
  readonly grave?: boolean;
  /** Deterministic RNG override for tests; defaults to Math.random. */
  readonly rng?: () => number;
}

interface SessionBagState {
  readonly bags: Map<string, string[]>;
  readonly lastSpoken: Map<string, string>;
}

const MAX_STRING_SESSIONS = 512;
const objectSessionBags = new WeakMap<object, SessionBagState>();
const stringSessionBags = new Map<string, SessionBagState>();

function createBagState(): SessionBagState {
  return { bags: new Map(), lastSpoken: new Map() };
}

function getSessionBagState(sessionKey: object | string): SessionBagState {
  if (typeof sessionKey === 'string') {
    const existing = stringSessionBags.get(sessionKey);
    if (existing) return existing;
    if (stringSessionBags.size >= MAX_STRING_SESSIONS) {
      const oldest = stringSessionBags.keys().next().value;
      if (oldest !== undefined) stringSessionBags.delete(oldest);
    }
    const created = createBagState();
    stringSessionBags.set(sessionKey, created);
    return created;
  }
  const existing = objectSessionBags.get(sessionKey);
  if (existing) return existing;
  const created = createBagState();
  objectSessionBags.set(sessionKey, created);
  return created;
}

function shuffleCopy(items: readonly string[], rng: () => number): string[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

/**
 * Picks a persona-distinct, D4-clean spontaneous micro-speech phrase without
 * repeating within the session until the persona's bank rotates.
 * Returns `null` when `grave` is true so callers stay quietly present.
 */
export function pickSpontaneousSpeech(request: SpontaneousSpeechRequest): string | null {
  if (request.grave === true) return null;
  const persona = normalizeSpontaneousPersonaId(request.personaId);
  const bank = SPONTANEOUS_VOICE_BANKS[persona][request.kind];
  const rng = request.rng ?? Math.random;

  if (!request.sessionKey) {
    const idx = Math.floor(rng() * bank.length);
    return bank[idx] ?? bank[0]!;
  }

  const state = getSessionBagState(request.sessionKey);
  const bagKey = `${persona}:${request.kind}`;
  let bag = state.bags.get(bagKey);
  if (!bag || bag.length === 0) {
    bag = shuffleCopy(bank, rng);
    const last = state.lastSpoken.get(request.kind);
    // Avoid immediate back-to-back repeat across bag refills when bank has > 1 entries.
    if (last && bag.length > 1 && bag[bag.length - 1] === last) {
      const swapIdx = bag.length - 2;
      const tmp = bag[bag.length - 1]!;
      bag[bag.length - 1] = bag[swapIdx]!;
      bag[swapIdx] = tmp;
    }
    state.bags.set(bagKey, bag);
  }

  const chosen = bag.pop()!;
  state.lastSpoken.set(request.kind, chosen);
  return chosen;
}

/**
 * Returns every distinct phrase across all personas for a given kind.
 * Used by history scrubbers (e.g. `afterBridge`) to strip past bridges cleanly.
 */
export function allSpontaneousPhrasesForKind(kind: SpontaneousSpeechKind): readonly string[] {
  const seen = new Set<string>();
  for (const bank of Object.values(SPONTANEOUS_VOICE_BANKS)) {
    for (const phrase of bank[kind]) seen.add(phrase);
  }
  return [...seen];
}

/** Clears string-keyed session anti-repeat state when a call ends or in tests. */
export function resetSpontaneousSpeechSession(sessionKey: string): void {
  stringSessionBags.delete(sessionKey);
}
