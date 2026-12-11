/**
 * Unit tests for push-notification-messages.ts
 *
 * Verifies:
 * - Accurate persona-domain attribution (catching historical Jordan/Peter/Nayan/Alex swaps)
 * - Zero emojis across all ritual reminders and streak milestones
 * - Zero forbidden AI/corporate/guilt-trip language
 * - Push character cap (<= 120 chars) on every message
 */

import { describe, expect, it } from 'vitest';

import {
  RITUAL_REMINDER_MESSAGES,
  STREAK_MILESTONE_MESSAGES,
} from '../push-notification-messages.js';

const PUSH_MAX_CHARS = 120;

const EMOJI_SCAN =
  /[\p{Extended_Pictographic}\p{Regional_Indicator}\u{FE0E}\u{FE0F}\u{20E3}\u{2600}-\u{27BF}]/gu;

const FORBIDDEN_COPY =
  /\b(?:ai|a\.i\.|chat\x62ot|assistant|\x62ot|platform|solu\x74ion|lever\x61ge|util\x69ze|algorithm|user|users)\b|just checking in|don't hesitate/i;

function hasEmoji(text: string): boolean {
  EMOJI_SCAN.lastIndex = 0;
  return EMOJI_SCAN.test(text);
}

describe('push-notification-messages', () => {
  const allRitualEntries = Object.entries(RITUAL_REMINDER_MESSAGES);
  const allMilestoneEntries = Object.entries(STREAK_MILESTONE_MESSAGES);

  it('contains zero emojis, zero forbidden words, and stays <= 120 chars for all ritual reminders', () => {
    expect(allRitualEntries.length).toBeGreaterThanOrEqual(6);

    for (const [persona, messages] of allRitualEntries) {
      expect(messages.length, `${persona} should have ritual messages`).toBeGreaterThan(0);
      for (const msg of messages) {
        expect(hasEmoji(msg), `${persona} ritual message had emoji: ${msg}`).toBe(false);
        expect(
          FORBIDDEN_COPY.test(msg),
          `${persona} ritual message had forbidden copy: ${msg}`
        ).toBe(false);
        expect(
          msg.length,
          `${persona} ritual message exceeded 120 chars: ${msg}`
        ).toBeLessThanOrEqual(PUSH_MAX_CHARS);
      }
    }
  });

  it('contains zero emojis, zero forbidden words, and stays <= 120 chars for all streak milestones', () => {
    expect(allMilestoneEntries.length).toBeGreaterThanOrEqual(5);

    for (const [days, messages] of allMilestoneEntries) {
      expect(messages.length, `${days}-day milestone should have messages`).toBeGreaterThan(0);
      for (const msg of messages) {
        expect(hasEmoji(msg), `${days}-day milestone had emoji: ${msg}`).toBe(false);
        expect(FORBIDDEN_COPY.test(msg), `${days}-day milestone had forbidden copy: ${msg}`).toBe(
          false
        );
        expect(msg.length, `${days}-day milestone exceeded 120 chars: ${msg}`).toBeLessThanOrEqual(
          PUSH_MAX_CHARS
        );
      }
    }
  });

  it('maps each persona to their accurate domain (no Jordan/Peter/Nayan/Alex swaps)', () => {
    const joined = (key: string): string =>
      (RITUAL_REMINDER_MESSAGES[key] ?? []).join(' ').toLowerCase();

    // Jordan = milestones and forward planning (NOT markets or meditation)
    const jordan = joined('jordan');
    expect(jordan).toMatch(/milestone|plan|coming up/);
    expect(jordan).not.toMatch(/market|portfolio|meditation/);

    // Peter = quantitative analysis and open research threads (NOT meditation/quiet pause)
    const peter = joined('peter');
    expect(peter).toMatch(/research|number|thread|pattern/);
    expect(peter).not.toMatch(/meditation|breathe|event/);

    // Nayan = quiet perspective and reflection (NOT calendar/markets/deadlines)
    const nayan = joined('nayan');
    expect(nayan).toMatch(/quiet|perspective|reflection|pause/);
    expect(nayan).not.toMatch(/market|deadline|calendar|sprint/);

    // Alex = crisp priorities and calendar/logistics (NOT meditation/markets)
    const alex = joined('alex');
    expect(alex).toMatch(/priorit|day|clear/);
    expect(alex).not.toMatch(/meditation|market/);

    // Maya = two-minute habits and routines
    const maya = joined('maya');
    expect(maya).toMatch(/two-minute|habit|routine|step/);

    // Ferni = warm whole-life check-in
    const ferni = joined('ferni');
    expect(ferni).toMatch(/day|mind|here|check/);
  });
});
