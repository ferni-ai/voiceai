/**
 * PERSONA_TOOLSETS data: the tools each persona holds on top of the shared core
 * (persona-toolsets.ts), in priority order. When a caller's team leaves too few
 * slots, tools drop from the end of `head`, then of `beat`.
 *
 * - `beat`: the tools of the persona's beat (docs/plans/2026-10-29-specialist-beats.md),
 *   taken from its SPECIALIST_TOOL_SETS list, which also gives their domains.
 * - `head`: what callers most ask this persona for. Prod tool counts
 *   (TOOL_USAGE) are per session, not per persona, so v1 is hand-picked: Ferni's
 *   from prod calls 2026-10-04..18 (same-turn-tools-config.ts,
 *   scripts/tool-retrieval/eval-choice.ts HEAD), a specialist's from its own list.
 *   Rebuilding them monthly from each persona's calls is later work.
 *
 * Every name is a registered tool in the domain it resolves to
 * (persona-toolsets.test.ts). A persona without an entry gets Ferni's.
 *
 * @module agents/multi-agent/persona-toolset-picks
 */
import type { ToolDomain } from '../../tools/registry/index.js';

export interface PersonaToolPicks {
  readonly beat: readonly string[];
  readonly head: readonly string[];
}

/** Ferni's head tools that no other tool list names, with their domains. */
export const FERNI_HEAD_DOMAINS: Readonly<Record<string, ToolDomain>> = {
  getFunFact: 'simple-utilities',
  addRelationship: 'information',
  getSleepSummary: 'wellness',
};

/**
 * FERNI_ASSISTANT_CORE (off by default): the to-do, commitment and goal tools lead Ferni's head,
 * with their domains. Ferni handles every assistant ask himself
 * (docs/plans/2026-11-16-assistant-core.md, decision 1), but his head held only reminders and
 * the calendar, so "put the dry cleaning on my list" had no tool. In priority order: a full team
 * leaves Ferni four head slots, so the last of these go first, then nothing else of his head is
 * left (setReminder stays in the shared core). updateTask is built only with TASK_EDITS on; the
 * set skips it otherwise.
 */
export const FERNI_ASSISTANT_CORE_TOOLS: Readonly<Record<string, ToolDomain>> = {
  addTask: 'productivity',
  getTasks: 'productivity',
  completeTask: 'productivity',
  recordCommitment: 'productivity',
  manageGoal: 'life-planning',
  updateTask: 'productivity',
};

/**
 * ERRANDS (off by default): the booking tools that start an errand, and answerErrand, which takes
 * the owner's yes, no or stop on it (docs/plans/2026-12-28-errands-end-to-end.md). Ferni runs
 * errands himself, so they lead his head after the assistant core.
 */
export const FERNI_ERRAND_TOOLS: Readonly<Record<string, ToolDomain>> = {
  answerErrand: 'concierge',
  makeRestaurantReservation: 'concierge',
  scheduleHealthcareAppointment: 'concierge',
  getServiceQuotes: 'concierge',
};

/** Ferni's head with `first` ahead of the rest of it, so the cap trims the rest before them. */
export function withHeadFirst(
  first: Readonly<Record<string, ToolDomain>>,
  head: readonly string[]
): readonly string[] {
  const lead = Object.keys(first);
  return [...lead, ...head.filter((name) => !lead.includes(name))];
}

/** Ferni's head with the assistant-core tools first, so the cap trims the rest of it before them. */
export function withAssistantCore(head: readonly string[]): readonly string[] {
  return withHeadFirst(FERNI_ASSISTANT_CORE_TOOLS, head);
}

/** Education and calculators, no securities picks (specialist-tool-sets.ts MONEY_EDUCATION). */
const MONEY_EDUCATION: PersonaToolPicks = {
  beat: ['financeEducation', 'explainConcept', 'investmentCalc', 'retirementReadiness'],
  head: [
    'savingsCalc',
    'debtPayoff',
    'budgetPlanner',
    'calculateFIRE',
    'getCrashPerspective',
    'emotionalSupport',
  ],
};

/** By canonical persona id. */
export const PERSONA_TOOL_PICKS: Readonly<Record<string, PersonaToolPicks>> = {
  // Friend and coordinator: the people in your life, plans, small delights. Beats go to teammates.
  ferni: {
    beat: [],
    head: [
      'getContactInfo',
      'manageContact',
      'getCalendarToday',
      'createCalendarEvent',
      'getReminders',
      'tellJoke',
      'getFunFact',
      'quickText',
      'addRelationship',
      'whatCanYouDo',
      'getSleepSummary', // last: OURA_SLEEP_TOOL on displaces no tool held before (#3242)
    ],
  },
  'maya-santos': {
    beat: ['createHabit', 'logHabitCompletion', 'getHabits', 'habitCheckIn'],
    head: [
      'habitSetback',
      'implementationIntention',
      'celebrateTinyWin',
      'logExercise',
      'analyzeSleepPattern',
      'budgetPlanner',
      'getSleepSummary', // last: OURA_SLEEP_TOOL on displaces no tool held before (#3242)
    ],
  },
  'alex-chen': {
    beat: ['addTask', 'getTasks', 'recordCommitment', 'getCommitments'],
    head: [
      'completeTask',
      'getCalendarToday',
      'createCalendarEvent',
      'getReminders',
      'draftMessage',
      'prepareHardConversation',
    ],
  },
  'jordan-taylor': {
    beat: ['manageMilestone', 'manageGoal', 'clarifyCareerGoals', 'planCareerTransition'],
    head: [
      'goalsSummary',
      'annualPlan',
      'practiceInterview',
      'researchSalary',
      'trackJobApplication',
      'planMove',
    ],
  },
  'nayan-patel': {
    beat: ['companionInGrief', 'processGrief', 'clarifyValues', 'explorePurpose'],
    head: [
      'sitWithBigQuestion',
      'noticeThisMoment',
      'anniversarySupport',
      'getDefusionTechnique',
      'holdParadox',
      'recordContemplativePractice',
    ],
  },
  'peter-john': {
    beat: ['discoverPattern', 'synthesizeResearch', 'verifyClaim', 'backgroundResearch'],
    head: [
      'explainConcept',
      'findCounterArguments',
      'getBaseRate',
      'crossDomainConnection',
      'budgetPlanner',
      'savingsCalc',
    ],
  },
  'john-bogle': MONEY_EDUCATION,
  'joel-dickson': MONEY_EDUCATION,
};
