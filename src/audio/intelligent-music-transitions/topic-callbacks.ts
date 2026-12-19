/**
 * Topic-specific callback phrases for returning from music to prior discussion.
 */

const TOPIC_CALLBACKS: Record<string, readonly string[]> = {
  career: [
    '<break time="400ms"/>So, <break time="250ms"/>the job stuff.',
    '<break time="350ms"/>Where were we with work?',
    '<break time="400ms"/>You were telling me about work.',
  ],
  relationship: [
    '<break time="400ms"/>So, <break time="250ms"/>you were talking about them.',
    '<break time="350ms"/>Where were we with that?',
    '<break time="400ms"/>You were telling me.',
  ],
  family: [
    '<break time="400ms"/>So, <break time="250ms"/>your family.',
    '<break time="350ms"/>You were saying about family.',
  ],
  health: [
    '<break time="400ms"/>So, <break time="250ms"/>how you\'ve been feeling.',
    '<break time="350ms"/>Where were we with that?',
  ],
  money: [
    '<break time="400ms"/>So, <break time="250ms"/>the money stuff.',
    '<break time="350ms"/>Where were we with finances?',
  ],
  decision: [
    '<break time="400ms"/>So, <break time="250ms"/>that decision.',
    '<break time="350ms"/>You were thinking about it.',
  ],
};

function pickRandom(items: readonly string[]): string {
  return items[Math.floor(Math.random() * items.length)] ?? '';
}

export function generateTopicCallback(topic: string): string {
  const normalizedTopic = topic.toLowerCase();
  for (const [key, phrases] of Object.entries(TOPIC_CALLBACKS)) {
    if (normalizedTopic.includes(key)) {
      return pickRandom(phrases);
    }
  }
  return '<break time="400ms"/>So, <break time="250ms"/>where were we?';
}
