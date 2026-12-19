/**
 * Arrival phrase tables and minimal handoff variants for Intelligent Banter.
 */

import { getPersonaFirstName } from './persona-traits.js';

const MINIMAL_ARRIVAL_QUESTIONS: Record<string, Record<string, string>> = {
  'alex-chen': {
    habits: "What's the plan?",
    calendar: 'What needs scheduling?',
    default: "What's next?",
  },
  'maya-santos': {
    calendar: "What's the goal?",
    planning: "What's the first step?",
    default: "What's the goal?",
  },
  'jordan-taylor': {
    habits: "What's the vision?",
    calendar: "What's the dream?",
    default: "What's next?",
  },
  'nayan-patel': { default: "What's on your mind?" },
  'peter-john': { default: "What's the question?" },
  ferni: { default: "What's up?" },
};

const TOPIC_QUESTIONS: Record<string, Record<string, string>> = {
  'alex-chen': {
    habits: 'What needs scheduling?',
    calendar: 'What needs organizing?',
    planning: "What's the timeline?",
    work: "What's the priority?",
    stress: 'What would help most?',
    default: 'What do we need to do?',
  },
  'maya-santos': {
    habits: 'What habit are we building?',
    planning: "What's the routine?",
    stress: "What's one small thing we can do?",
    default: "What's the goal?",
  },
  'jordan-taylor': {
    planning: "What's the milestone?",
    habits: "What's the dream behind this?",
    stress: 'What would feel like a win?',
    default: "What's the vision?",
  },
  'nayan-patel': {
    wisdom: "What's weighing on you?",
    planning: 'What matters most here?',
    stress: 'What does your heart say?',
    default: "What's on your mind?",
  },
  'peter-john': {
    research: "What's the pattern?",
    habits: "What's the data showing?",
    planning: 'What does the timeline look like?',
    default: 'What should we analyze?',
  },
  ferni: {
    stress: "What's going on?",
    default: "What's happening?",
  },
};

const REASON_RESPONSES: Record<string, Record<string, string>> = {
  'alex-chen': {
    schedule: 'I heard scheduling. Let me help.',
    calendar: 'Calendar stuff. Got it.',
    email: 'Email time. What are we sending?',
    meeting: "Meeting setup. What's the context?",
  },
  'maya-santos': {
    habit: 'Habit building! What are we creating?',
    routine: 'Routine work. Love it.',
    morning: "Morning routine? Let's design it.",
  },
  'jordan-taylor': {
    plan: 'Planning mode! What are we dreaming up?',
    goal: 'Goal setting. Exciting.',
    celebrate: 'Celebration time!',
    birthday: 'Birthday planning! Fun.',
  },
  'nayan-patel': {
    meaning: "Meaning questions. I'm here.",
    purpose: 'Purpose work. Important.',
    stuck: "Feeling stuck. Let's sit with that.",
  },
  'peter-john': {
    data: 'Data time. What are we looking at?',
    pattern: "Pattern finding. Let's see.",
    research: 'Research mode. What interests you?',
  },
};

export function getMinimalHandoff(toPersonaId: string): string {
  const name = getPersonaFirstName(toPersonaId);
  const variants = [`${name}.`, `${name}!`, `Let me get ${name}.`];
  return variants.at(Math.floor(Math.random() * variants.length)) ?? `${name}.`;
}

export function getMinimalArrival(toPersonaId: string, topicCategory: string): string {
  const personaQs = MINIMAL_ARRIVAL_QUESTIONS[toPersonaId] ?? MINIMAL_ARRIVAL_QUESTIONS.ferni;
  return personaQs?.[topicCategory] ?? personaQs?.default ?? "What's up?";
}

export function getTopicQuestion(personaId: string, topicCategory: string): string {
  const personaQuestions = TOPIC_QUESTIONS[personaId] ?? TOPIC_QUESTIONS.ferni;
  return personaQuestions?.[topicCategory] ?? personaQuestions?.default ?? "What's up?";
}

export function getReasonAcknowledgment(personaId: string, reason: string): string | null {
  const lowerReason = reason.toLowerCase();
  const personaResponses = REASON_RESPONSES[personaId];
  if (personaResponses === undefined) return null;

  for (const [keyword, response] of Object.entries(personaResponses)) {
    if (lowerReason.includes(keyword)) return response;
  }
  return null;
}
