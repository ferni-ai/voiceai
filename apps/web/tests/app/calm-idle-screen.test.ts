/**
 * Calm idle screen: with the flag on, <body> is marked so styles/calm-idle.css
 * hides the split-heart badge, a one-person picker and the rituals count while
 * no call runs; with it off nothing is marked and the idle screen is unchanged.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  CALM_IDLE_CLASS,
  RESTING_CLASS,
  STOCK_HELPER_KEY,
  disposeCalmIdleScreen,
  initCalmIdleScreen,
} from '../../src/app/calm-idle-screen.js';
import { CALM_IDLE_STORAGE_KEY } from '../../src/config/calm-idle.js';
import { appState } from '../../src/state/app.state.js';

const css = readFileSync(join(__dirname, '../../src/styles/calm-idle.css'), 'utf8');
const html = readFileSync(join(__dirname, '../../index.html'), 'utf8');

describe('calm idle screen', () => {
  afterEach(() => {
    disposeCalmIdleScreen();
    localStorage.removeItem(CALM_IDLE_STORAGE_KEY);
    appState.set('connection', 'disconnected');
  });

  it('marks nothing with the flag off', () => {
    initCalmIdleScreen();
    expect(document.body.classList.contains(CALM_IDLE_CLASS)).toBe(false);
    expect(document.body.classList.contains(RESTING_CLASS)).toBe(false);
  });

  it('leaves the stock helper line alone with the flag off', () => {
    document.body.innerHTML = `<p id="helperText" data-i18n="${STOCK_HELPER_KEY}">Your personal guide</p>`;
    initCalmIdleScreen();
    const helper = document.getElementById('helperText');
    expect(helper?.textContent).toBe('Your personal guide');
    expect(helper?.getAttribute('data-i18n')).toBe(STOCK_HELPER_KEY);
  });

  it('drops the stock "Your personal guide" line, which repeats the role chip', () => {
    expect(html).toMatch(new RegExp(`id="helperText"[^>]*data-i18n="${STOCK_HELPER_KEY}"`));
    localStorage.setItem(CALM_IDLE_STORAGE_KEY, '1');
    document.body.innerHTML = `<p id="helperText" data-i18n="${STOCK_HELPER_KEY}">Your personal guide</p>`;
    initCalmIdleScreen();
    const helper = document.getElementById('helperText');
    expect(helper?.textContent).toBe('');
    expect(helper?.hasAttribute('data-i18n')).toBe(false);
  });

  it('keeps a greeting already in the helper line', () => {
    localStorage.setItem(CALM_IDLE_STORAGE_KEY, '1');
    document.body.innerHTML = '<p id="helperText">Good to see you again</p>';
    initCalmIdleScreen();
    expect(document.getElementById('helperText')?.textContent).toBe('Good to see you again');
  });

  it('marks the page resting out of a call, and not during one', () => {
    localStorage.setItem(CALM_IDLE_STORAGE_KEY, '1');
    appState.set('connection', 'disconnected');
    initCalmIdleScreen();
    expect(document.body.classList.contains(CALM_IDLE_CLASS)).toBe(true);
    expect(document.body.classList.contains(RESTING_CLASS)).toBe(true);

    appState.set('connection', 'connected');
    expect(document.body.classList.contains(RESTING_CLASS)).toBe(false);

    appState.set('connection', 'disconnected');
    expect(document.body.classList.contains(RESTING_CLASS)).toBe(true);
  });

  it('hides the badge, a one-person picker and the rituals count only while resting', () => {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...rules.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim());
    expect(selectors.length).toBe(3);
    for (const selector of selectors) expect(selector.startsWith(`.${RESTING_CLASS}`)).toBe(true);
    expect(rules).toMatch(/\.unified-indicator:not\(/);
    expect(rules).toMatch(/\.unified-indicator:not\([\s\S]*?\)\s*\{[^}]*visibility\s*:\s*hidden/);
    expect(rules).toContain('#teamRoster:not(:has(> .team-member ~ .team-member))');
    expect(rules).toContain('#engagementBadge');
    expect(html).toContain('href="/src/styles/calm-idle.css"');
  });

  it('hides the roster only when it has one member, even with a divider after Ferni', () => {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const rosterRule = [...rules.matchAll(/([^{}]+)\{/g)]
      .map((m) => m[1].trim())
      .find((selector) => selector.includes('#teamRoster'));
    expect(rosterRule).toBeDefined();
    const member = '<button class="team-member"></button>';
    const divider = '<span class="team-divider"></span>';
    const hidden = (roster: string): boolean => {
      document.body.innerHTML = `<div id="teamRoster">${roster}</div>`;
      document.body.classList.add(RESTING_CLASS);
      return document.querySelector(rosterRule ?? '') !== null;
    };
    expect(hidden(member)).toBe(true);
    // roster-builder.ts puts a .team-divider after Ferni, so two people are not adjacent.
    expect(hidden(member + divider + member)).toBe(false);
    expect(hidden(member + divider + member + member)).toBe(false);
  });
});
