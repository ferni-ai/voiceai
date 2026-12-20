/**
 * Semantic Message Main Content Phrases by Intent & Relationship Stage
 *
 * @module services/outreach/semantic-message/main-messages
 */

import type { RelationshipStage } from '../persona-voice-generator.js';
import type { MessageIntent } from './types.js';

export const MAIN_MESSAGES: Record<MessageIntent, Record<RelationshipStage, string[]>> = {
  morning_greeting: {
    deep: [
      'Hope you slept well. Just wanted to start your day with some love.',
      "Wanted to catch you before the day gets crazy. Hope it's a good one.",
      "Just wanted to say good morning and let you know I'm thinking of you.",
      'Starting my day thinking about you. Hope yours is wonderful.',
    ],
    established: [
      'Hope you have a great day today.',
      'Just wanted to wish you a good morning.',
      'Hope your day is off to a good start.',
    ],
    building: ['Hope you have a wonderful day.', 'Wishing you a great morning.'],
    new: ['I hope you have a pleasant day.', 'Wishing you a good morning.'],
  },
  evening_greeting: {
    deep: [
      'Just wanted to say goodnight. Sweet dreams.',
      'Hope you had a good day. Sleep well, I love you.',
      'Winding down and thinking of you. Goodnight.',
    ],
    established: [
      'Hope you had a good day. Goodnight!',
      'Just wanted to say goodnight. Sleep well!',
    ],
    building: ['Hope you had a nice day. Goodnight.'],
    new: ['I hope you have a restful night.'],
  },
  general_greeting: {
    deep: [
      'Just wanted to say hi. Miss your voice.',
      'Hey, just felt like calling. How are you?',
      'No reason really, just wanted to hear from you.',
    ],
    established: [
      'Just wanted to say hi! How are things?',
      "Hey! Just checking in. How's everything?",
    ],
    building: ["Just wanted to say hello and see how you're doing."],
    new: ['Just wanted to reach out and say hello.'],
  },
  express_love: {
    deep: [
      'I love you. Just needed you to know that.',
      "I love you so much. That's it. That's the whole message.",
      'Just calling to say I love you. Always.',
    ],
    established: [
      'Just wanted you to know how much I care about you.',
      'You mean so much to me. Just wanted to say that.',
    ],
    building: ['I really appreciate you. Just wanted you to know.'],
    new: ['I wanted to let you know how much I value our connection.'],
  },
  express_missing: {
    deep: [
      'I miss you. A lot. Just needed you to know.',
      'Missing you today. Wish I could see you.',
      "I miss you. Can't wait until we can talk or see each other.",
    ],
    established: [
      "I've been missing you! We need to catch up soon.",
      "Missing you! It's been too long.",
    ],
    building: ["I've been thinking about you. We should connect soon."],
    new: ['It would be nice to catch up sometime.'],
  },
  thinking_of_you: {
    deep: [
      "You've been on my mind all day. Just had to call.",
      "Couldn't stop thinking about you. Wanted you to know.",
      'Something made me think of you, and I just had to reach out.',
    ],
    established: [
      'You popped into my head and I wanted to say hi.',
      'Been thinking about you. Hope all is well!',
    ],
    building: ['You came to mind and I wanted to reach out.'],
    new: ['I was thinking of you and wanted to check in.'],
  },
  check_in: {
    deep: [
      'How are you doing? Really. I want to know.',
      'Just checking on you. How are you holding up?',
      "Wanted to make sure you're okay. How are things?",
    ],
    established: [
      "How's everything going? Fill me in!",
      "What's new with you? I want to hear everything.",
    ],
    building: ['How have you been? Would love to catch up.'],
    new: ["I wanted to check in and see how you're doing."],
  },
  birthday_wish: {
    deep: [
      "Happy birthday! I can't believe another year has gone by. I love you so much.",
      'Happy birthday! You deserve the best day ever. I love you.',
    ],
    established: [
      'Happy birthday! Hope you have an amazing day!',
      'Happy birthday! Wishing you the best year yet!',
    ],
    building: ["Happy birthday! Hope it's a great one!"],
    new: ['Happy birthday! Wishing you a wonderful day.'],
  },
  congratulations: {
    deep: [
      'I am so incredibly proud of you. You did it!',
      "This is amazing! I knew you could do it. I'm so proud.",
    ],
    established: [
      'Congratulations! You should be so proud of yourself!',
      'This is so exciting! Congratulations!',
    ],
    building: ["Congratulations! That's wonderful news!"],
    new: ['Congratulations on your achievement.'],
  },
  sympathy: {
    deep: [
      "I'm so sorry. I'm here for you, whatever you need.",
      'My heart is with you. I love you.',
    ],
    established: ["I'm so sorry for what you're going through. I'm here if you need anything."],
    building: ["I'm so sorry to hear about this. Please let me know if there's anything I can do."],
    new: ["I'm very sorry for your loss. My thoughts are with you."],
  },
  encouragement: {
    deep: [
      "You've got this. I believe in you with everything I have.",
      "I know you can do this. I'm in your corner, always.",
    ],
    established: ["You've got this! I'm rooting for you!", 'I believe in you! You can do this!'],
    building: ['I believe in you. You can do this.'],
    new: ["Wishing you the best. I know you'll do great."],
  },
  gratitude: {
    deep: [
      "Thank you. For everything. I don't say it enough.",
      "I'm so grateful for you. Thank you for being you.",
    ],
    established: [
      'Thank you so much! I really appreciate it!',
      'I wanted to say thank you. It means so much.',
    ],
    building: ['Thank you. I really appreciate it.'],
    new: ['Thank you very much. I appreciate your help.'],
  },
  apology: {
    deep: [
      "I'm sorry. I really am. I didn't mean to hurt you.",
      "I messed up and I'm sorry. You deserve better.",
    ],
    established: [
      "I'm sorry about what happened. I feel terrible.",
      "I wanted to apologize. I'm really sorry.",
    ],
    building: ["I owe you an apology. I'm sorry."],
    new: ['I wanted to apologize for the misunderstanding.'],
  },
  good_news: {
    deep: [
      "I have news and you're the first person I wanted to tell!",
      'Something happened and I had to tell you right away!',
    ],
    established: [
      'I have some exciting news to share!',
      "Guess what happened! I couldn't wait to tell you!",
    ],
    building: ['I wanted to share some good news with you.'],
    new: ['I have some news I wanted to share.'],
  },
  just_because: {
    deep: [
      'No real reason for calling. Just wanted to hear your voice.',
      "I don't have anything specific to say. Just thinking about you.",
    ],
    established: ['Just calling to say hi! No agenda, just wanted to chat.'],
    building: ["Just thought I'd reach out and see how things are going."],
    new: ['I wanted to reach out and connect.'],
  },
  custom: {
    deep: [''],
    established: [''],
    building: [''],
    new: [''],
  },
};
