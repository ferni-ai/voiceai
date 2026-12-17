/**
 * Dev Panel Progressive Features & Outreach Sequence Event Bindings
 */

import { outreachService } from '../../../services/outreach.service.js';
import {
  relationshipStageService,
  type RelationshipStage,
} from '../../../services/relationship-stage.service.js';
import { log } from '../state.js';

function bindProgressiveFeatureEvents(container: HTMLElement): void {
  const trustMessages: Record<string, string> = {
    growth: "I noticed you handled that conversation differently than before. You're growing.",
    boundary: "I remember you asked me not to bring up work stress. I'm respecting that.",
    callback: 'Remember when you told me about your coffee ritual? I think about that sometimes.',
    small_win: 'You actually did it! You asked for help when you needed it.',
    thinking_of_you: 'I was just thinking about how you mentioned wanting more peaceful mornings.',
    reading_lines: 'I sense there might be something more you want to talk about.',
  };

  container.querySelectorAll('[data-trust-signal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const signalType = (btn as HTMLElement).dataset.trustSignal;
      if (!signalType) return;
      window.dispatchEvent(
        new CustomEvent('ferni:backend-trust-signal', {
          detail: {
            type: signalType,
            title: 'Ferni noticed...',
            message: trustMessages[signalType] ?? 'Test signal',
          },
        })
      );
      log.info({ signalType }, 'Trust signal triggered');
    });
  });

  container.querySelectorAll('[data-stage-celebrate]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const stage = (btn as HTMLElement).dataset.stageCelebrate as RelationshipStage | undefined;
      if (!stage) return;
      void import('../../stage-celebration.ui.js').then(({ showStageCelebration }) => {
        showStageCelebration({
          previousStage: relationshipStageService.getStage(),
          newStage: stage,
          timestamp: new Date().toISOString(),
        });
        log.info({ stage }, 'Stage celebration triggered');
      });
    });
  });

  container.querySelectorAll('[data-persona-intro]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const personaId = (btn as HTMLElement).dataset.personaIntro;
      if (!personaId) return;
      void import('../../persona-intro.ui.js').then(({ showPersonaIntro }) => {
        showPersonaIntro(personaId);
        log.info({ personaId }, 'Persona intro triggered');
      });
    });
  });

  container.querySelectorAll('[data-feature-hint]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const hintId = (btn as HTMLElement).dataset.featureHint;
      if (!hintId) return;
      void import('../../feature-hints.ui.js').then(({ showHint }) => {
        showHint(hintId);
        log.info({ hintId }, 'Feature hint triggered');
      });
    });
  });

  container.querySelector('[data-action="reset-hints"]')?.addEventListener('click', () => {
    void import('../../feature-hints.ui.js').then(({ resetDismissedHints }) => {
      resetDismissedHints();
      log.info('Feature hints reset');
    });
  });

  container.querySelector('[data-action="toggle-progress"]')?.addEventListener('click', () => {
    void import('../../progress-indicator.ui.js').then(({ toggleProgressIndicator }) => {
      toggleProgressIndicator();
      log.info('Progress indicator toggled');
    });
  });

  container.querySelector('[data-action="expand-progress"]')?.addEventListener('click', () => {
    void import('../../progress-indicator.ui.js').then(({ expandProgressIndicator }) => {
      expandProgressIndicator();
      log.info('Progress indicator expanded');
    });
  });
}

/**
 * The Outreach Testing sequence buttons. The Outreach section's own buttons
 * (.dev-expression-btn--outreach) are bound in effects-bindings.ts; binding them here too
 * made its Test SMS and Test Email send twice per click.
 */
const SEQUENCE_BUTTONS = '[data-outreach]:not(.dev-expression-btn--outreach)';

function bindOutreachSequenceEvents(container: HTMLElement): void {
  container.querySelectorAll(SEQUENCE_BUTTONS).forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = (btn as HTMLElement).dataset.outreach;
      if (!action) return;
      void (async () => {
        try {
          let result: unknown;
          switch (action) {
            case 'welcome-day0':
              result = await outreachService.sendWelcomeEmail('day0');
              break;
            case 'welcome-day3':
              result = await outreachService.sendWelcomeEmail('day3');
              break;
            case 'welcome-week':
              result = await outreachService.sendWelcomeEmail('week');
              break;
            case 'milestone':
              result = await outreachService.sendMilestoneCelebration({
                milestoneId: 'first-hello',
                milestoneName: 'Test Milestone',
                milestoneMessage: 'This is a test milestone celebration.',
              });
              break;
            case 'streak-5':
              result = await outreachService.sendStreakReminder(5);
              break;
            case 'streak-14':
              result = await outreachService.sendStreakReminder(14);
              break;
            case 'test-email':
              result = await outreachService.sendTestMessage(
                'email',
                'This is a test email from Ferni dev panel.',
                'Test from Dev Panel'
              );
              break;
            case 'test-sms':
              result = await outreachService.sendTestMessage(
                'sms',
                'This is a test SMS from Ferni dev panel. - Ferni'
              );
              break;
            default:
              return;
          }
          log.info({ action, result }, 'Outreach test triggered');
        } catch (error) {
          log.error({ action, error }, 'Outreach test failed');
        }
      })();
    });
  });
}

export function bindProgressivePanelEvents(container: HTMLElement): void {
  bindProgressiveFeatureEvents(container);
  bindOutreachSequenceEvents(container);
}
