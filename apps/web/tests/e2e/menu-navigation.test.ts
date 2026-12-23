/**
 * Menu & Panel Visibility Predicate Contract Tests (real production module).
 *
 * Exercises the visibility predicates in `src/config/menu-visibility.ts` directly
 * (not full rendered menu DOM interactions, which live in Playwright menu E2E specs)
 * to verify hidden/unshipped surfaces are filtered across actions, sheets, and events.
 */

import { describe, expect, it } from 'vitest';
import {
  hiddenMenuActions,
  isIntegrationVisible,
  isMenuActionVisible,
  isPanelEventVisible,
  isPanelVisible,
  isSheetActionVisible,
  visibleIntegrations,
} from '../../src/config/menu-visibility.js';

describe('Menu & Panel Visibility E2E Contracts', () => {
  it('hides unready surfaces across menu actions, sheets, panels, and voice events', () => {
    const hidden = hiddenMenuActions();
    expect(hidden).toContain('household');
    expect(hidden).toContain('voice-enrollment');
    expect(hidden).toContain('discover-agents');
    expect(hidden).toContain('knowledge-quiz');
    expect(hidden).toContain('predictions');

    expect(isMenuActionVisible('household')).toBe(false);
    expect(isMenuActionVisible('voice-enrollment')).toBe(false);
    expect(isPanelVisible('voice-id')).toBe(false);
    expect(isPanelVisible('marketplace')).toBe(false);
    expect(isPanelEventVisible('ferni:open-predictions')).toBe(false);
    expect(isSheetActionVisible('music')).toBe(false);
  });

  it('keeps core production surfaces visible and reachable', () => {
    expect(isMenuActionVisible('your-year')).toBe(true);
    expect(isMenuActionVisible('all-connections')).toBe(true);
    expect(isIntegrationVisible('google-calendar')).toBe(true);

    const filtered = visibleIntegrations({
      health: [{ id: 'apple-health' }, { id: 'oura' }],
      calendar: [{ id: 'google-calendar' }],
    });
    expect(filtered.health).toBeUndefined();
    expect(filtered.calendar).toEqual([{ id: 'google-calendar' }]);
  });
});
