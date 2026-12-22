/**
 * D4-clean, persona-distinct, session-anti-repeat barge-in yield phrases
 * (NATURAL_COURSE_CHANGE=on).
 *
 * Replaces em-dash legacy barge-in strings ('Oh—', 'Sorry—', 'Right—', 'Ah—')
 * and stateless Math.random() picks with persona-authentic spoken yields and
 * per-session shuffled-bag anti-repetition.
 *
 * @module speech/graceful-interrupt/course-change-yields
 */

type InterruptKind = 'soft' | 'hard';

interface YieldBank {
  readonly soft: readonly string[];
  readonly hard: readonly string[];
}

const PERSONA_COURSE_CHANGE_YIELDS: Readonly<Record<string, YieldBank>> = {
  ferni: {
    soft: ['Oh, go ahead.', 'Yeah, go on.', "Mm, I'm listening.", 'All yours.'],
    hard: ['Go right ahead.', 'Yeah, tell me.', 'Sorry, you go first.'],
  },
  'maya-santos': {
    soft: ["Go on, I'm with you.", "Mm, I'm listening.", 'Of course, go ahead.', 'Tell me.'],
    hard: ['Sorry about that, go on.', "I'm listening, take it.", 'Go right ahead.'],
  },
  'alex-chen': {
    soft: ['Go ahead.', 'Yeah, jump in.', 'All yours.', 'Listening.'],
    hard: ['Go ahead, shoot.', 'My bad, you go.', 'Floor is yours.'],
  },
  'jordan-taylor': {
    soft: ['Oh, jump in.', 'Yeah, go for it.', 'All yours.', 'Go ahead.'],
    hard: ['Oh, my bad, go ahead.', "You go, I'm listening.", 'Jump right in.'],
  },
  'peter-john': {
    soft: ['Please, go on.', 'Yes, go ahead.', 'By all means.', 'Listening.'],
    hard: ['Of course, please continue.', 'My apologies, go ahead.', 'Please, carry on.'],
  },
  'nayan-patel': {
    soft: ['Please, go on.', "Yes, I'm listening.", 'Go right ahead.', 'Continue.'],
    hard: ['Please continue.', 'My apologies, please go on.', "I'm right with you, go ahead."],
  },
  'joel-dickson': {
    soft: ['Go right ahead.', 'Yes, go on.', 'All yours.', 'Listening.'],
    hard: ['Of course, go ahead.', 'Sorry, please continue.', 'You go first.'],
  },
};

interface SessionYieldState {
  readonly bags: Map<string, string[]>;
  readonly lastSpoken: Map<string, string>;
}

const MAX_SESSIONS = 512;
const sessionStates = new Map<string, SessionYieldState>();

function getSessionState(sessionId: string): SessionYieldState {
  const existing = sessionStates.get(sessionId);
  if (existing) return existing;
  if (sessionStates.size >= MAX_SESSIONS) {
    const oldest = sessionStates.keys().next().value;
    if (oldest !== undefined) sessionStates.delete(oldest);
  }
  const created: SessionYieldState = { bags: new Map(), lastSpoken: new Map() };
  sessionStates.set(sessionId, created);
  return created;
}

function shuffle(items: readonly string[], rng: () => number): string[] {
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
 * Picks a D4-clean, persona-distinct barge-in yield phrase without repeating
 * within the session until the persona's bank rotates (and never back-to-back).
 */
export function pickCourseChangeYield(
  personaId: string,
  interruptType: InterruptKind,
  sessionId?: string,
  rng: () => number = Math.random
): string {
  const bank = (PERSONA_COURSE_CHANGE_YIELDS[personaId] ?? PERSONA_COURSE_CHANGE_YIELDS.ferni)[
    interruptType
  ];
  if (!sessionId) {
    return bank[Math.floor(rng() * bank.length)] ?? bank[0]!;
  }
  const state = getSessionState(sessionId);
  const bagKey = `${personaId}:${interruptType}`;
  let bag = state.bags.get(bagKey);
  if (!bag || bag.length === 0) {
    bag = shuffle(bank, rng);
    const last = state.lastSpoken.get(interruptType);
    if (last && bag.length > 1 && bag[bag.length - 1] === last) {
      const swapIdx = bag.length - 2;
      const tmp = bag[bag.length - 1]!;
      bag[bag.length - 1] = bag[swapIdx]!;
      bag[swapIdx] = tmp;
    }
    state.bags.set(bagKey, bag);
  }
  const chosen = bag.pop()!;
  state.lastSpoken.set(interruptType, chosen);
  return chosen;
}
