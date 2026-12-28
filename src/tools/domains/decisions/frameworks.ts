/**
 * Pure static decision frameworks data for the `decisions` domain.
 *
 * @module tools/domains/decisions/frameworks
 */

export const DECISION_FRAMEWORKS = {
  '10-10-10': {
    name: '10-10-10 Rule',
    description: 'Consider impact across time horizons',
    questions: [
      'How will you feel about this decision in 10 minutes?',
      'How will you feel about this decision in 10 months?',
      'How will you feel about this decision in 10 years?',
    ],
    insight: 'This helps distinguish between short-term discomfort and long-term regret.',
  },
  'regret-minimization': {
    name: 'Regret Minimization Framework',
    description: 'What will 80-year-old you think?',
    questions: [
      'Imagine yourself at 80, looking back on your life.',
      'Which choice will you regret NOT making?',
      'What would you tell your younger self to do?',
    ],
    insight:
      "Jeff Bezos used this to decide to start Amazon. Our biggest regrets are usually things we didn't do.",
  },
  reversibility: {
    name: 'Reversibility Test',
    description: 'Is this a one-way door or two-way door?',
    questions: [
      "If this doesn't work out, can you reverse it or recover?",
      "What's the cost of being wrong?",
      'Is this a decision you can iterate on, or is it final?',
    ],
    insight:
      'Two-way doors (reversible decisions) can be made quickly. One-way doors (irreversible) deserve more deliberation.',
  },
  'pre-mortem': {
    name: 'Pre-Mortem Analysis',
    description: 'Imagine it failed - why?',
    questions: [
      "It's one year from now and this decision was a disaster. What happened?",
      'What are the most likely reasons for failure?',
      'What warning signs might you have ignored?',
    ],
    insight: 'By imagining failure, you can often prevent it. This surfaces hidden risks.',
  },
  'values-first': {
    name: 'Values-First Decision',
    description: 'Start from what matters most',
    questions: [
      'What are your top 3-5 values relevant to this decision?',
      'How does each option align with each value?',
      'Which option best honors what you care about most?',
    ],
    insight: "When you're clear on values, many decisions become obvious.",
  },
};
