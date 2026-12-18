/**
 * Second Chances wisdom database: comeback stories, resilience quotes,
 * journey stages, and second-chance life domains.
 *
 * @module tools/domains/second-chances/wisdom-data
 */

export const COMEBACK_STORIES = {
  career: [
    {
      name: 'Vera Wang',
      story: 'Failed to make the Olympic figure skating team, became a fashion icon at 40.',
      lesson: 'Sometimes rejection redirects us to our true path.',
    },
    {
      name: 'Colonel Sanders',
      story: 'Started KFC at 65 after his restaurant failed and he lived on Social Security.',
      lesson: "It's never too late to begin again.",
    },
    {
      name: 'J.K. Rowling',
      story: 'Single mom on welfare, rejected by 12 publishers before Harry Potter.',
      lesson: 'Rock bottom can become the foundation for something extraordinary.',
    },
    {
      name: 'Steve Jobs',
      story:
        'Fired from Apple, the company he founded. Returned to make it the most valuable company in the world.',
      lesson: 'Getting fired can be the best thing that never happened to you.',
    },
  ],
  personal: [
    {
      name: 'Nelson Mandela',
      story: '27 years in prison, emerged to lead a nation toward reconciliation.',
      lesson: 'Time in the wilderness can prepare you for your purpose.',
    },
    {
      name: 'Maya Angelou',
      story:
        'Survived trauma and poverty to become one of the most influential voices of our time.',
      lesson: 'Our wounds can become our wisdom.',
    },
  ],
  financial: [
    {
      name: 'Walt Disney',
      story:
        'Went bankrupt with his first animation company. Mickey Mouse was born from that failure.',
      lesson: 'Financial failure is not the end of the story.',
    },
    {
      name: 'Abraham Lincoln',
      story:
        'Failed in business twice, went bankrupt, lost multiple elections before becoming president.',
      lesson: 'Each setback can be setup for something greater.',
    },
  ],
};

export const SECOND_CHANCE_WISDOM = [
  {
    quote: "It's never too late to be what you might have been.",
    attribution: 'George Eliot',
    context: 'starting-over',
  },
  {
    quote: 'The only real mistake is the one from which we learn nothing.',
    attribution: 'Henry Ford',
    context: 'failure',
  },
  {
    quote: 'Rock bottom became the solid foundation on which I rebuilt my life.',
    attribution: 'J.K. Rowling',
    context: 'rock-bottom',
  },
  {
    quote:
      "You can't go back and change the beginning, but you can start where you are and change the ending.",
    attribution: 'C.S. Lewis',
    context: 'starting-over',
  },
  {
    quote: 'Every saint has a past, and every sinner has a future.',
    attribution: 'Oscar Wilde',
    context: 'redemption',
  },
  {
    quote: 'The wound is the place where the Light enters you.',
    attribution: 'Rumi',
    context: 'healing',
  },
  {
    quote: 'We are not defined by our failures but by how we rise after falling.',
    attribution: 'Unknown',
    context: 'resilience',
  },
  {
    quote: "Sometimes the hardest part isn't letting go but learning to start over.",
    attribution: 'Nicole Sobon',
    context: 'grief',
  },
  {
    quote:
      'Courage doesn\'t always roar. Sometimes courage is the quiet voice at the end of the day saying, "I will try again tomorrow."',
    attribution: 'Mary Anne Radmacher',
    context: 'courage',
  },
  {
    quote: 'Your net worth is not your self-worth.',
    attribution: 'Ferni',
    context: 'financial',
  },
];

