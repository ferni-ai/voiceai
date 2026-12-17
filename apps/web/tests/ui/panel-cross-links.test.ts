/**
 * Retrospective panel consolidation & cross-navigation tests:
 * - Grouped settings menu elevates Your Day & What Ferni Knows as hero items.
 * - Your Story, What I'm Noticing, and Trust & Growth provide working cross-links
 *   to Your Day and What Ferni Knows.
 *
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/utils/api.js', () => ({
  apiGet: vi.fn(async () => ({ ok: true, status: 200, data: {} })),
  apiPost: vi.fn(async () => ({ ok: true, status: 200, data: {} })),
  getUserId: () => 'u1',
}));

import { initI18n } from '../../src/i18n/index.js';
import { getInsightsView } from '../../src/ui/insights-view.ui.js';
import { menuGroups } from '../../src/ui/settings-menu/groups.js';
import { hideTrustDashboard, showTrustDashboard } from '../../src/ui/trust-dashboard.ui.js';
import { createDemoStoryData } from '../../src/ui/visualizations/index.js';
import { getYourStoryUI } from '../../src/ui/your-story-dashboard.ui.js';

describe('grouped menu hero items and cross-panel links', () => {
  beforeEach(async () => {
    await initI18n();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ recentCare: [], totalActions: 0 }), { status: 200 }))
    );
  });

  afterEach(() => {
    getYourStoryUI().destroy();
    getInsightsView().destroy();
    hideTrustDashboard();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('places Your Day and What Ferni Knows as first hero items in their groups', () => {
    const groups = menuGroups({ chipIn: true, memoryControl: true });
    const yourDay = groups.find((g) => g.id === 'yourDay');
    const whatIRemember = groups.find((g) => g.id === 'whatIRemember');

    expect(yourDay?.rows[0]?.action).toBe('hub');
    expect(yourDay?.rows[0]?.hero).toBe(true);
    expect(whatIRemember?.rows[0]?.action).toBe('cognitive');
    expect(whatIRemember?.rows[0]?.hero).toBe(true);
  });

  it('wires Your Story cross-navigation links to Your Day and What Ferni Knows', () => {
    const hubSpy = vi.fn();
    const knownSpy = vi.fn();
    window.addEventListener('ferni:open-hub', hubSpy, { once: true });
    window.addEventListener('ferni:open-known', knownSpy, { once: true });

    getYourStoryUI().show(createDemoStoryData('demo-user'));

    const hubBtn = document.querySelector<HTMLButtonElement>('.panel-cross-links__btn[data-cross-nav="hub"]');
    const knownBtn = document.querySelector<HTMLButtonElement>('.panel-cross-links__btn[data-cross-nav="known"]');
    expect(hubBtn?.textContent).toBe('See all promises in Your Day');
    expect(knownBtn?.textContent).toBe('Review & correct facts in What Ferni Knows');

    hubBtn?.click();
    expect(hubSpy).toHaveBeenCalledTimes(1);

    getYourStoryUI().show(createDemoStoryData('demo-user'));
    document.querySelector<HTMLButtonElement>('.panel-cross-links__btn[data-cross-nav="known"]')?.click();
    expect(knownSpy).toHaveBeenCalledTimes(1);
  });

  it('wires What I\'m Noticing and Trust & Growth cross-links to Your Day and What Ferni Knows', async () => {
    const hubSpy = vi.fn();
    const knownSpy = vi.fn();
    window.addEventListener('ferni:open-hub', hubSpy);
    window.addEventListener('ferni:open-known', knownSpy);

    const insights = getInsightsView();
    insights.initialize();
    insights.show();
    document.querySelector<HTMLButtonElement>('.insights-view .panel-cross-links__btn[data-cross-nav="hub"]')?.click();
    expect(hubSpy).toHaveBeenCalledTimes(1);

    await showTrustDashboard();
    document.querySelector<HTMLButtonElement>('.trust-dashboard-overlay .panel-cross-links__btn[data-cross-nav="known"]')?.click();
    expect(knownSpy).toHaveBeenCalledTimes(1);

    window.removeEventListener('ferni:open-hub', hubSpy);
    window.removeEventListener('ferni:open-known', knownSpy);
  });
});
