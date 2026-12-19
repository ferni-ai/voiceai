/**
 * EvalOps Dashboard Event Listeners
 *
 * Binds modal shell controls, tab switching, config toggles, and tab action
 * buttons.
 *
 * @module evalops-dashboard/listeners
 */

import { toast } from '../whisper.ui.js';
import type { DashboardState } from './types.js';

export interface ShellListenerHandlers {
  onClose: () => void;
  onRefresh: () => void;
  onSelectTab: (tab: DashboardState['activeTab']) => void;
  onKeydown: (e: KeyboardEvent) => void;
}

export interface ContentListenerHandlers {
  onToggleEvaluation: (enabled: boolean) => void;
  onUpdateSampleRate: (rate: number) => void;
  onRunQuickCheck: (personaId: string, response: string) => void;
}

export function attachDashboardShellListeners(
  container: HTMLElement | null,
  handlers: ShellListenerHandlers
): void {
  if (!container) return;

  container.querySelector('.close-btn')?.addEventListener('click', handlers.onClose);
  container.querySelector('.evalops-backdrop')?.addEventListener('click', handlers.onClose);
  container.querySelector('.refresh-btn')?.addEventListener('click', handlers.onRefresh);

  container.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-tab') as DashboardState['activeTab'];
      if (tab) {
        container.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        handlers.onSelectTab(tab);
      }
    });
  });

  document.addEventListener('keydown', handlers.onKeydown);
}

export function attachDashboardContentListeners(handlers: ContentListenerHandlers): void {
  const contentEl = document.getElementById('evalops-content');
  if (!contentEl) return;

  contentEl.querySelectorAll('[data-config]').forEach((el) => {
    if (el instanceof HTMLInputElement && el.type === 'checkbox') {
      el.addEventListener('change', () => {
        handlers.onToggleEvaluation(el.checked);
      });
    }

    if (el instanceof HTMLInputElement && el.type === 'range') {
      el.addEventListener('input', () => {
        const rangeValue = el.parentElement?.querySelector('.range-value');
        if (rangeValue) rangeValue.textContent = `${el.value}%`;
      });
      el.addEventListener('change', () => {
        handlers.onUpdateSampleRate(parseInt(el.value, 10));
      });
    }
  });

  contentEl.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.getAttribute('data-action');
      const personaId = btn.getAttribute('data-persona');

      switch (action) {
        case 'run-critical':
          toast.info('Running criticals...');
          break;
        case 'run-full':
          toast.info('Running full suite...');
          break;
        case 'test-voice':
          if (personaId) {
            const testResponse = 'This is a test response to evaluate voice consistency.';
            handlers.onRunQuickCheck(personaId, testResponse);
          }
          break;
        case 'view-fingerprint':
          toast.info(`Viewing fingerprint for ${personaId}`);
          break;
      }
    });
  });
}
