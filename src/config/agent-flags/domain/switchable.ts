/**
 * Which agent flags the dev switchboard may flip, to which values, and what the
 * agent resolves each one to (docs/plans/2026-11-16-dev-flag-switchboard.md,
 * "Which flags").
 *
 * The list is the per-file flags (src/config/flags/<NAME>.ts), read from the
 * generated barrel, so a new flag file shows up without an edit here. Only a
 * flag whose default is on, off or shadow can be switched; the numeric config
 * flags are listed read-only. Every other agent secret (API keys, tokens, the
 * older manifest entries such as ALLOW_PRODUCTION_DATA) is outside the list, so
 * no denylist is needed.
 *
 * A flag's modes are the words its reader acts on, so the page never shows or
 * sends a value the agent would read as something else: flagModeOf flags take
 * off, shadow and on; flags read straight from env take their reader's own
 * words (VALUE_OVERRIDES); every other switchable flag takes off and on.
 *
 * @module config/agent-flags/domain/switchable
 */
import { flagModeOf, flagOn } from '../../env-flag.js';
import { FLAG_MANIFEST, type FlagName } from '../../flag-manifest.js';
import type { FlagSpec } from '../../flag-spec.js';
import * as FLAG_FILES from '../../flags/index.generated.js';

/** Every word some flag reader acts on (reports, defer, decision, sample: one reader each). */
type FlagValue = 'on' | 'off' | 'shadow' | 'live' | 'defer' | 'reports' | 'decision' | 'sample';

export interface SwitchableFlag {
  readonly name: string;
  readonly kind: FlagSpec['kind'];
  readonly owner: FlagSpec['owner'];
  readonly default: string;
  readonly switchable: boolean;
  readonly modes: readonly FlagValue[];
}

/**
 * Per-file flags read with flagModeOf, so shadow means something to the agent.
 * The test fails when a new flagModeOf('NAME' read appears for a flag not
 * listed here.
 */
const SHADOW_CAPABLE: ReadonlySet<string> = new Set([
  'CRISIS_EVENT_RECORD',
  'CRISIS_QUIET_FROM_GATE',
  'CRISIS_SCRIPT_IMMINENT_READ',
  'MEMORY_ONE_STORE',
  'MEMORY_RECOGNITION_SOUND',
  'MEMORY_SPEECH_GROUNDED',
  'MINOR_CARE',
  'REFINE_FACTS_CALLER_BACKED',
  'SIGN_OFF_TUNE',
  'SMS_CRISIS_SCREEN',
  'SOUND_CONDUCTOR',
]);

const ON_OFF: readonly FlagValue[] = Object.freeze(['off', 'on']);
const WITH_SHADOW: readonly FlagValue[] = Object.freeze(['off', 'shadow', 'on']);
const SHADOW_LIVE: readonly FlagValue[] = Object.freeze(['off', 'shadow', 'live']);
const OFF_SHADOW: readonly FlagValue[] = Object.freeze(['off', 'shadow']);
const NONE: readonly FlagValue[] = Object.freeze([]);

/**
 * Per-file flags whose reader parses the env value itself rather than through
 * flagOn or flagModeOf, mapped to the exact words that reader acts on (its
 * default included). Any other value falls back to the default in every one of
 * these readers, which is what resolvedValue reports. The test fails when a
 * new direct env read appears for a switchable flag not listed here.
 */
