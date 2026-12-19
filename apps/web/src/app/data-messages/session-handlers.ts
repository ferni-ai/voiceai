/**
 * Session Lifecycle, Language & Cameo Unlock Handlers
 *
 * Handles wrap-up, conversation end, voice-triggered locale switches, and team member unlocks.
 */

import { setLocale, SUPPORTED_LOCALES, t, type SupportedLocale } from '../../i18n/index.js';
import { delightService } from '../../services/delight.service.js';
import { conversationEndEndsCall } from '../../services/planned-goodbye.js';
import { addMemberToRoster, type TeamMemberId } from '../../services/roster-preferences.service.js';
import { setWrappingUp } from '../../state/app.state.js';
import type { ConversationEndEvent, DataMessage, WrapUpEvent } from '../../types/events.js';
import { celebrationsUI } from '../../ui/celebrations.ui.js';
import { ferniExpressions } from '../../ui/ferni-expressions.ui.js';
import { messageUI } from '../../ui/message.ui.js';
import { personaIntro } from '../../ui/persona-intro.ui.js';
import { presenceUI } from '../../ui/presence.ui.js';
import { soundUI } from '../../ui/sound.ui.js';
import { createLogger } from '../../utils/logger.js';
import { WRAP_UP_EXPRESSION_HOLD_MS } from '../call-end.js';
import { noteConversationEnd, playGoodbyeSound } from '../call-end-paths.js';
import { scheduleEndDisconnect } from '../conversation-continue.js';
import type { CameoUnlockMessage, SetLanguageMessage } from './types.js';

const log = createLogger('DataMessageHandlers');

/**
 * Handle wrap-up events from the agent.
 */
export function handleWrapUp(event: WrapUpEvent): void {
  log.info('Wrap-up signal received:', event.sentiment);

  setWrappingUp(true);
  presenceUI.farewell();
  ferniExpressions.setExpression('happy', 400, WRAP_UP_EXPRESSION_HOLD_MS);

  switch (event.sentiment) {
    case 'warm':
      celebrationsUI.warmthGlow({ intensity: 'gentle' });
      presenceUI.setVoiceEmotion('happy');
      ferniExpressions.warmthSparkle();
      break;
    case 'encouraging':
      presenceUI.setVoiceEmotion('encouraging');
      presenceUI.nod();
      ferniExpressions.heldPose('happy', 400);
      break;
    case 'thoughtful':
      presenceUI.setVoiceEmotion('thoughtful');
      ferniExpressions.setExpression('empathetic', 400, WRAP_UP_EXPRESSION_HOLD_MS);
      break;
    case 'caring':
      presenceUI.setVoiceEmotion('empathetic');
      celebrationsUI.warmthGlow({ intensity: 'warm' });
      ferniExpressions.empathy();
      break;
  }

  delightService.haptic('light');

  if (event.message) {
    messageUI.show(event.message, 'info', 3000);
  }
}

/**
 * Handle conversation end events and auto-disconnect ceremonies.
 */
export function processConversationEnd(
  event: ConversationEndEvent,
  getSeeYouNotice: () => string
): void {
  noteConversationEnd(event);
  if (!conversationEndEndsCall(event.reason)) return;

  if (event.reason === 'agent_exit') {
    log.info('🛑 Agent-initiated exit:', event.exitType);
    playGoodbyeSound('phoneClick');
    messageUI.show(t('session.takeCare'), 'info', 1500);
    ferniExpressions.setExpression('settling', 400, 1000);

    const delay = event.disconnectDelay ?? 1500;
    scheduleEndDisconnect(() => {
      log.info('Agent-initiated disconnect');
      window.dispatchEvent(
        new CustomEvent('ferni:conversation-end-disconnect', {
          detail: { agentInitiated: true, exitType: event.exitType },
        })
      );
    }, delay);
    return;
  }

  playGoodbyeSound('goodbye');
  messageUI.show(getSeeYouNotice(), 'info', 2000);
  ferniExpressions.setExpression('farewell', 600, 2500);

  const delay = event.disconnectDelay ?? 2000;
  scheduleEndDisconnect(() => {
    log.info('Auto-disconnecting after conversation end');
    window.dispatchEvent(new CustomEvent('ferni:conversation-end-disconnect'));
  }, delay);
}

/**
 * Handle voice-triggered language changes without disconnecting the call.
 */
export async function handleSetLanguage(
  event: SetLanguageMessage,
  formatSwitchingLanguage: (language: string) => string
): Promise<void> {
  const requestedLocale = event.language;

  const isValid = SUPPORTED_LOCALES.some((l) => l.code === requestedLocale);
  if (!isValid) {
    log.warn('🌐 Invalid language requested:', requestedLocale);
    messageUI.show(t('errors.invalidLanguage'), 'warning');
    return;
  }

  const locale = requestedLocale as SupportedLocale;
  const localeInfo = SUPPORTED_LOCALES.find((l) => l.code === locale);

  log.info('🌐 Voice-triggered language change', {
    locale,
    name: localeInfo?.nativeName,
  });

  const language = localeInfo?.nativeName ? localeInfo.nativeName : locale;
  messageUI.show(formatSwitchingLanguage(language), 'info', 1500);

  await setLocale(locale, { reload: false });

  soundUI.play('message');
  ferniExpressions.setExpression('happy', 400, 1500);
}

function isCameoUnlockMessage(message: DataMessage): message is CameoUnlockMessage {
  return (
    message.type === 'cameo_unlock' &&
    typeof (message as CameoUnlockMessage).memberId === 'string' &&
    typeof (message as CameoUnlockMessage).displayName === 'string'
  );
}

/**
 * Handle cameo unlock events when a new team member is formally introduced.
 */
export function handleCameoUnlock(event: CameoUnlockMessage): void {
  log.info('🎭 Cameo unlock event received!', {
    memberId: event.memberId,
    displayName: event.displayName,
    role: event.role,
  });

  if (!isCameoUnlockMessage(event)) {
    log.warn('Invalid cameo unlock message:', event);
    return;
  }

  soundUI.play('teamUnlock');
  ferniExpressions.delight();

  try {
    addMemberToRoster(event.memberId as TeamMemberId);
    log.info('🎭 Added team member to roster:', event.memberId);
  } catch (err) {
    log.warn('Failed to add member to roster:', err);
  }

  setTimeout(() => {
    personaIntro.show(event.memberId);
    log.info('🎭 Showing persona intro modal for:', event.memberId);
  }, 300);

  window.dispatchEvent(
    new CustomEvent('ferni:team-member-unlocked', {
      detail: {
        memberId: event.memberId,
        displayName: event.displayName,
        role: event.role,
      },
    })
  );
}
