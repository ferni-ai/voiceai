/**
 * Loneliness response formatters for the connection domain.
 */

import { CONNECTION_WISDOM, LONELINESS_TYPES } from './connection-wisdom-data.js';

export function formatAcknowledgeLoneliness(
  howLonelyFeels: string,
  howLong?: string,
  whatTheyveTried?: string
): string {
  let response = `**I Hear You**\n\n`;

  response += `You said: "${howLonelyFeels}"\n\n`;

  if (howLong) {
    response += `And you've been feeling this way for ${howLong}.\n\n`;
  }

  response += `---\n\n`;

  response += `**First, I want you to know:**\n\n`;
  response += `Loneliness is not a character flaw. It's not pathetic. It's not weakness.\n\n`;
  response += `Loneliness is a signal - like hunger or thirst - telling you that a fundamental human need isn't being met. `;
  response += `We don't shame people for being hungry. We shouldn't shame ourselves for being lonely.\n\n`;

  response += `**What loneliness is telling you:**\n`;
  response += `You are wired for connection. Every human is. When that need isn't met, it hurts. That's not broken - that's human.\n\n`;

  response += `---\n\n`;

  response += `**I'm not going to rush to fix this.**\n\n`;
  response += `Before solutions, I want to just... sit here with you for a moment.\n\n`;
  response += `Loneliness is one of the hardest feelings because it's often invisible to others. `;
  response += `You can be surrounded by people and still feel utterly alone.\n\n`;

  if (whatTheyveTried) {
    response += `You mentioned you've tried: ${whatTheyveTried}\n\n`;
    response += `That took courage. Even if it hasn't worked yet, trying matters.\n\n`;
  }

  response += `---\n\n`;

  const wisdom = CONNECTION_WISDOM.find(
    (w) => w.context === 'intimate-loneliness' || w.context === 'importance'
  );
  if (wisdom) {
    response += `> "${wisdom.quote}"\n`;
    response += `> — ${wisdom.attribution}\n\n`;
  }

  response += `What's the hardest part of the loneliness for you?`;

  return response;
}

export function formatExploreLonelinessType(symptoms: string, whatsMissing?: string): string {
  let response = `**Understanding Your Loneliness**\n\n`;

  response += `Not all loneliness is the same. Different types need different approaches.\n\n`;

  response += `You described: "${symptoms}"\n`;
  if (whatsMissing) {
    response += `What feels missing: "${whatsMissing}"\n`;
  }
  response += `\n---\n\n`;

  response += `**Types of Loneliness:**\n\n`;

  Object.values(LONELINESS_TYPES).forEach((type) => {
    response += `**${type.name}**\n`;
    response += `_${type.description}_\n`;
    response += `Feels like: "${type.feels_like}"\n\n`;
  });

  response += `---\n\n`;

  response += `**Reflection questions:**\n\n`;
  response += `- Do you have people in your life, but none who really *know* you? (Intimate)\n`;
  response += `- Do you lack a friend group or social circle? (Relational)\n`;
  response += `- Do you feel like you don't belong anywhere? (Collective)\n`;
  response += `- Is this a recent change, or long-standing? (Transient vs. chronic)\n`;
  response += `- Is this about connection with others, or something deeper? (Existential)\n\n`;

  response += `Which of these resonates most with what you're experiencing?`;

  return response;
}

export function formatSitWithLoneliness(
  rightNow: string,
  timeOfDay?: 'late-night' | 'morning' | 'afternoon' | 'evening'
): string {
  let response = `**I'm Here**\n\n`;

  if (timeOfDay === 'late-night') {
    response += `It's late. The world is quiet. And sometimes that's when loneliness is loudest.\n\n`;
    response += `I want you to know: you're not alone in this moment. I'm here.\n\n`;
  } else {
    response += `I'm here. Right now. With you.\n\n`;
  }

  response += `You said: "${rightNow}"\n\n`;

  response += `---\n\n`;

  response += `I'm not going to tell you to "put yourself out there" or "join a club" right now.\n\n`;

  response += `Right now, I'm just going to be here.\n\n`;

  response += `**Some things that might help in this moment:**\n\n`;
  response += `- Take a slow breath. You're okay.\n`;
  response += `- Put your hand on your chest. Feel your heartbeat. You're here.\n`;
  response += `- Remember: this feeling will shift. Feelings always do.\n`;
  response += `- You reached out. That took courage.\n\n`;

  response += `---\n\n`;

  response += `**You matter.**\n\n`;
  response += `The fact that you feel lonely means you're human. `;
  response += `It means you have a heart that wants connection. That's not weakness - that's life.\n\n`;

  response += `Do you want to just talk? About anything? I'm not going anywhere.`;

  return response;
}
