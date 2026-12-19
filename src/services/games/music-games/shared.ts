/**
 * Shared state helpers for Music Games.
 *
 * @module services/games/music-games/shared
 */

import type { GameMemory } from '../../../types/user-profile.js';

let sharedGameMemory: GameMemory | null = null;

export function getSharedGameMemory(): GameMemory | null {
  return sharedGameMemory;
}

export function setSharedGameMemory(memory: GameMemory | null): void {
  sharedGameMemory = memory;
}

export function toGameState<T extends object>(state: T): Record<string, unknown> {
  return Object.fromEntries(Object.entries(state));
}

export function asGameState<T>(gameData: Record<string, unknown>): T {
  const ref: unknown = gameData;
  return ref as T;
}

export function pickRandom<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)] ?? items[0];
}

export function pickStyleMessage(
  messagesByStyle: Record<string, readonly string[]>,
  style: string
): string {
  const bucket = messagesByStyle[style] ?? messagesByStyle.warm ?? [];
  return pickRandom(bucket);
}

export async function delayMs(ms: number): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}
