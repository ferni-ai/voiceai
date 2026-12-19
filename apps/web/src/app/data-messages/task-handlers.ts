/**
 * Task Completion & Autonomous Action Confirmation Handlers
 *
 * Handles outbound call completions, background task results, and pending/resolved action cards.
 */

import { actionConfirmation, type PendingAction } from '../../ui/action-confirmation.ui.js';
import { ferni } from '../../ui/better-than-human.ui.js';
import { ferniExpressions } from '../../ui/ferni-expressions.ui.js';
import { messageUI } from '../../ui/message.ui.js';
import { soundUI } from '../../ui/sound.ui.js';
import { createLogger } from '../../utils/logger.js';
import { callFollowUpOf } from '../call-follow-up.js';
import type {
  ActionResolvedEvent,
  AgentNoticeFormatters,
  BackgroundResultCompleteEvent,
  OutboundCallCompleteEvent,
  PendingActionEvent,
} from './types.js';

const log = createLogger('DataMessageHandlers');

type CallNotices = Pick<
  AgentNoticeFormatters,
  'callVoicemail' | 'callNoAnswer' | 'callFailed' | 'callBack'
>;

/**
 * Handle completed calls made on behalf of the user.
 */
export function handleOutboundCallComplete(
  event: OutboundCallCompleteEvent,
  notices: CallNotices
): void {
  log.info('📞 BETTER THAN HUMAN: On-behalf call complete!', {
    contactName: event.contactName,
    status: event.status,
    objectiveAchieved: event.objectiveAchieved,
  });

  const { playMicroExpression } = ferni;

  if (event.objectiveAchieved) {
    playMicroExpression('delight_flash');
    ferniExpressions.setExpression('pleased', 400, 2500);
    soundUI.play('success');
    messageUI.show(event.outcome, 'success', 5000);
  } else if (event.status === 'voicemail') {
    playMicroExpression('noticing');
    ferniExpressions.setExpression('contemplative', 400, 2000);
    soundUI.play('message');
    messageUI.show(notices.callVoicemail(event.contactName), 'info', 4000);
  } else if (event.status === 'no_answer' || event.status === 'busy') {
    playMicroExpression('concern_flash');
    ferniExpressions.setExpression('curious', 400, 2000);
    messageUI.show(notices.callNoAnswer(event.contactName), 'warning', 5000);
  } else if (event.status === 'failed') {
    playMicroExpression('concern_flash');
    ferniExpressions.setExpression('contemplative', 400, 2500);
    messageUI.show(notices.callFailed(event.contactName), 'warning', 4000);
  }

  if (event.callbackRequired) {
    setTimeout(() => {
      messageUI.show(notices.callBack(event.contactName), 'info', 4000);
    }, 2000);
  }

  window.dispatchEvent(
    new CustomEvent('ferni:call-complete', {
      detail: {
        callId: event.callId,
        contactName: event.contactName,
        status: event.status,
        outcome: event.outcome,
        objectiveAchieved: event.objectiveAchieved,
        ...callFollowUpOf(event),
        actionItems: event.actionItems,
      },
    })
  );
}

/**
 * Handle unified background task completion results.
 */
export function handleBackgroundResultComplete(
  event: BackgroundResultCompleteEvent,
  formatFollowUp: (name: string) => string
): void {
  log.info('📋 BETTER THAN HUMAN: Background task complete!', {
    resultType: event.resultType,
    status: event.status,
    priority: event.priority,
  });

  const { playMicroExpression } = ferni;

  if (event.status === 'success') {
    playMicroExpression('delight_flash');
    ferniExpressions.setExpression('pleased', 400, 2000);
    soundUI.play('success');
    messageUI.show(event.summary, 'success', 5000);
  } else if (event.status === 'partial_success') {
    playMicroExpression('noticing');
    ferniExpressions.setExpression('contemplative', 400, 1800);
    soundUI.play('message');
    messageUI.show(event.summary, 'info', 4000);
  } else if (event.status === 'requires_action') {
    playMicroExpression('concern_flash');
    ferniExpressions.setExpression('curious', 400, 2000);
    soundUI.play('message');
    messageUI.show(event.summary, 'warning', 5000);
  } else if (event.status === 'failed') {
    playMicroExpression('concern_flash');
    ferniExpressions.setExpression('contemplative', 400, 2000);
    messageUI.show(event.summary, 'warning', 4000);
  }

  const name = event.contactName;
  if (event.requiresCallback && name) {
    setTimeout(() => {
      messageUI.show(formatFollowUp(name), 'info', 4000);
    }, 2000);
  }

  window.dispatchEvent(
    new CustomEvent('ferni:background-complete', {
      detail: {
        resultId: event.resultId,
        resultType: event.resultType,
        summary: event.summary,
        status: event.status,
        priority: event.priority,
        contactName: event.contactName,
        requiresCallback: event.requiresCallback,
        actionItems: event.actionItems,
      },
    })
  );
}

/**
 * Handle pending autonomous action events - display confirmation card.
 */
export function handlePendingAction(event: PendingActionEvent): void {
  log.info('🎯 Pending action received', {
    actionId: event.action.id,
    actionType: event.action.actionType,
    category: event.action.category,
  });

  const pendingAction: PendingAction = {
    id: event.action.id,
    actionType: event.action.actionType,
    category: event.action.category,
    description: event.action.summary,
    preview: {
      title: event.action.title,
      summary: event.action.summary,
      details: event.action.details,
      canUndo: event.action.canUndo,
      estimatedCost: event.action.estimatedCost,
      affectedParties: event.action.affectedParties,
    },
    expiresAt: event.action.expiresAt,
    metadata: {},
  };

  actionConfirmation.show(pendingAction);
}

/**
 * Handle action resolved events - dismiss/update confirmation card.
 */
export function handleActionResolved(event: ActionResolvedEvent): void {
  log.info('🎯 Action resolved', {
    actionId: event.actionId,
    status: event.status,
  });

  actionConfirmation.dismiss(event.actionId);
}
