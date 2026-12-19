/**
 * Dev Panel Soul, Avatar Lamp, Handoff, Expression, Narrative, Moments & Milestones Bindings
 */

import { triggerTestArc, triggerTestBeat, type StoryBeat } from '../../../narrative/index.js';
import { avatarLamp, type LampEmotion } from '../../avatar-lamp.ui.js';
import type { EmotionalExpression } from '../../ferni-expressions.ui.js';
import { ferniMilestones, type MilestoneType } from '../../ferni-milestones.ui.js';
import { ferniMoments, type MomentType } from '../../ferni-moments.ui.js';
import { journeyUI } from '../../journey.ui.js';
import { toast } from '../../whisper.ui.js';
import { triggerHandoff } from '../handlers/account-actions.js';
import {
  triggerLampAction,
  triggerSoulAction,
  updateNarrativeStats,
} from '../handlers/avatar-controls.js';
import {
  triggerExpression,
  triggerFerniExpression,
  triggerFerniMorph,
  triggerFerniReaction,
  triggerSidekick,
  type DevPanelReaction,
} from '../handlers/expression-controls.js';
import { log } from '../state.js';

function bindAvatarExpressionControls(container: HTMLElement): void {
  container.querySelectorAll('.dev-soul-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const soul = (btn as HTMLElement).dataset.soul;
      if (soul) triggerSoulAction(soul);
    });
  });

  container.querySelectorAll('.dev-lamp-btn[data-lamp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = (btn as HTMLElement).dataset.lamp;
      if (action) triggerLampAction(action);
    });
  });

  container.querySelectorAll('.dev-lamp-btn[data-lamp-emotion]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const emotion = (btn as HTMLElement).dataset.lampEmotion as LampEmotion | undefined;
      if (emotion) {
        avatarLamp.express(emotion);
        log.info('Avatar Lamp emotion:', emotion);
      }
    });
  });

  container.querySelectorAll('.dev-handoff-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const persona = (btn as HTMLElement).dataset.persona;
      if (persona) triggerHandoff(persona);
    });
  });

  container.querySelectorAll('.dev-expression-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const expression = (btn as HTMLElement).dataset.expression;
      if (expression) triggerExpression(expression);
    });
  });

  container.querySelectorAll('[data-ferni-expr]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const expr = (btn as HTMLElement).dataset.ferniExpr as EmotionalExpression | undefined;
      if (expr) triggerFerniExpression(expr);
    });
  });

  container.querySelectorAll('[data-ferni-react]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const react = (btn as HTMLElement).dataset.ferniReact as DevPanelReaction | undefined;
      if (react) triggerFerniReaction(react);
    });
  });

  container.querySelectorAll('[data-morph]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const morph = (btn as HTMLElement).dataset.morph;
      if (morph) void triggerFerniMorph(morph);
    });
  });

  container.querySelectorAll('[data-sidekick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sidekick = (btn as HTMLElement).dataset.sidekick;
      if (sidekick) triggerSidekick(sidekick);
    });
  });
}

function bindNarrativeAndJourneyControls(container: HTMLElement): void {
  container.querySelectorAll('[data-beat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const beat = (btn as HTMLElement).dataset.beat as StoryBeat | undefined;
      if (beat) {
        log.info('Triggering narrative beat:', beat);
        triggerTestBeat(beat);
        updateNarrativeStats();
      }
    });
  });

  container.querySelectorAll('[data-arc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const arc = (btn as HTMLElement).dataset.arc;
      if (arc) {
        log.info('Triggering narrative arc:', arc);
        triggerTestArc(arc);
        updateNarrativeStats();
      }
    });
  });

  container.querySelectorAll('[data-moment]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const moment = (btn as HTMLElement).dataset.moment as MomentType | undefined;
      if (moment) {
        ferniMoments.play(moment);
        log.info({ moment }, 'Ferni moment triggered');
      }
    });
  });

  container.querySelectorAll('[data-milestone]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const milestone = (btn as HTMLElement).dataset.milestone as MilestoneType | undefined;
      if (milestone) {
        ferniMilestones.triggerMilestone(milestone);
        log.info({ milestone }, 'Ferni milestone triggered');
      }
    });
  });

  container.querySelector('[data-action="open-journey"]')?.addEventListener('click', () => {
    journeyUI.open();
    log.info('Journey view opened');
  });

  container
    .querySelector('[data-action="open-semantic-intelligence"]')
    ?.addEventListener('click', () => {
      void (async () => {
        try {
          const { showSemanticIntelligencePanel } =
            await import('../../semantic-intelligence-panel.ui.js');
          showSemanticIntelligencePanel();
          log.info('Semantic intelligence panel opened');
        } catch (err) {
          log.error({ error: String(err) }, 'Failed to open semantic intelligence panel');
          toast.error('Something went wrong. Try again?');
        }
      })();
    });

  container.querySelector('[data-action="reset-milestones"]')?.addEventListener('click', () => {
    ferniMilestones.resetMilestones();
    log.info('All milestones reset');
  });
}

export function bindAvatarPanelEvents(container: HTMLElement): void {
  bindAvatarExpressionControls(container);
  bindNarrativeAndJourneyControls(container);
}