const VALUE_OVERRIDES: Readonly<Record<string, readonly FlagValue[]>> = Object.freeze({
  ATTUNE_LEDGER: ON_OFF, // turn-attunement.ts, === 'on'
  BARGE_IN_SOFT_PAUSE: ON_OFF, // barge-in-soft-pause.ts, !== 'on'
  CALL_TELEMETRY: Object.freeze<FlagValue[]>(['off', 'on', 'reports']), // call-telemetry-store.ts
  // crisis-classifier-only(-live).ts; live is held (logs, changes nothing) outside tests
  CRISIS_CLASSIFIER_HEAVY_FEELINGS: ON_OFF, // crisis-heavy-feelings.ts, === 'on'
  CRISIS_CLASSIFIER_NERVE_IDIOMS: ON_OFF, // crisis-nerve-idioms.ts, trimmed lower case === 'on'
  CRISIS_CLASSIFIER_ONLY_CHECKIN: OFF_SHADOW,
  CRISIS_CLASSIFIER_SECOND_READ: WITH_SHADOW, // crisis-classifier-v3.ts
  CRISIS_CLASSIFIER_TASK_PLACE: ON_OFF, // crisis-task-place.ts, trimmed lower case === 'on'
  CRISIS_COMPANION_EXCLUDES_OWN_LINE: ON_OFF, // crisis-companion-own-line.ts, === 'on'
  CRISIS_CONFIRMED_CALL_RISK: WITH_SHADOW, // crisis-confirmed-risk.ts
  CRISIS_GRADED_RESPONSE: OFF_SHADOW, // crisis-graded-shadow.ts; live runs as shadow
  CRISIS_IMMINENT_NEEDS_AGREEMENT: ON_OFF, // crisis-imminent-agreement.ts
  CRISIS_MEANS_IN_HAND: SHADOW_LIVE, // crisis-means-in-hand.ts, default shadow
  CRISIS_MEANS_NOMINATE: Object.freeze<FlagValue[]>(['off', 'live']), // crisis-means-nominate.ts, live or off
  CRISIS_READ_JOINED_TURN: ON_OFF, // crisis-read-joined-turn.ts, === 'on'
  CRISIS_UNFINISHED_RELAY: ON_OFF, // crisis-unfinished-relay.ts, trimmed lower case === 'on'
  EARLY_WARNING_STT_FORMS: WITH_SHADOW, // phrase-match.ts, resolveShadowMode
  EARLY_WARNING_WORD_BOUNDARY: ON_OFF, // phrase-match.ts
  EXTRACTION_CONTEXT: ON_OFF, // extraction-moment.ts, === 'on'
  FACT_SUPERSESSION: ON_OFF, // fact-supersession.ts, === 'on'
  FACT_SWEEP: ON_OFF, // fact-sweep.ts, === 'on'
  FAST_LANE_SHADOW: Object.freeze<FlagValue[]>(['off', 'decision', 'sample']), // turn-receipt-lane.ts
  FRIEND_REPAIR: ON_OFF, // friend-repair.ts, === 'on'
  GMAIL_SEND_AS_USER: ON_OFF, // gmail-send-flag.ts, process.env[CONST] === 'on'
  INSIDE_JOKES: ON_OFF, // inside-jokes-recall.ts, === 'on'
  MEMORY_VIEW: ON_OFF, // memory-view/known.ts, === 'on'
  NAME_LIFT: ON_OFF, // name-lift.ts, === 'on'
  OPEN_LOOPS_IN_CONTEXT: ON_OFF, // open-loops-recall.ts, === 'on'
  OPENER_FOLLOW_UP: ON_OFF, // recall/opener.ts, === 'on'
  PATTERN_MIRROR_ONCE: ON_OFF, // commitment-follow-up-gate.ts, === 'on'
  PREEMPT_STABLE_CONTEXT: Object.freeze<FlagValue[]>(['off', 'on', 'defer']), // preempt-stable-context.ts
  RECALL_EPISODES: ON_OFF, // recall/episodes.ts, === 'on'
  RECALL_PEOPLE: ON_OFF, // recall/people.ts, === 'on'
  RECALL_RARE_WORDS: ON_OFF, // recall/rare-words.ts, === 'on'
  RECALL_SUMMARIES: ON_OFF, // recall/call-summaries.ts, === 'on'
  REMEMBER_MOMENT: ON_OFF, // remember-moment.ts, trimmed lower case === 'on'
  SAFETY_WHOLE_WORD_SITES: WITH_SHADOW, // safety-whole-word.ts, resolveShadowMode
  SELF_VOICE_GATE: OFF_SHADOW, // self-voice-gate/session-gate.ts
  SEMANTIC_RECALL: ON_OFF, // semantic-recall.ts, === 'on'
  SESSION_OWN_VOICE: ON_OFF, // spoken-voice.ts, === 'on'
  SEXUAL_READ_ADULT_CLASSES: ON_OFF, // sexual-boundary.ts, trimmed lower case === 'on'
  SILENT_CALL_SKIP_PROFILE: ON_OFF, // silent-call.ts, === 'on'
  STREAK_FROM_SUMMARIES: ON_OFF, // conversation-days.ts, === 'on'
  THEORY_OF_MIND: ON_OFF, // theory-of-mind/after-call.ts, === 'on'
  THIRD_PARTY_SELF_HARM: SHADOW_LIVE, // crisis-who.ts
});

/**
 * Direct readers that compare the env value as is (=== 'on', no trim or
 * lower-case), so ' on' or 'ON' leaves them at the default. The test fails when
 * a flag compared that way resolves as if normalised.
 */
