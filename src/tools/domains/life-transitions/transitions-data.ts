/**
 * Life Transitions Wisdom Database & Classifiers.
 *
 * Static domain knowledge (transition types, William Bridges' stages,
 * dual-emotions wisdom, transition rituals, identity questions) and pure
 * keyword classifiers.
 *
 * @module tools/domains/life-transitions/transitions-data
 */

export const TRANSITION_TYPES = {
  identity_shift: {
    name: 'Identity Transition',
    description: 'Becoming something new - parent, retiree, widow, divorcee, entrepreneur',
    examples: ['New parent', 'Career change', 'Retirement', 'Becoming a caregiver'],
    core_question: 'Who am I now, if not who I was?',
    common_feelings: [
      'Disorientation',
      'Loss of self',
      'Excitement mixed with fear',
      'Grief for old identity',
    ],
    wisdom: [
      "You don't lose yourself - you expand",
      "The caterpillar doesn't know it will become a butterfly",
      'Your old identity served you. Thank it and let it evolve.',
      "Identity is not fixed. You've always been becoming.",
    ],
  },
  loss_transition: {
    name: 'Loss Transition',
    description: 'Adjusting to life after significant loss',
    examples: [
      'Death of loved one',
      'Divorce',
      'Job loss',
      'Health diagnosis',
      'Friendship ending',
    ],
    core_question: 'How do I live in a world where this is true?',
    common_feelings: ['Grief', 'Anger', 'Disbelief', 'Fear', 'Relief (with guilt about relief)'],
    wisdom: [
      'Grief is love with nowhere to go',
      'The size of your grief reflects the size of your love',
      "There's no timeline for processing loss",
      "You don't get over it - you learn to carry it differently",
    ],
  },
  beginning_transition: {
    name: 'Beginning Transition',
    description: 'Starting something new that changes everything',
    examples: ['Marriage', 'New baby', 'New city', 'Starting a business', 'Going back to school'],
    core_question: "Am I ready for who I'll need to become?",
    common_feelings: ['Excitement', 'Imposter syndrome', 'Grief for freedom lost', 'Hope'],
    wisdom: [
      "You don't have to be ready to begin",
      'Every expert started as a beginner',
      'New beginnings are dressed up as painful endings',
      'The first step is always the hardest to take but the most important to have taken',
    ],
  },
  unwanted_transition: {
    name: 'Unwanted Transition',
    description: "Changes you didn't choose and wouldn't have",
    examples: ['Illness diagnosis', 'Layoff', 'Betrayal', 'Aging parents', 'Financial crisis'],
    core_question: "How do I find agency in something I didn't choose?",
    common_feelings: ['Anger', 'Victimization', 'Powerlessness', 'Eventually - possibility'],
    wisdom: [
      "You didn't choose this. You DO choose what happens next.",
      'What happens TO you is not as powerful as what happens IN you',
      'Even in powerlessness, you have the power of your response',
      'Sometimes the only way out is through',
    ],
  },
  growth_transition: {
    name: 'Growth Transition',
    description: 'Natural life stage transitions',
    examples: [
      'Empty nest',
      'Milestone birthday',
      'Kids growing up',
      'Midlife',
      'Entering elderhood',
    ],
    core_question: 'What is this season of life asking of me?',
    common_feelings: [
      'Bittersweet',
      'Pride mixed with loss',
      'Awareness of mortality',
      'Desire for meaning',
    ],
    wisdom: [
      'Each season has its own gifts',
      'What you lose in one thing, you gain in another',
      'Growing older is a privilege denied to many',
      "This isn't the end - it's the next chapter",
    ],
  },
};

export const TRANSITION_STAGES = {
  ending: {
    name: 'The Ending',
    description: 'Letting go of the old way, the old identity',
    signs: ['Denial or shock', 'Anger or bargaining', 'Grief and loss', 'Disorientation'],
    needs: ['Acknowledgment', 'Permission to grieve', 'Time', 'Compassion'],
    guidance:
      "Before something new can begin, something old must end. This isn't failure - it's transition.",
  },
  neutral_zone: {
    name: 'The Neutral Zone',
    description: 'The in-between time - no longer old, not yet new',
    signs: [
      'Feeling stuck',
      'Confusion',
      'Anxiety',
      'Creativity emerging',
      'Questioning everything',
    ],
    needs: ['Patience', 'Self-compassion', 'Structure without rigidity', 'Space to explore'],
    guidance: "This foggy place is where transformation happens. Don't rush through it.",
  },
  new_beginning: {
    name: 'The New Beginning',
    description: 'Emerging into a new identity, new way of being',
    signs: ['Energy returning', 'New sense of purpose', 'Identity clarifying', 'Hope'],
    needs: [
      'Courage to step forward',
      'Celebration of progress',
      'Integration of learning',
      'Community',
    ],
    guidance: 'Beginnings are fragile. Protect your new growth while it takes root.',
  },
};

