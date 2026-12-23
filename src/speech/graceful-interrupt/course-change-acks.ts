/**
 * Persona-distinct acknowledgments for the start of an answer after the caller
 * changed course mid-reply (NATURAL_COURSE_CHANGE=on, and only when
 * BARGE_IN_ACK_WORDS=on lets getBargeInAcknowledgment add any word at all).
 *
 * The phrase runs at the START of the answer, after the caller has finished, so
 * it must take the new point on board ("Oh, okay.", "Got it."), never hand the
 * floor back ("Go ahead.", "I'm listening."): prod 2026-10-13, "Go ahead!Sure."
 * on most of Jordan's replies. No dashes, ellipses or markup (spoken as is), and
 * a per-session shuffled bag so a phrase does not repeat back to back.
 *
 * @module speech/graceful-interrupt/course-change-acks
 */

type InterruptKind = 'soft' | 'hard';

interface AckBank {
  readonly soft: readonly string[];
  readonly hard: readonly string[];
}

const PERSONA_COURSE_CHANGE_ACKS: Readonly<Record<string, AckBank>> = {
  ferni: {
    soft: ['Oh, okay.', 'Mm, got it.', 'Ah, okay.', 'Oh, sure.'],
    hard: ['Oh, right.', 'Okay, got it.', 'Ah, I see.'],
  },
  'maya-santos': {
    soft: ['Oh, I see.', 'Mm, okay.', 'Ah, of course.', 'Oh, got it.'],
    hard: ['Oh, I hear you.', 'Okay, I see.', 'Ah, okay.'],
  },
  'alex-chen': {
    soft: ['Got it.', 'Okay, sure.', 'Right.', 'Yep, okay.'],
    hard: ['Okay, noted.', 'Right, got it.', 'Fair enough.'],
  },
  'jordan-taylor': {
    soft: ['Oh, okay.', 'Ah, gotcha.', 'Oh, right.', 'Yeah, okay.'],
    hard: ['Oh, gotcha.', 'Okay, fair.', 'Ah, right.'],
  },
  'peter-john': {
    soft: ['Ah, I see.', 'Yes, of course.', 'Quite right.', 'Ah, understood.'],
    hard: ['Of course.', 'Understood.', 'Ah, yes, I see.'],
  },
  'nayan-patel': {
    soft: ['Ah, I see.', 'Yes, understood.', 'Mm, I follow.', 'Okay, I see.'],
    hard: ['Understood.', 'Ah, of course.', 'I see, yes.'],
  },
  'joel-dickson': {
    soft: ['Okay, I see.', 'Ah, right.', 'Mm, understood.', 'Oh, okay.'],
    hard: ['Ah, got it.', 'Right, I hear you.', 'Okay, of course.'],
  },
};

interface SessionAckState {
  readonly bags: Map<string, string[]>;
  readonly lastSpoken: Map<string, string>;
}

const MAX_SESSIONS = 512;
const sessionStates = new Map<string, SessionAckState>();

function getSessionState(sessionId: string): SessionAckState {
  const existing = sessionStates.get(sessionId);
  if (existing) return existing;
  if (sessionStates.size >= MAX_SESSIONS) {
    const oldest = sessionStates.keys().next().value;
    if (oldest !== undefined) sessionStates.delete(oldest);
  }
  const created: SessionAckState = { bags: new Map(), lastSpoken: new Map() };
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
 * Picks the persona's acknowledgment for the start of the answer, without
 * repeating within the session until the bank rotates (and never back to back).
 */
export function pickCourseChangeAck(
  personaId: string,
  interruptType: InterruptKind,
  sessionId?: string,
  rng: () => number = Math.random
): string {
  const bank = (PERSONA_COURSE_CHANGE_ACKS[personaId] ?? PERSONA_COURSE_CHANGE_ACKS.ferni)[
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
