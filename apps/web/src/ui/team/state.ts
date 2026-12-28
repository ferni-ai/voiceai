import type { SpeakerId } from '../../types/persona.js';

let rosterContainer: HTMLElement | null = null;
export const teamMemberElements: Map<SpeakerId, HTMLElement> = new Map();
export const cleanupFunctions: (() => void)[] = [];

const activeTimeouts: Set<ReturnType<typeof setTimeout>> = new Set();
let ariaLiveRegion: HTMLElement | null = null;

export function getRosterContainer(): HTMLElement | null {
  return rosterContainer;
}

export function setRosterContainer(el: HTMLElement | null): void {
  rosterContainer = el;
}

export function trackedTimeout(callback: () => void, delay: number): ReturnType<typeof setTimeout> {
  const id = setTimeout(() => {
    activeTimeouts.delete(id);
    callback();
  }, delay);
  activeTimeouts.add(id);
  return id;
}

export function clearAllTrackedTimeouts(): void {
  for (const id of activeTimeouts) {
    clearTimeout(id);
  }
  activeTimeouts.clear();
}

export function createAriaLiveRegion(): void {
  if (ariaLiveRegion) return;

  ariaLiveRegion = document.createElement('div');
  ariaLiveRegion.setAttribute('aria-live', 'polite');
  ariaLiveRegion.setAttribute('aria-atomic', 'true');
  ariaLiveRegion.setAttribute('role', 'status');
  ariaLiveRegion.style.cssText = `
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  `;
  ariaLiveRegion.className = 'sr-only';
  document.body.appendChild(ariaLiveRegion);
}

export function announceToScreenReader(message: string): void {
  if (!ariaLiveRegion) return;

  ariaLiveRegion.textContent = '';
  trackedTimeout(() => {
    if (ariaLiveRegion) {
      ariaLiveRegion.textContent = message;
    }
  }, 50);
}

export function disposeTeamState(): void {
  clearAllTrackedTimeouts();

  for (const fn of cleanupFunctions) {
    fn();
  }
  cleanupFunctions.length = 0;
  teamMemberElements.clear();

  if (ariaLiveRegion && ariaLiveRegion.parentNode) {
    ariaLiveRegion.parentNode.removeChild(ariaLiveRegion);
    ariaLiveRegion = null;
  }
}
