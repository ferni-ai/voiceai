/**
 * Connection Wisdom Database
 *
 * Static reference data for loneliness types, adult friendship barriers,
 * quotes, connection rituals, and connection health indicators.
 */

export const LONELINESS_TYPES = {
  intimate: {
    name: 'Intimate Loneliness',
    description: 'Missing a close confidant, partner, or best friend. Someone who truly knows you.',
    feels_like: 'No one really knows me. I have no one to share my inner world with.',
    what_helps: [
      'Deepening one existing relationship',
      'Vulnerability with someone safe',
      'Therapy or coaching (professional intimate connection)',
      'Journaling to know yourself better first',
    ],
  },
  relational: {
    name: 'Relational Loneliness',
    description: 'Missing a friend group, social circle, or regular companions.',
    feels_like: 'I have no one to hang out with. No one to call on a Friday night.',
    what_helps: [
      'Joining groups with shared interests',
      'Recurring activities (same time, same people)',
      'Being a "regular" somewhere',
      'Saying yes to invitations even when tired',
    ],
  },
  collective: {
    name: 'Collective Loneliness',
    description: 'Missing belonging to something larger. Community, tribe, shared identity.',
    feels_like: "I don't belong anywhere. No one shares my values or experiences.",
    what_helps: [
      'Finding communities around identity or values',
      'Volunteering for causes you believe in',
      'Religious or spiritual communities',
      'Online communities as bridge to in-person',
    ],
  },
  existential: {
    name: 'Existential Loneliness',
    description: 'The fundamental aloneness of being human. We are born alone, die alone.',
    feels_like: 'No one can ever fully understand my experience. I am ultimately alone.',
    what_helps: [
      'Philosophy, spirituality, meaning-making',
      'Creative expression',
      'Accepting this as part of human condition',
      'Finding others who sit with big questions',
    ],
  },
  transient: {
    name: 'Transient Loneliness',
    description: 'Temporary loneliness from life changes - moving, breakup, new job, loss.',
    feels_like: 'I used to have people, but everything changed.',
    what_helps: [
      'Patience - connections take time to build',
      'Maintaining old connections while building new',
      'Recognizing this is normal and temporary',
      'Lowering expectations for depth initially',
    ],
  },
};

export const ADULT_FRIENDSHIP_BARRIERS = {
  time: {
    barrier: 'No Time',
    reality: 'Adults have jobs, families, responsibilities. Friendship feels like a luxury.',
    reframe: 'Friendship is maintenance, not luxury. Without it, everything else suffers.',
    strategies: [
      'Combine activities (exercise with friend, work lunch)',
      'Schedule it like a meeting',
      'Quality over quantity - one good hour beats many shallow ones',
      'Lower the bar - 15 minutes counts',
    ],
  },
  proximity: {
    barrier: 'No Natural Meeting Places',
    reality: 'School and college forced proximity. Adult life is siloed.',
    reframe: 'You have to manufacture what used to happen naturally.',
    strategies: [
      'Create recurring third places (gym, coffee shop, class)',
      'Join something with the same people weekly',
      'Live in walkable areas if possible',
      'Make your home a gathering place',
    ],
  },
  vulnerability: {
    barrier: 'Fear of Rejection/Awkwardness',
    reality: 'Asking someone to hang out feels like asking them on a date. Scary.',
    reframe: 'Everyone is lonely. Most people are relieved when someone makes the first move.',
    strategies: [
      'Start with activities, not "hanging out"',
      'Assume they want connection too',
      'Be the initiator you wish you had',
      "Accept that some attempts won't click - that's normal",
    ],
  },
  depth: {
    barrier: 'Relationships Stay Surface-Level',
    reality: 'Acquaintances everywhere, real friends nowhere.',
    reframe: 'Depth requires vulnerability and time. Most people are waiting for permission.',
    strategies: [
      'Share something real, invite them to do the same',
      'Ask deeper questions than "how are you"',
      'Remember and follow up on what they share',
      'Consistency - same people, repeated contact',
    ],
  },
  energy: {
    barrier: 'Socializing Is Exhausting',
    reality: 'Especially for introverts, connection can drain rather than fill.',
    reframe: 'The right connections energize. Wrong ones drain. Be selective.',
    strategies: [
      'One-on-one over groups',
      'Activity-based over pure talking',
      'Shorter, more frequent over long marathons',
      'Honor your limits while still showing up',
    ],
  },
};

