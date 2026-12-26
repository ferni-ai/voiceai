/**
 * Difficult Conversations Wisdom & Framework Data.
 *
 * Static domain knowledge: conversation types, evidence-based frameworks
 * (NVC, DEAR MAN, Gottman Softened Startup), quotes, and common pitfalls.
 *
 * @module tools/domains/difficult-conversations/frameworks-and-wisdom
 */

export const CONVERSATION_TYPES = {
  boundary: {
    name: 'Setting a Boundary',
    description: 'Communicating limits, saying no, protecting your needs',
    common_fears: [
      'Being seen as selfish',
      'Damaging the relationship',
      "The other person's reaction",
    ],
    key_principles: [
      'Boundaries are about YOUR behavior, not controlling others',
      '"No" is a complete sentence, but explanation can help',
      'You can be kind AND firm',
      'Their reaction is not your responsibility',
    ],
  },
  repair: {
    name: 'Repairing a Rupture',
    description: 'Addressing conflict, hurt, or distance in a relationship',
    common_fears: ['Making it worse', 'Being rejected', 'Having to be vulnerable'],
    key_principles: [
      'Repair attempts matter more than perfect words',
      'Lead with your intention, not your grievance',
      'Listen to understand, not to respond',
      'Repair is a process, not a single conversation',
    ],
  },
  needs: {
    name: 'Asserting Needs',
    description: 'Asking for what you need in a relationship',
    common_fears: ['Being too needy', 'Being rejected', 'Seeming weak'],
    key_principles: [
      'Having needs is human, not weakness',
      "People can't meet needs they don't know about",
      "Ask, don't hint or expect mind-reading",
      'How you ask matters as much as what you ask',
    ],
  },
  truth: {
    name: 'Sharing a Difficult Truth',
    description: 'Revealing something that might change how someone sees you or the situation',
    common_fears: ['Judgment', 'Rejection', 'Changing the relationship'],
    key_principles: [
      "Honesty is a gift, even when it's hard",
      'The anticipation is usually worse than the reality',
      "You can't control their response, only your honesty",
      'Secrets often hurt more than truth',
    ],
  },
  ending: {
    name: 'Ending Something',
    description: 'Breaking up, quitting, ending a friendship, resigning',
    common_fears: ['Hurting them', 'Being the bad guy', 'Regret'],
    key_principles: [
      'Clarity is kindness - even when the message is hard',
      "You don't need their permission to leave",
      'A clean ending is better than a slow fade',
      'Both people deserve to move on',
    ],
  },
  life_change: {
    name: 'Announcing a Life Change',
    description: 'Coming out, changing careers, getting divorced, major decisions',
    common_fears: ['Disappointment', 'Losing the relationship', 'Being misunderstood'],
    key_principles: [
      "You don't need permission to live your truth",
      'Their adjustment is their work to do',
      'Give them time to catch up to your reality',
      "Some relationships won't survive - and that's information",
    ],
  },
  end_of_life: {
    name: 'End-of-Life Conversations',
    description: 'Talking about death, wishes, legacy with aging parents or loved ones',
    common_fears: ['Making it real', 'Upsetting them', 'Not knowing what to say'],
    key_principles: [
      "Avoiding the topic doesn't avoid death",
      'These conversations are acts of love',
      'Start with questions, not statements',
      "It's okay to have multiple conversations",
    ],
  },
};

export const CONVERSATION_FRAMEWORKS = {
  nonviolent_communication: {
    name: 'Nonviolent Communication (NVC)',
    steps: [
      {
        step: 'Observation',
        description: 'State facts without judgment',
        example: '"When I see the dishes in the sink,"',
      },
      { step: 'Feeling', description: 'Share how you feel', example: '"I feel frustrated,"' },
      {
        step: 'Need',
        description: 'Express the underlying need',
        example: '"because I need order to feel calm."',
      },
      {
        step: 'Request',
        description: 'Make a specific request',
        example: '"Would you be willing to do them before bed?"',
      },
    ],
    when_to_use: 'Asserting needs, giving feedback, addressing hurt',
  },
  dear_man: {
    name: 'DEAR MAN (DBT)',
    steps: [
      {
        step: 'Describe',
        description: 'Describe the situation factually',
        example: '"We agreed to meet at 7."',
      },
      {
        step: 'Express',
        description: 'Express your feelings',
        example: '"I felt worried when you were late."',
      },
      {
        step: 'Assert',
        description: 'Assert what you want',
        example: '"I\'d like you to text if you\'re running late."',
      },
      {
        step: 'Reinforce',
        description: 'Reinforce benefits',
        example: '"It would help me not worry."',
      },
      { step: 'Mindful', description: 'Stay focused on the goal', example: "Don't get derailed" },
      {
        step: 'Appear confident',
        description: 'Use confident body language',
        example: 'Eye contact, calm voice',
      },
      {
        step: 'Negotiate',
        description: 'Be willing to give and take',
        example: 'Find middle ground',
      },
    ],
    when_to_use: 'Assertive communication, asking for what you want',
  },
  softened_startup: {
    name: 'Softened Startup (Gottman)',
    steps: [
      {
        step: 'Start with "I"',
        description: 'Use "I" statements, not "You"',
        example: '"I feel [emotion]" not "You always [behavior]"',
      },
      {
        step: 'Describe without blame',
        description: 'State what happened neutrally',
        example: 'Facts, not interpretation',
      },
      {
        step: 'Be polite',
        description: 'Add appreciation or softening',
        example: '"I know you\'re busy, AND [request]"',
      },
      {
        step: 'Be clear',
        description: 'State what you need positively',
        example: "What you want, not what you don't want",
      },
    ],
    when_to_use: 'Starting difficult conversations in relationships',
  },
};

export const CONVERSATION_WISDOM = [
  {
    quote: "The conversation you're avoiding is the one you most need to have.",
    attribution: 'Unknown',
    context: 'avoidance',
  },
  {
    quote: 'Clear is kind. Unclear is unkind.',
    attribution: 'Brené Brown',
    context: 'clarity',
  },
  {
    quote:
      'Between stimulus and response there is a space. In that space is our power to choose our response.',
    attribution: 'Viktor Frankl',
    context: 'response',
  },
  {
    quote: 'The quality of your life is the quality of your communication.',
    attribution: 'Tony Robbins',
    context: 'importance',
  },
  {
    quote: 'Speak when you are angry and you will make the best speech you will ever regret.',
    attribution: 'Ambrose Bierce',
    context: 'timing',
  },
  {
    quote:
      'Courage is what it takes to stand up and speak. Courage is also what it takes to sit down and listen.',
    attribution: 'Winston Churchill',
    context: 'listening',
  },
];

export const CONVERSATION_MISTAKES = [
  {
    mistake: 'Starting with blame',
    better: 'Start with your experience ("I feel [emotion]" not "You always [behavior]")',
  },
  { mistake: 'Kitchen-sinking', better: 'Focus on ONE issue, not every grievance' },
  { mistake: 'Mind-reading', better: 'Ask about their experience instead of assuming' },
  { mistake: 'Defending before understanding', better: 'Listen fully before responding' },
  { mistake: 'Using "always" and "never"', better: 'Be specific about this instance' },
  { mistake: 'Having it when angry', better: 'Wait until you can think clearly' },
  { mistake: 'Expecting resolution in one talk', better: 'See it as the start of a process' },
];
