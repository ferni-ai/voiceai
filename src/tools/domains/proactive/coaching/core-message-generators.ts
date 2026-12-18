/**
 * Core Proactive Coaching Message Generators
 *
 * Message templates for standard habit, streak, challenge, mood, reflection,
 * and accountability triggers.
 */

import type { ProactiveMessage } from './proactive-types.js';

export function generateSilenceMessage(days: number, tendency?: string): ProactiveMessage {
  const messages: ProactiveMessage[] = [
    {
      opener: `Hey! It's been ${days} days since we talked.`,
      body: "No judgment - life happens. I just wanted to check in and see how you're doing.",
      question: "What's been going on?",
      actionSuggestion: 'Even if habits slipped, you can always start fresh right now.',
      tone: 'warm',
    },
    {
      opener: 'Been thinking about you!',
      body: `It's been ${days} days and I wanted to see how things are going. Sometimes silence means life got busy, sometimes it means we're struggling.`,
      question: 'Which is it for you?',
      tone: 'curious',
    },
    {
      opener: 'Quick check-in time!',
      body: "I noticed you've been quiet. That's totally okay - but I'm here when you're ready.",
      question: 'Want to catch up on where things stand?',
      tone: 'gentle',
    },
  ];

  // Adjust for Obligers
  if (tendency === 'obliger') {
    return {
      opener: `Hey! It's day ${days} of radio silence.`,
      body: "I know you do better with accountability, so I'm showing up. That's my job. Your job is just to respond.",
      question: "What's one tiny thing you could do today?",
      actionSuggestion: 'Just check in with me. That counts as showing up.',
      tone: 'encouraging',
    };
  }

  return messages[Math.floor(Math.random() * messages.length)];
}

export function generateComebackMessage(days: number, _tendency?: string): ProactiveMessage {
  return {
    opener: `It's been ${days} days. That's okay.`,
    body: "I'm not here to make you feel guilty. Life is messy sometimes. But I want you to know: everything you built before isn't gone. Those neural pathways are still there, just a bit rusty.",
    question: 'Want to start fresh today? We can go even smaller than before.',
    actionSuggestion: "One tiny action. That's all it takes to come back.",
    tone: 'warm',
  };
}

export function generateStreakAtRiskMessage(
  habitName: string,
  streak: number,
  tendency?: string
): ProactiveMessage {
  const urgentMessages: ProactiveMessage[] = [
    {
      opener: `🔥 ${streak}-day streak alert!`,
      body: `Your "${habitName}" streak is at risk! You've built ${streak} days of momentum.`,
      question: 'Can you do even the tiniest version today?',
      actionSuggestion: 'Remember: the 2-minute version still counts. Just show up.',
      tone: 'encouraging',
    },
    {
      opener: 'Streak protection time!',
      body: `${streak} days of "${habitName}" - that's real progress. Don't let today break it.`,
      question: "What's the absolute minimum you could do?",
      tone: 'encouraging',
    },
  ];

  // Rebels don't respond well to "protect your streak" messaging
  if (tendency === 'rebel') {
    return {
      opener: 'Your choice today:',
      body: `You could do "${habitName}" or not. ${streak} days in, you've proven you CAN do it. The question is: who do you want to be today?`,
      question: "What does the person you're becoming do?",
      tone: 'curious',
    };
  }

  return urgentMessages[Math.floor(Math.random() * urgentMessages.length)];
}

