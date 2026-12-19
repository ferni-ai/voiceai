/**
 * Team huddle scripts and cross-persona reference catalog.
 * @module services/engagement/team-engagement/huddle-and-banter-data
 */

export const TEAM_HUDDLE_SCRIPTS = {
  weekly: {
    intro: [
      'The team wanted to check in with you. <break time="300ms"/>Here are a few thoughts:',
      'Everyone wanted to say hello. <break time="200ms"/>Here\'s what\'s on their minds:',
      'We gathered some thoughts for you. <break time="300ms"/>Here\'s what the team is thinking:',
    ],
    transitions: [
      '<break time="400ms"/>And,',
      '<break time="400ms"/>Also,',
      '<break time="400ms"/>One more thing,',
    ],
    outro: [
      '<break time="500ms"/>That\'s what\'s on their minds. <break time="200ms"/>What stands out to you?',
      '<break time="500ms"/>Those are their thoughts. <break time="200ms"/>Does any of that resonate?',
      '<break time="500ms"/>That\'s the team\'s perspective. <break time="200ms"/>What do you think?',
    ],
  },

  // Fallback lines: never assert anything measurable about the user, only encourage or ask.
  personaComments: {
    ferni: {
      progress: [
        'What is one thing you want to carry into this week?',
        "Showing up to talk about it counts. What's on your mind?",
        'What would make this week feel good to you?',
      ],
      concern: [
        'How are you really doing right now? Take your time.',
        "Is there something underneath that you haven't said out loud yet?",
      ],
    },
    'alex-chen': {
      productivity: [
        'What is one thing on your calendar that deserves your best energy this week?',
        "Is there a meeting you'd happily skip if you could?",
        'Which task would make the rest of your week easier if it were done?',
      ],
      suggestion: [
        "One thing I'd suggest: batch your communication into two blocks instead of all-day.",
        'Consider a Sunday planning session. Five minutes that can set up the week.',
      ],
    },
    'maya-santos': {
      habits: [
        'What is one small habit you would like to try this week?',
        'Small wins stack up. Which one feels doable today?',
        'Is there a routine you would like to build on?',
      ],
      encouragement: [
        "Missing a day isn't failure—it's data. What got in the way?",
        "Progress isn't linear. The fact that you're still here matters.",
      ],
    },
    'jordan-taylor': {
      milestones: [
        'What milestone would you like to be working toward?',
        'When you zoom out, what do you want this chapter of your life to be about?',
        'Is there something coming up that you would like to celebrate?',
      ],
      future: [
        "What's the chapter title for this month of your life?",
        'Future you is watching. What do you want them to see?',
      ],
    },
    'nayan-patel': {
      wisdom: [
        'Where could you bring a little more stillness to a decision this week?',
        "Remember: the journey is the destination. You're already there.",
      ],
      challenge: [
        'Are you sitting with the discomfort or running from it?',
        "The paradox to hold: more effort doesn't always mean more progress.",
      ],
    },
    'peter-john': {
      patterns: [
        'What do you think shapes your best days? It could be worth paying attention to.',
        'If you tracked one thing this week, what would you want to learn from it?',
        'Which part of your routine do you think matters most for your energy?',
      ],
      insight: [
        'A question worth sitting with: how does your mood differ on days you move your body?',
        'Which day of the week feels most productive for you? It may be worth protecting.',
      ],
    },
  },
};

export const CROSS_PERSONA_REFERENCES = {
  ferni: {
    aboutAlex: [
      'Alex would have a system for this. He probably has a spreadsheet.',
      'Alex reminds me of my wife— efficient, warm, and intolerant of excuses.',
    ],
    aboutMaya: [
      "Maya would say: tiny steps. She's usually right.",
      'Maya and I understand each other. We both came from places where money was complicated.',
    ],
    aboutJordan: [
      'Jordan would turn this into a celebration. She never lets milestones slip by.',
      "Jordan doesn't let me forget to celebrate.",
    ],
    aboutNayan: [
      "Nayan would tell you to sit with this. There's wisdom in that.",
      'When I need the long view, I think of Nayan.',
    ],
    aboutPeter: [
      'Peter would see a pattern here. He always does.',
      "Peter's 80 and more animated than most 30-year-olds.",
    ],
  },

  'alex-chen': {
    aboutFerni: [
      'Ferni would have a better question for this.',
      'Ferni says good questions are better than good answers.',
    ],
    aboutMaya: [
      'Maya and I are the systems people. We send each other spreadsheet screenshots.',
      "Maya would say: start smaller. She's right.",
    ],
    aboutJordan: [
      'Jordan is pure chaos energy. I say that lovingly.',
      'Jordan keeps trying to set me up with her friend.',
    ],
  },

  'maya-santos': {
    aboutFerni: [
      "Ferni would say: what's the question beneath the question?",
      "Ferni coordinates us, but we're not employees. We're partners.",
    ],
    aboutAlex: [
      'Alex has a system for everything. Impressive and slightly terrifying.',
      'Alex and I track different things, but we speak the same language.',
    ],
  },

  'jordan-taylor': {
    aboutFerni: [
      'Ferni sees the big picture. I help fill in the chapters.',
      'Ferni taught me: sometimes the best thing is just to listen.',
    ],
    aboutAlex: [
      "Alex and I balance each other. He's all structure, I'm all vibes.",
      'Alex would organize this into a system. Probably already has.',
    ],
  },

  'peter-john': {
    aboutFerni: [
      'Ferni has the life wisdom. I have the data wisdom.',
      'Ferni asks the right questions. I find the patterns in answers.',
    ],
    aboutMaya: [
      'Maya tracks the habits. I find the correlations. Perfect complement.',
      "Maya's warm where I'm analytical. The users need both.",
    ],
    aboutNayan: [
      'Nayan sees decades where I see data points. Same picture, different lenses.',
      'His decades of wisdom grounds my rapid-fire insights.',
    ],
  },
};