const STRICT_READERS: ReadonlySet<string> = new Set([
  'ATTUNE_LEDGER',
  'BARGE_IN_SOFT_PAUSE',
  'CRISIS_READ_JOINED_TURN',
  'EXTRACTION_CONTEXT',
  'FACT_SUPERSESSION',
  'FACT_SWEEP',
  'FRIEND_REPAIR',
  'GMAIL_SEND_AS_USER',
  'INSIDE_JOKES',
  'MEMORY_VIEW',
  'NAME_LIFT',
  'OPEN_LOOPS_IN_CONTEXT',
  'OPENER_FOLLOW_UP',
  'PATTERN_MIRROR_ONCE',
  'RECALL_EPISODES',
  'RECALL_PEOPLE',
  'RECALL_RARE_WORDS',
  'RECALL_SUMMARIES',
  'SEMANTIC_RECALL',
  'SESSION_OWN_VOICE',
  'SILENT_CALL_SKIP_PROFILE',
  'STREAK_FROM_SUMMARIES',
  'THEORY_OF_MIND',
]);

/** Words a direct reader maps to another of its words instead of the default. */
const READER_ALIASES: ReadonlyMap<string, ReadonlyMap<string, FlagValue>> = new Map([
  ['CRISIS_CLASSIFIER_ONLY_CHECKIN', new Map<string, FlagValue>([['live', 'shadow']])],
  ['CRISIS_GRADED_RESPONSE', new Map<string, FlagValue>([['live', 'shadow']])],
]);

const SWITCHABLE_DEFAULTS: ReadonlySet<string> = new Set<FlagValue>(['on', 'off', 'shadow']);

function modesOf(name: string, switchable: boolean): readonly FlagValue[] {
  if (!switchable) return NONE;
  if (Object.hasOwn(VALUE_OVERRIDES, name)) return VALUE_OVERRIDES[name] ?? NONE;
  return SHADOW_CAPABLE.has(name) ? WITH_SHADOW : ON_OFF;
}

function describeFlag(name: string, spec: FlagSpec): SwitchableFlag {
  const switchable = SWITCHABLE_DEFAULTS.has(spec.default);
  return Object.freeze({
    name,
    kind: spec.kind,
    owner: spec.owner,
    default: spec.default,
    switchable,
    modes: modesOf(name, switchable),
  });
}

const FLAG_SPECS: Readonly<Record<string, FlagSpec>> = FLAG_FILES;

const AGENT_FLAGS: readonly SwitchableFlag[] = Object.freeze(
  Object.entries(FLAG_SPECS)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, spec]) => describeFlag(name, spec))
);

const BY_NAME: ReadonlyMap<string, SwitchableFlag> = new Map(AGENT_FLAGS.map((f) => [f.name, f]));

/** Every per-file flag, sorted by name; computed once and frozen. */
export function agentFlags(): readonly SwitchableFlag[] {
  return AGENT_FLAGS;
}

const isFlagName = (name: string): name is FlagName => Object.hasOwn(FLAG_MANIFEST, name);

/**
 * A directly read flag's value: one of its reader's words, an alias of one, or
 * the default. Normalised the way the reader does it (strict readers not at all).
 */
function readerWord(flag: SwitchableFlag, raw: string | undefined): string {
  const word = (STRICT_READERS.has(flag.name) ? raw : raw?.trim().toLowerCase()) ?? '';
  return (
    flag.modes.find((m) => m === word) ?? READER_ALIASES.get(flag.name)?.get(word) ?? flag.default
  );
}

/**
 * The value the agent runs with for a per-file flag whose env value is raw, as
 * its reader resolves it: a directly read flag gets its reader's word (or the
 * default for any word it ignores), a flagModeOf flag what flagModeOf returns,
 * any other switchable flag what flagOn returns, and a numeric config flag the
 * raw value or its default. A name that is not a per-file flag gets '', never raw.
 */
export function resolvedValue(name: string, raw: string | undefined): string {
  const flag = BY_NAME.get(name);
  if (!flag || !isFlagName(name)) return '';
  const env = { [name]: raw };
  if (!flag.switchable) return raw?.trim() || flag.default;
  if (Object.hasOwn(VALUE_OVERRIDES, name)) return readerWord(flag, raw);
  if (SHADOW_CAPABLE.has(name)) return flagModeOf(name, env);
  return flagOn(name, env) ? 'on' : 'off';
}