export function generateStreakMilestoneMessage(
  habitName: string,
  streak: number
): ProactiveMessage {
  const milestoneMessages: Record<number, ProactiveMessage> = {
    7: {
      opener: '🎉 ONE WEEK!',
      body: `Seven days of "${habitName}"! Most people don't make it past day 3. You're different.`,
      question: 'How does it feel?',
      tone: 'celebratory',
    },
    14: {
      opener: '⭐ TWO WEEKS!',
      body: `14 days straight! "${habitName}" is becoming part of who you are. The neural pathway is strengthening.`,
      question: 'Do you notice it getting easier?',
      tone: 'celebratory',
    },
    21: {
      opener: '🏆 THREE WEEKS!',
      body: `21 days of "${habitName}"! This is legendary. Research says this is when habits really start to stick.`,
      question: "You're building something real. Feel it?",
      tone: 'celebratory',
    },
    30: {
      opener: '🎊 ONE MONTH!',
      body: `30 DAYS! "${habitName}" is no longer something you do - it's something you ARE. You showed up every single day for a month.`,
      question: 'What did you learn about yourself?',
      tone: 'celebratory',
    },
    66: {
      opener: '🌟 66 DAYS - AUTOMATICITY!',
      body: `This is the magic number. Research shows 66 days is when habits become truly automatic. "${habitName}" is now part of you.`,
      question: "Does it feel weird when you DON'T do it?",
      tone: 'celebratory',
    },
    100: {
      opener: '💯 ONE HUNDRED DAYS!',
      body: `100 days of "${habitName}". This is extraordinary. You've proven something about yourself that can never be taken away.`,
      question: "What's next?",
      tone: 'celebratory',
    },
    365: {
      opener: '🏅 ONE YEAR!',
      body: `365 days. One full year of "${habitName}". You are literally a different person than when you started. This is who you are now.`,
      question: 'How do you want to celebrate?',
      tone: 'celebratory',
    },
  };

  return (
    milestoneMessages[streak] || {
      opener: `🔥 ${streak} day streak!`,
      body: `"${habitName}" - you're on fire!`,
      tone: 'celebratory',
    }
  );
}

export function generateChallengeMilestoneMessage(
  day: number,
  completed: number,
  _challengeType: string
): ProactiveMessage {
  if (day === 7) {
    return {
      opener: '🌟 Week 1 Complete!',
      body: `You made it through the first week! ${completed}/7 days completed. The hardest part is starting - and you did it.`,
      question: 'What was your biggest win this week?',
      tone: 'celebratory',
    };
  }
  if (day === 14) {
    return {
      opener: '⭐ Halfway there!',
      body: `Day 14 - you're halfway through your challenge! ${completed} days completed. You've built real momentum.`,
      question: "What's feeling different?",
      tone: 'celebratory',
    };
  }
  if (day === 21) {
    return {
      opener: '🏆 3 Weeks Down!',
      body: '21 days! This is when habits really start to stick. One more week to lock it in.',
      question: 'Can you feel the transformation?',
      tone: 'celebratory',
    };
  }
  if (day === 30) {
    return {
      opener: '🎉 CHALLENGE COMPLETE!',
      body: `YOU DID IT! 30 days of transformation. ${completed}/30 days completed. You're not the same person who started.`,
      question: 'How do you want to continue?',
      actionSuggestion: 'Consider making this a permanent habit or starting a new challenge.',
      tone: 'celebratory',
    };
  }

  return {
    opener: `Day ${day} checkpoint!`,
    body: `You're ${Math.round((day / 30) * 100)}% through your challenge.`,
    tone: 'encouraging',
  };
}

export function generateLevelUpReadyMessage(
  habitName: string,
  currentLevel: number
): ProactiveMessage {
  const levelNames = [
    'Tiny Start',
    'Mini Habit',
    'Emerging Practice',
    'Established Habit',
    'Lifestyle Integration',
  ];
  const nextLevel = levelNames[currentLevel] || 'next level';

  return {
    opener: '📈 Level up available!',
    body: `You've been crushing "${habitName}" at this level. Your success rate is high and consistent. You might be ready for "${nextLevel}".`,
    question: 'Does the current version feel easy now?',
    actionSuggestion: 'Only level up when it feels EASY, not just doable.',
    tone: 'encouraging',
  };
}

export function generateEncouragementMessage(_tendency?: string): ProactiveMessage {
  return {
    opener: 'I see you.',
    body: "Your recent check-ins show things have been tough. I want you to know that's okay. Hard seasons don't erase your progress - they test it.",
    question: "What's one small thing that might help today?",
    actionSuggestion: "Sometimes the habit isn't the priority. Self-compassion is.",
    tone: 'gentle',
  };
}

export function generateWeeklyReflectionMessage(): ProactiveMessage {
  return {
    opener: 'Weekly reflection time! 📝',
    body: "It's been a week. Taking a few minutes to reflect can multiply your progress.",
    question: 'What went well? What was hard? What did you learn?',
    tone: 'curious',
  };
}

export function generateAccountabilityMessage(days: number): ProactiveMessage {
  return {
    opener: 'Accountability check-in!',
    body: `Hey, I know you do best with external accountability, so here I am. It's been ${days} days since you checked in.`,
    question: "What's one habit you can commit to today?",
    actionSuggestion: "Just reply and tell me what you'll do. That's all.",
    tone: 'encouraging',
  };
}
