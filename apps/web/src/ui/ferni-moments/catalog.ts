/**
 * Moment configuration catalog for Ferni Moments UI.
 *
 * @module ferni-moments/catalog
 */

import type { MomentConfig, MomentType, MomentVisualTokens } from './types.js';

type PrimaryMomentType =
  | 'celebration'
  | 'warmGlow'
  | 'lightbulb'
  | 'hearts'
  | 'thinking'
  | 'coffee'
  | 'sunshine'
  | 'cozy'
  | 'moonlight'
  | 'sleepy'
  | 'musicNotes'
  | 'sparkle'
  | 'books'
  | 'growing';

type SecondaryMomentType = Exclude<MomentType, PrimaryMomentType>;

function createPrimaryMoments(
  tokens: MomentVisualTokens
): Record<PrimaryMomentType, MomentConfig> {
  return {
    celebration: {
      icon: 'celebration',
      duration: 2000,
      animation: 'float',
      count: 3,
      avatarReaction: 'bounce',
      color: 'var(--persona-primary)',
    },
    warmGlow: {
      duration: 3000,
      animation: 'pulse',
      avatarReaction: 'glow',
    },
    lightbulb: {
      icon: 'lightbulb',
      duration: 1500,
      animation: 'bounce',
      count: 1,
      avatarReaction: 'bounce',
      color: tokens.warningAmber,
    },
    hearts: {
      icon: 'heart',
      duration: 2500,
      animation: 'float',
      count: 3,
      color: tokens.errorRose,
    },
    thinking: {
      icon: 'thinking',
      duration: 2000,
      animation: 'pulse',
      count: 1,
      avatarReaction: 'tilt',
      color: 'var(--persona-secondary)',
    },
    coffee: {
      icon: 'coffee',
      duration: 3000,
      animation: 'fade',
      count: 1,
      color: tokens.coffeeBrown,
    },
    sunshine: {
      icon: 'sun',
      duration: 2500,
      animation: 'pulse',
      count: 1,
      avatarReaction: 'glow',
      color: tokens.warmClay,
    },
    cozy: {
      icon: 'flame',
      duration: 3000,
      animation: 'fade',
      avatarReaction: 'glow',
      color: tokens.warmClay,
    },
    moonlight: {
      icon: 'moon',
      duration: 2500,
      animation: 'fade',
      count: 1,
      color: tokens.nightSlate,
    },
    sleepy: {
      icon: 'cloudMoon',
      duration: 3000,
      animation: 'float',
      count: 1,
      avatarReaction: 'nod',
      color: tokens.nightSlate,
    },
    musicNotes: {
      icon: 'music',
      duration: 2500,
      animation: 'float',
      count: 3,
      avatarReaction: 'bounce',
      color: 'var(--persona-primary)',
    },
    sparkle: {
      icon: 'sparkles',
      duration: 2000,
      animation: 'spin',
      count: 4,
      color: tokens.warningAmber,
    },
    books: {
      icon: 'bookOpen',
      duration: 2000,
      animation: 'bounce',
      count: 1,
      avatarReaction: 'nod',
      color: 'var(--persona-secondary)',
    },
    growing: {
      icon: 'sprout',
      duration: 2500,
      animation: 'grow',
      count: 1,
      avatarReaction: 'glow',
      color: tokens.personaPrimary,
    },
  };
}

function createSecondaryMoments(
  tokens: MomentVisualTokens
): Record<SecondaryMomentType, MomentConfig> {
  return {
    wave: {
      icon: 'hand',
      duration: 1500,
      animation: 'shake',
      count: 1,
      avatarReaction: 'bounce',
      color: 'var(--persona-primary)',
    },
    nod: {
      duration: 1000,
      animation: 'fade',
      avatarReaction: 'nod',
    },
    headTilt: {
      duration: 1200,
      animation: 'fade',
      avatarReaction: 'tilt',
    },
    highFive: {
      icon: 'hand',
      duration: 1200,
      animation: 'bounce',
      count: 1,
      avatarReaction: 'bounce',
      color: 'var(--persona-primary)',
    },
    fistBump: {
      icon: 'handshake',
      duration: 1200,
      animation: 'bounce',
      count: 1,
      avatarReaction: 'bounce',
      color: 'var(--persona-primary)',
    },
    birthday: {
      icon: 'cake',
      duration: 3000,
      animation: 'bounce',
      count: 1,
      avatarReaction: 'bounce',
      color: tokens.warmClay,
    },
    streakFire: {
      icon: 'flame',
      duration: 2000,
      animation: 'pulse',
      count: 3,
      avatarReaction: 'glow',
      color: tokens.warmClay,
    },
    trophy: {
      icon: 'trophy',
      duration: 2500,
      animation: 'bounce',
      count: 1,
      avatarReaction: 'bounce',
      color: tokens.warningAmber,
    },
    levelUp: {
      icon: 'trendingUp',
      duration: 2000,
      animation: 'float',
      count: 1,
      avatarReaction: 'glow',
      color: 'var(--persona-primary)',
    },
    yawn: {
      icon: 'cloudMoon',
      duration: 2000,
      animation: 'fade',
      count: 1,
      avatarReaction: 'tilt',
      color: 'var(--color-text-muted)',
    },
    stretch: {
      duration: 1500,
      animation: 'fade',
      avatarReaction: 'bounce',
    },
    breathe: {
      duration: 3000,
      animation: 'pulse',
      avatarReaction: 'pulse',
    },
    blink: {
      duration: 300,
      animation: 'fade',
    },
    shiver: {
      icon: 'snowflake',
      duration: 1500,
      animation: 'shake',
      count: 1,
      avatarReaction: 'shake',
      color: tokens.nightSlate,
    },
    fan: {
      icon: 'wind',
      duration: 2000,
      animation: 'shake',
      count: 1,
      avatarReaction: 'pulse',
      color: tokens.warmClay,
    },
  };
}

export function createMomentsCatalog(
  tokens: MomentVisualTokens
): Record<MomentType, MomentConfig> {
  return {
    ...createPrimaryMoments(tokens),
    ...createSecondaryMoments(tokens),
  };
}
