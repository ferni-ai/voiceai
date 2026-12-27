/**
 * Pins the research insights while their entries move out of wisdom.ts in parts (#5903).
 * Order: every entry stays, in main's order, read through getResearchInsight() by stepping
 * its random pick across every slot, so the assembled array stays private.
 * Fields: each moved chunk keeps main's entries exactly (topic, finding, jackSays, source).
 */

import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PRINCIPLES_AND_ADVICE_RESEARCH } from '../data/research-principles-and-advice.js';
import { getResearchInsight } from '../wisdom.js';

// All values measured on main 5a9f6287, before any part of the move.
const MAIN_COUNT = 60;
const MAIN_ORDER_SHA256 = '90aef0e8d30c87166787e129398233e720a3744a975489fdf3fa54cd59a7b96a';

function sha256Json(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

describe('research insights', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps main's entries in main's order", () => {
    const replies: string[] = [];
    for (let slot = 0; slot < MAIN_COUNT; slot++) {
      vi.spyOn(Math, 'random').mockReturnValue((slot + 0.5) / MAIN_COUNT);
      replies.push(getResearchInsight());
    }
    expect(new Set(replies).size).toBe(MAIN_COUNT);
    expect(sha256Json(replies)).toBe(MAIN_ORDER_SHA256);
  });

  it("keeps every field of the principles and advice chunk (main's first 17 entries)", () => {
    expect(PRINCIPLES_AND_ADVICE_RESEARCH).toHaveLength(17);
    expect(sha256Json(PRINCIPLES_AND_ADVICE_RESEARCH)).toBe(
      'b25bb028fcdb3dd94e9a9f2d270762e18df7211ce38cc4c2de25a2c4b5ab127a'
    );
  });
});