export const SECOND_CHANCE_STAGES = {
  shock: {
    name: 'Shock & Disorientation',
    description: 'The immediate aftermath. Numbness, disbelief, "how did I get here?"',
    needs: ['Space to process', 'Basic self-care', 'No major decisions yet'],
    ferniApproach: 'Just be present. No advice. Witness their experience.',
  },
  grief: {
    name: 'Grieving What Was',
    description: "Mourning the loss - the identity, the plan, the future that won't happen.",
    needs: ['Permission to grieve', 'Validation that loss is real', 'Time'],
    ferniApproach: "Hold space for grief. Don't rush to silver linings.",
  },
  reckoning: {
    name: 'Honest Reckoning',
    description:
      'Looking clearly at what happened. Taking appropriate responsibility without excessive self-blame.',
    needs: ['Honest reflection', 'Balanced perspective', 'Self-compassion'],
    ferniApproach: 'Help them see clearly without judgment.',
  },
  glimmers: {
    name: 'Glimmers of Possibility',
    description: 'First moments of imagining something new. Tentative hope.',
    needs: ['Permission to hope', 'Small experiments', 'Support for vulnerability'],
    ferniApproach: 'Nurture hope without forcing positivity.',
  },
  rebuilding: {
    name: 'Active Rebuilding',
    description:
      'Taking concrete steps. Building new identity, skills, relationships, or finances.',
    needs: ['Practical support', 'Accountability', 'Celebration of small wins'],
    ferniApproach: 'Walk alongside. Celebrate every step.',
  },
  integration: {
    name: 'Integration & Meaning',
    description: 'Making sense of the journey. The setback becomes part of a larger story.',
    needs: ['Reflection time', 'Narrative work', 'Giving back'],
    ferniApproach: 'Help them find meaning, share their wisdom.',
  },
};

export const SECOND_CHANCE_TYPES = {
  career: {
    name: 'Career Reinvention',
    triggers: [
      'Job loss',
      'Burnout',
      'Industry change',
      'Career gap',
      'Professional failure',
      'Returning after caregiving',
    ],
    uniqueChallenges: [
      'Identity tied to work',
      'Financial pressure',
      'Age discrimination fears',
      'Skill gaps',
    ],
    ferniReminder: "You are not your job title. Your worth isn't determined by your LinkedIn.",
  },
  relationship: {
    name: 'Relationship Rebuilding',
    triggers: ['Divorce', 'Estrangement', 'Betrayal', 'Lost friendships', 'Family ruptures'],
    uniqueChallenges: [
      'Trust rebuilding',
      'Grief for the relationship',
      'Identity as partner/friend',
      'Loneliness',
    ],
    ferniReminder: 'Some relationships end. Some heal. Both can lead to growth.',
  },
  financial: {
    name: 'Financial Fresh Start',
    triggers: [
      'Bankruptcy',
      'Debt spiral',
      'Job loss',
      'Medical bills',
      'Business failure',
      'Poor decisions',
    ],
    uniqueChallenges: ['Shame', 'Practical constraints', 'Trust in self', 'Starting from zero'],
    ferniReminder: 'Your net worth is not your self-worth. Money can be rebuilt.',
  },
  identity: {
    name: 'Identity Reconstruction',
    triggers: [
      'Divorce',
      'Empty nest',
      'Retirement',
      'Role loss',
      'Faith transition',
      'Coming out',
    ],
    uniqueChallenges: ['Who am I now?', 'Building new sense of self', "Others' expectations"],
    ferniReminder: "Becoming someone new doesn't erase who you were. It builds on it.",
  },
  return: {
    name: 'Return to Life',
    triggers: [
      'Serious illness',
      'Long caregiving',
      'Incarceration',
      'Addiction recovery',
      'Mental health crisis',
    ],
    uniqueChallenges: [
      'World moved on',
      'Reentry anxiety',
      'Explaining gaps',
      'Rebuilding routines',
    ],
    ferniReminder: 'You survived something hard. That took strength. Use that strength now.',
  },
  redemption: {
    name: 'Personal Redemption',
    triggers: ['Moral failure', 'Hurt others', 'Addiction', 'Broken trust', 'Public shame'],
    uniqueChallenges: ['Self-forgiveness', 'Making amends', 'Earning trust', 'Living with regret'],
    ferniReminder: "You are not the worst thing you've ever done. What you do next matters.",
  },
};

export function pickComebackStory(category: keyof typeof COMEBACK_STORIES) {
  const stories = COMEBACK_STORIES[category] || COMEBACK_STORIES.career;
  return stories[Math.floor(Math.random() * stories.length)];
}
