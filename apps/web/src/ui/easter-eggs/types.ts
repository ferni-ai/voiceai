/**
 * Easter Eggs UI — Shared types and CSS token contract
 *
 * @module easter-eggs/types
 */

export type SecretCode = 'konami' | 'disco' | 'matrix' | 'rainbow';

export interface Achievement {
  id: string;
  nameKey: string;
  descriptionKey: string;
  unlocked: boolean;
  unlockedAt?: number;
}

export type TrackedTimeoutFn = (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;

export interface EasterEggsCssTokens {
  matrixBg: string;
  matrixFg: string;
  personaPrimary: string;
  personaSecondary: string;
  eyeWhite: string;
  eyeIris: string;
  eyePupil: string;
  achievementShadow: string;
  lidDuration: string;
  pettingDuration: string;
  fs24: string;
  fs28: string;
  fs14: string;
  fs12: string;
}
