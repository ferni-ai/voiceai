/** Action handlers for Team Insights cards (Acknowledge & Talk to Persona). */

import { t } from '../i18n/index.js';
import { apiPost } from '../utils/api.js';
import { toast } from './whisper.ui.js';

export interface TeamInsightActionHandlers {
  onClose: () => void;
  onAcknowledged: (insightId: string) => void;
}

export function bindTeamInsightCardActions(
  listEl: HTMLElement,
  handlers: TeamInsightActionHandlers
): void {
  listEl.querySelectorAll<HTMLButtonElement>('[data-insight-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.insightAction;
      const insightId = btn.dataset.insightId;
      if (!action || !insightId) return;

      if (action === 'talk') {
        const personaId = btn.dataset.personaId || 'ferni';
        handlers.onClose();
        window.dispatchEvent(
          new CustomEvent('ferni:start-conversation', {
            detail: { personaId, threadId: insightId },
          })
        );
        return;
      }

      if (action === 'acknowledge') {
        btn.disabled = true;
        void apiPost(`/api/team-insights/acknowledge/${encodeURIComponent(insightId)}`).then(
          (res) => {
            if (res.ok) {
              handlers.onAcknowledged(insightId);
            } else {
              btn.disabled = false;
              toast.error(t('teamInsights.acknowledgeFailed'));
            }
          }
        );
      }
    });
  });
}