export const CONNECTION_WISDOM = [
  {
    quote: 'The opposite of addiction is not sobriety. The opposite of addiction is connection.',
    attribution: 'Johann Hari',
    context: 'importance',
  },
  {
    quote:
      'Loneliness does not come from having no people around you, but from being unable to communicate the things that seem important to you.',
    attribution: 'Carl Jung',
    context: 'intimate-loneliness',
  },
  {
    quote: 'We are all so much together, but we are all dying of loneliness.',
    attribution: 'Albert Schweitzer',
    context: 'modern-loneliness',
  },
  {
    quote: 'The most terrible poverty is loneliness, and the feeling of being unloved.',
    attribution: 'Mother Teresa',
    context: 'importance',
  },
  {
    quote:
      "Language has created the word 'loneliness' to express the pain of being alone. And it has created the word 'solitude' to express the glory of being alone.",
    attribution: 'Paul Tillich',
    context: 'solitude-vs-loneliness',
  },
  {
    quote:
      'Friendship is born at that moment when one person says to another, "What! You too? I thought I was the only one."',
    attribution: 'C.S. Lewis',
    context: 'friendship',
  },
  {
    quote: 'Be the friend you wish you had.',
    attribution: 'Unknown',
    context: 'friendship',
  },
  {
    quote: 'Belonging is the innate human desire to be part of something larger than us.',
    attribution: 'Brené Brown',
    context: 'belonging',
  },
];

export const CONNECTION_RITUALS = {
  daily: [
    {
      ritual: "Text one person you haven't talked to recently",
      time: '2 min',
      impact: 'Keeps connections warm',
    },
    {
      ritual: 'Make eye contact and smile at a stranger',
      time: '5 sec',
      impact: 'Reminds you of shared humanity',
    },
    {
      ritual: 'Have a real conversation with a service person',
      time: '1 min',
      impact: 'Practices connection anywhere',
    },
    { ritual: 'Share something vulnerable with one person', time: '5 min', impact: 'Builds depth' },
  ],
  weekly: [
    {
      ritual: 'Call (not text) someone you care about',
      time: '15 min',
      impact: 'Voice deepens connection',
    },
    {
      ritual: 'Eat a meal with someone',
      time: '1 hr',
      impact: 'Breaking bread is ancient bonding',
    },
    {
      ritual: 'Show up at a recurring activity/group',
      time: '1-2 hrs',
      impact: 'Builds relational circles',
    },
    {
      ritual: 'Write a note of appreciation to someone',
      time: '5 min',
      impact: 'Strengthens bonds',
    },
  ],
  monthly: [
    { ritual: 'Host something at your home', time: '2-3 hrs', impact: 'Creates belonging' },
    { ritual: 'Try a new group or activity', time: '1-2 hrs', impact: 'Expands network' },
    {
      ritual: 'Have a deeper conversation with someone',
      time: '1 hr',
      impact: 'Moves acquaintance to friend',
    },
    {
      ritual: 'Reconnect with someone from the past',
      time: '30 min',
      impact: 'Revives dormant ties',
    },
  ],
};

export const CONNECTION_HEALTH = {
  healthy_signs: [
    'You have at least one person you can call in a crisis',
    "Someone knows what's really going on in your life",
    'You feel seen and known by at least one person',
    'You have people you look forward to seeing',
    'You have recurring social activities',
    'You feel like you belong somewhere',
    'You give and receive support',
  ],
  warning_signs: [
    "You can't remember the last meaningful conversation",
    'No one would notice if something happened to you',
    'You always initiate - no one reaches out first',
    'You feel invisible, even in groups',
    "You perform a version of yourself that isn't real",
    'You feel drained after every social interaction',
    'You have no one to share good news with',
  ],
};