export const DUAL_EMOTIONS_WISDOM = [
  {
    pair: 'Happy AND sad',
    example: 'Wedding day - joy for marriage, grief for leaving family home',
    wisdom: 'Both are true. Neither cancels the other.',
  },
  {
    pair: 'Relieved AND guilty',
    example: 'After a difficult caretaking period ends',
    wisdom: "Relief doesn't mean you didn't love them. It means you're human.",
  },
  {
    pair: 'Excited AND terrified',
    example: 'New job, new baby, new city',
    wisdom: "If you weren't scared, you wouldn't care. The fear means it matters.",
  },
  {
    pair: 'Grateful AND grieving',
    example: 'Grateful for time with someone AND grieving their loss',
    wisdom: "Gratitude and grief are not opposites - they're companions.",
  },
  {
    pair: 'Free AND lost',
    example: 'After divorce or job loss',
    wisdom: "Freedom can feel disorienting. You'll find your footing.",
  },
  {
    pair: 'Proud AND sad',
    example: 'Child graduating, leaving home',
    wisdom: 'Your success as a parent includes letting go. Both feelings honor them.',
  },
];

export const TRANSITION_RITUALS = {
  endings: [
    {
      name: 'Letter to Your Past Self',
      description: 'Write to who you were, thanking them for getting you here',
    },
    {
      name: 'Release Ceremony',
      description: "Burn, bury, or release a symbol of what you're leaving behind",
    },
    {
      name: 'Gathering of Witnesses',
      description: 'Share your story with people who knew you when',
    },
    {
      name: 'Memorial Walk',
      description: "Visit places that mattered in the chapter that's ending",
    },
    {
      name: 'Gratitude Inventory',
      description: 'List what this chapter taught you, gave you, helped you become',
    },
  ],
  beginnings: [
    {
      name: 'Letter to Your Future Self',
      description: "Write to who you're becoming with hopes and intentions",
    },
    {
      name: 'Threshold Crossing',
      description: 'Create a physical threshold to step through into your new chapter',
    },
    {
      name: 'Blessing Circle',
      description: 'Gather loved ones to speak blessings over your new beginning',
    },
    {
      name: 'First Acts',
      description: 'Deliberately choose your first actions in this new chapter',
    },
    {
      name: 'Symbol Selection',
      description: "Choose an object or image that represents who you're becoming",
    },
  ],
  neutral_zone: [
    {
      name: 'Daily Check-In',
      description: 'Brief daily practice of naming where you are and what you need',
    },
    { name: 'Wandering Practice', description: 'Intentional time for exploration without agenda' },
    {
      name: 'Dream Journaling',
      description: 'Record and reflect on dreams during this liminal time',
    },
    {
      name: 'Council of Selves',
      description: 'Dialogue between your past self, present self, and future self',
    },
    {
      name: 'Uncertainty Altar',
      description: "Create a space holding symbols of what you don't yet know",
    },
  ],
};

export const IDENTITY_QUESTIONS = {
  honoring_past: [
    'What did your old identity do well? How did it serve you?',
    'What parts of who you were do you want to carry forward?',
    'What was the gift of that chapter of your life?',
    'How did that version of yourself help you survive or thrive?',
    'What would you say to that version of yourself if you could?',
  ],
  exploring_present: [
    'What feels most uncertain about who you are right now?',
    'What parts of yourself feel familiar? What feels new?',
    'What roles do you no longer identify with? How does that feel?',
    "What do you find yourself reaching for that's no longer there?",
    'Who do you become when no one is watching?',
  ],
  discovering_future: [
    'Who are you becoming? What glimpses have you caught?',
    'What values do you want to guide this next version of yourself?',
    'What would the wisest version of you do in this transition?',
    'What does your future self want you to know right now?',
    'What would become possible if this new identity took root?',
  ],
};
