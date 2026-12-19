/**
 * Avatar Sidekicks Event Integration
 *
 * @module avatar-sidekicks/events
 */

import { createLogger } from '../../utils/logger.js';
import { isSidekickActingOn } from '../sidekick-acting/index.js';
import type { SidekickConfig, SidekickIcon } from './icons.js';

const log = createLogger('AvatarSidekicks');

export interface SidekickEventHandlers {
  onConversationStart: () => void;
  showSidekick: (config: SidekickConfig) => void;
  showSidekickPair: (leftIcon: SidekickIcon, rightIcon: SidekickIcon, duration?: number) => void;
}

export function setupSidekickEventListeners(handlers: SidekickEventHandlers): AbortController {
  const controller = new AbortController();
  const { signal } = controller;

  // A call starting is his moment: no props for the first few seconds.
  window.addEventListener('ferni:conversation-start', handlers.onConversationStart, { signal });

  // eq/capabilities/anticipation.ts: "I remember!"
  document.addEventListener(
    'ferni:memory-callback',
    () => {
      const acting = isSidekickActingOn();
      handlers.showSidekick({
        icon: acting ? 'bookmark' : 'lightbulb',
        position: 'right',
        duration: acting ? 2600 : 2000,
      });
    },
    { signal }
  );

  // MUSIC & MEDIA SIGNALS (data-message-handlers.ts)
  document.addEventListener(
    'ferni:music-state',
    ((e: CustomEvent<{ state?: string; isAmbient?: boolean }>) => {
      const { state, isAmbient } = e.detail ?? {};
      if (state === 'playing') {
        const icon: SidekickIcon = isAmbient ? 'music' : 'headphones';
        handlers.showSidekick({ icon, position: 'right', duration: 4000 });
      }
    }) as EventListener,
    { signal }
  );

  // HANDOFF / PERSONA SWITCH SIGNALS
  window.addEventListener(
    'ferni:handoff-start',
    () => {
      handlers.showSidekick({ icon: 'hand', position: 'left', duration: 2500 });
    },
    { signal }
  );

  window.addEventListener(
    'ferni:handoff-complete',
    () => {
      handlers.showSidekick({ icon: 'sparkle', position: 'right', duration: 2000 });
    },
    { signal }
  );

  // GAMING & PLAY SIGNALS
  document.addEventListener(
    'ferni:game-started',
    ((e: CustomEvent<{ gameType?: string }>) => {
      const gameType = e.detail?.gameType;
      if (gameType === 'dice' || gameType === 'random') {
        handlers.showSidekick({ icon: 'dice', position: 'right', duration: 3000 });
      } else {
        handlers.showSidekick({ icon: 'gamepad', position: 'right', duration: 3000 });
      }
    }) as EventListener,
    { signal }
  );

  // BREAKTHROUGH MOMENTS (from humanization-bridge.service.ts)
  document.addEventListener(
    'ferni:breakthrough',
    () => {
      handlers.showSidekickPair('lightbulb', 'sparkles', 4000);
    },
    { signal }
  );

  // JOURNAL & REFLECTION SIGNALS
  document.addEventListener(
    'ferni:journal-entry',
    () => {
      handlers.showSidekick({ icon: 'pen', position: 'right', duration: 2500 });
    },
    { signal }
  );

  // WELLNESS & BREATHING SIGNALS
  document.addEventListener(
    'ferni:breathing-exercise',
    () => {
      handlers.showSidekick({ icon: 'wind', position: 'right', duration: 4000 });
    },
    { signal }
  );

  document.addEventListener(
    'ferni:meditation-started',
    () => {
      handlers.showSidekick({ icon: 'leaf', position: 'right', duration: 3000 });
    },
    { signal }
  );

  log.debug('Event listeners set up for sidekick triggers');
  return controller;
}
