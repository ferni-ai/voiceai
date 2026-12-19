/**
 * Shared types, category metadata, and timing helpers for Ferni Moments UI.
 *
 * @module ferni-moments/types
 */

export type MomentIconKey =
  | 'celebration'
  | 'lightbulb'
  | 'heart'
  | 'thinking'
  | 'coffee'
  | 'sun'
  | 'flame'
  | 'moon'
  | 'cloudMoon'
  | 'music'
  | 'sparkles'
  | 'bookOpen'
  | 'sprout'
  | 'hand'
  | 'handshake'
  | 'cake'
  | 'trophy'
  | 'arrowUp'
  | 'trendingUp'
  | 'bedSingle'
  | 'snowflake'
  | 'thermometer'
  | 'wind';

export type MomentType =
  // Emotional
  | 'celebration'
  | 'warmGlow'
  | 'lightbulb'
  | 'hearts'
  | 'thinking'
  // Time-of-day
  | 'coffee'
  | 'sunshine'
  | 'cozy'
  | 'moonlight'
  | 'sleepy'
  // Contextual
  | 'musicNotes'
  | 'sparkle'
  | 'books'
  | 'growing'
  // Connection
  | 'wave'
  | 'nod'
  | 'headTilt'
  | 'highFive'
  | 'fistBump'
  // Milestones
  | 'birthday'
  | 'streakFire'
  | 'trophy'
  | 'levelUp'
  // Human touches
  | 'yawn'
  | 'stretch'
  | 'breathe'
  | 'blink'
  | 'shiver'
  | 'fan';

export type MomentCategory =
  | 'emotional'
  | 'timeOfDay'
  | 'contextual'
  | 'connection'
  | 'milestone'
  | 'human';

export interface MomentConfig {
  /** Lucide SVG icon key (from ICONS object) - NO emojis per brand guidelines */
  icon?: MomentIconKey;
  duration: number;
  animation: 'float' | 'pulse' | 'bounce' | 'fade' | 'shake' | 'grow' | 'spin';
  count?: number; // How many particles/icons to show
  sound?: boolean;
  avatarReaction?: 'bounce' | 'tilt' | 'nod' | 'shake' | 'glow' | 'pulse';
  /** Icon color - uses CSS variable */
  color?: string;
}

export interface MomentVisualTokens {
  warningAmber: string;
  errorRose: string;
  coffeeBrown: string;
  warmClay: string;
  nightSlate: string;
  personaPrimary: string;
  avatarGlowFilter: string;
  avatarResetFilter: string;
  iconDropShadow: string;
  iconFilterTransition: string;
  auraGlow: string;
  auraTint: string;
  reducedDisplay: string;
}

export const MOMENT_CATEGORIES: Record<MomentCategory, MomentType[]> = {
  emotional: ['celebration', 'warmGlow', 'lightbulb', 'hearts', 'thinking'],
  timeOfDay: ['coffee', 'sunshine', 'cozy', 'moonlight', 'sleepy'],
  contextual: ['musicNotes', 'sparkle', 'books', 'growing'],
  connection: ['wave', 'nod', 'headTilt', 'highFive', 'fistBump'],
  milestone: ['birthday', 'streakFire', 'trophy', 'levelUp'],
  human: ['yawn', 'stretch', 'breathe', 'blink', 'shiver', 'fan'],
};

export function getMomentsByCategory(category: MomentCategory): MomentType[] {
  return MOMENT_CATEGORIES[category] || [];
}

/** GSAP helper - convert ms to seconds */
export const toSeconds = (ms: number): number => ms / 1000;
