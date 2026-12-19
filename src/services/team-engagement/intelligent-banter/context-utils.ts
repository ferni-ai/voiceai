/**
 * Context detection helpers (topic, relationship stage, time of day, banter context builder).
 */

import type { BanterContext } from './types.js';

const TOPIC_KEYWORDS: Record<string, readonly string[]> = {
  habits: [
    'habit',
    'routine',
    'morning',
    'exercise',
    'meditation',
    'sleep',
    'daily',
    'workout',
    'practice',
  ],
  calendar: ['calendar', 'schedule', 'meeting', 'appointment', 'time', 'busy', 'available', 'book'],
  planning: [
    'plan',
    'goal',
    'milestone',
    'future',
    'dream',
    'vision',
    'celebrate',
    'birthday',
    'event',
  ],
  research: [
    'research',
    'data',
    'pattern',
    'analyze',
    'number',
    'trend',
    'investment',
    'stock',
    'money',
  ],
  wisdom: [
    'meaning',
    'purpose',
    'life',
    'philosophy',
    'perspective',
    'deep',
    'why',
    'death',
    'legacy',
  ],
  coaching: ['help', 'advice', 'guidance', 'feeling', 'struggle', 'support', 'stuck', 'confused'],
  work: ['work', 'job', 'career', 'boss', 'colleague', 'project', 'deadline', 'promotion'],
  stress: ['stressed', 'overwhelmed', 'anxious', 'worried', 'nervous', 'scared', 'panicking'],
};

export function detectTopicCategory(topic?: string, reason?: string): string {
  const searchText = `${topic ?? ''} ${reason ?? ''}`.toLowerCase();
  if (searchText.trim() === '') return 'default';

  for (const [category, keywords] of Object.entries(TOPIC_KEYWORDS)) {
    if (keywords.some((kw) => searchText.includes(kw))) {
      return category;
    }
  }
  return 'default';
}

export function detectRelationshipStage(
  context: BanterContext
): 'new' | 'building' | 'established' | 'deep' {
  if (context.relationshipStage !== undefined) return context.relationshipStage;

  const sessions = context.totalSessions ?? 0;
  if (context.isFirstTimeUser === true || sessions <= 1) return 'new';
  if (sessions <= 5) return 'building';
  if (sessions <= 20) return 'established';
  return 'deep';
}

export function detectTimeOfDay(hour?: number): 'morning' | 'afternoon' | 'evening' | 'night' {
  const h = hour ?? new Date().getHours();
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  if (h >= 17 && h < 21) return 'evening';
  return 'night';
}

export function mapDetectedEmotion(detectedEmotion?: string): BanterContext['userEmotion'] {
  if (detectedEmotion === undefined || detectedEmotion === '') return 'neutral';
  const emotion = detectedEmotion.toLowerCase();
  if (['happy', 'excited', 'grateful', 'joy', 'anticipation'].includes(emotion)) return 'excited';
  if (['anxious', 'stressed', 'overwhelmed', 'fear'].includes(emotion)) return 'stressed';
  if (['sad', 'frustrated', 'angry', 'sadness', 'anger'].includes(emotion)) return 'negative';
  if (['calm', 'content', 'trust'].includes(emotion)) return 'positive';
  return 'neutral';
}

export function mapRelationshipStageLabel(stageRaw?: string): BanterContext['relationshipStage'] {
  if (stageRaw === undefined || stageRaw === '') return undefined;
  const stage = stageRaw.toLowerCase();
  if (stage.includes('new') || stage.includes('first')) return 'new';
  if (stage.includes('build') || stage.includes('getting')) return 'building';
  if (stage.includes('establish') || stage.includes('trust')) return 'established';
  if (stage.includes('deep') || stage.includes('partner')) return 'deep';
  return undefined;
}
