/**
 * Personalized reflection copy, star generators, and persona initials for Winter Solstice UI.
 *
 * @module ui/winter-solstice/content-and-stars
 */

import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import type { SolsticeContext, SolsticeReflection, Star } from './types.js';

export function generateReflection(context: SolsticeContext): SolsticeReflection {
  const name = context.userName || t('solsticeMoment.defaultName');
  const conversations = context.conversationsThisYear || 0;
  const days = context.daysSinceFirstChat || 0;
  const stage = context.relationshipStage || 'stranger';

  const titles: Record<string, string> = {
    stranger: t('solsticeMoment.title.stranger'),
    acquaintance: t('solsticeMoment.title.acquaintance'),
    friend: t('solsticeMoment.title.friend', { name }),
    trusted_advisor: t('solsticeMoment.title.trustedAdvisor', { name }),
  };

  const subtitles: Record<string, string> = {
    stranger: t('solsticeMoment.subtitle.stranger'),
    acquaintance: tp('solsticeMoment.subtitle.acquaintance', days),
    friend: tp('solsticeMoment.subtitle.friend', conversations),
    trusted_advisor: t('solsticeMoment.subtitle.trustedAdvisor'),
  };

  let reflection: string;
  if (conversations === 0) {
    reflection = t('solsticeMoment.reflection.none');
  } else if (conversations < 10) {
    reflection = tp('solsticeMoment.reflection.few', conversations);
  } else if (conversations < 50) {
    reflection = t('solsticeMoment.reflection.some', { count: conversations });
  } else {
    reflection = t('solsticeMoment.reflection.many', { count: conversations, name });
  }

  const promises: Record<string, string> = {
    stranger: t('solsticeMoment.promise.stranger'),
    acquaintance: t('solsticeMoment.promise.acquaintance'),
    friend: t('solsticeMoment.promise.friend'),
    trusted_advisor: t('solsticeMoment.promise.trustedAdvisor'),
  };

  return {
    title: titles[stage] ?? t('solsticeMoment.title.default'),
    subtitle: subtitles[stage] ?? t('solsticeMoment.subtitle.default'),
    reflection,
    promise: promises[stage] ?? promises.stranger ?? '',
  };
}

export function generateMemoryStars(topics: string[]): Star[] {
  if (!topics.length) return [];

  const centerX = 960;
  const startY = 150;
  const arcWidth = 600;
  const arcHeight = 100;

  return topics.slice(0, 5).map((topic, i) => {
    const angle = (Math.PI / (topics.length + 1)) * (i + 1);
    return {
      x: centerX - arcWidth / 2 + (Math.cos(angle) * arcWidth) / 2 + arcWidth / 2,
      y: startY + Math.sin(angle) * arcHeight,
      size: 8 + Math.random() * 4,
      brightness: 0.8 + Math.random() * 0.2,
      label: topic,
      delay: i * 200,
    };
  });
}

export function generateAmbientStars(count: number): Star[] {
  const stars: Star[] = [];
  for (let i = 0; i < count; i++) {
    stars.push({
      x: Math.random() * 1920,
      y: Math.random() * 400 + 50,
      size: 1 + Math.random() * 3,
      brightness: 0.3 + Math.random() * 0.7,
      delay: Math.random() * 2000,
    });
  }
  return stars;
}

export function getPersonaInitial(id: string): string {
  const initials: Record<string, string> = {
    ferni: 'FE',
    'peter-john': 'PJ',
    'alex-chen': 'AC',
    'maya-santos': 'MS',
    'jordan-taylor': 'JT',
    'nayan-patel': 'NP',
  };
  return initials[id] || id.charAt(0).toUpperCase();
}
