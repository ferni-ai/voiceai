import { t } from '../../i18n/index.js';
import { apiFetch } from '../../utils/api-helpers.js';
import { createLogger } from '../../utils/logger.js';
import { resizePhotoToDataUrl } from '../../utils/photo-resize.js';
import { openConversationStarters } from '../conversation-starters.ui.js';
import { openEditPerson, type PersonData } from '../edit-person.ui.js';
import { openGiftSuggestions } from '../gift-suggestions.ui.js';
import { openImportantDates } from '../important-dates.ui.js';
import { openLogMoment } from '../log-moment.ui.js';
import { openRecordGift } from '../record-gift.ui.js';
import { openSendMessage } from '../send-message.ui.js';
import { toast } from '../whisper.ui.js';
import type { RelationshipCardState, RelationshipCardTab } from './types.js';

const log = createLogger('RelationshipCard');

export interface RelationshipCardActionContext {
  state: RelationshipCardState;
  reload: (contactId: string) => Promise<void>;
  setTab: (tab: RelationshipCardTab) => void;
  render: () => void;
  close: () => void;
}

export function handleQuickAction(action: string | null, ctx: RelationshipCardActionContext): void {
  const person = ctx.state.person;
  if (!person) return;

  switch (action) {
    case 'call':
    case 'text':
    case 'email':
      openSendMessage({
        contactId: person.contactId,
        contactName: person.name,
        phone: person.phone,
        email: person.email,
        defaultChannel: action,
      });
      break;
    case 'record':
      openLogMoment({
        contactId: person.contactId,
        contactName: person.name,
        onSuccess: () => {
          if (ctx.state.person) {
            void ctx.reload(ctx.state.person.contactId);
          }
        },
      });
      break;
    case 'edit-notes':
    case 'edit':
      openEditPerson({
        initialTab: action === 'edit-notes' ? 'context' : undefined,
        person: {
          id: person.id,
          contactId: person.contactId,
          name: person.name,
          relationship: person.relationship,
          email: person.email,
          phone: person.phone,
          howWeMet: person.howWeMet,
          notes: person.notes,
          interests: person.interests,
          sensitiveTopics: person.sensitiveTopics,
          preferredChannel: person.preferredChannel,
          bestTimeToReach: person.bestTimeToReach,
        } as PersonData,
        onSuccess: () => {
          if (ctx.state.person) {
            void ctx.reload(ctx.state.person.contactId);
          }
        },
        onDelete: () => {
          ctx.close();
        },
      });
      break;
  }
}

export function handleAddAction(action: string | null, ctx: RelationshipCardActionContext): void {
  const person = ctx.state.person;

  switch (action) {
    case 'add-interaction':
      if (person) {
        openLogMoment({
          contactId: person.contactId,
          contactName: person.name,
          onSuccess: () => {
            if (ctx.state.person) {
              void ctx.reload(ctx.state.person.contactId);
            }
          },
        });
      }
      break;
    case 'view-all-timeline':
      ctx.setTab('timeline');
      break;
    case 'edit-notes':
      handleQuickAction(action, ctx);
      break;
    case 'add-gift':
      if (person) {
        openRecordGift({
          contactId: person.contactId,
          contactName: person.name,
          onSuccess: () => {
            if (ctx.state.person) {
              void ctx.reload(ctx.state.person.contactId);
            }
          },
        });
      }
      break;
    case 'manage-dates':
      if (person) {
        const existingDates = (person.importantDates || []).map((d) => ({
          date: d.date,
          type: d.type,
          label: d.label,
          recurring: true,
        }));
        openImportantDates({
          contactId: person.contactId,
          contactName: person.name,
          existingDates,
          onSuccess: () => {
            if (ctx.state.person) {
              void ctx.reload(ctx.state.person.contactId);
            }
          },
        });
      }
      break;
    case 'gift-ideas':
      if (person) {
        openGiftSuggestions({
          contactId: person.contactId,
          contactName: person.name,
          interests: person.interests,
          onSelect: () => {
            if (!ctx.state.person) return;
            openRecordGift({
              contactId: ctx.state.person.contactId,
              contactName: ctx.state.person.name,
              onSuccess: () => {
                if (ctx.state.person) {
                  void ctx.reload(ctx.state.person.contactId);
                }
              },
            });
          },
        });
      }
      break;
    case 'conversation-starters':
      if (person) {
        const lastContactDate = person.lastInteraction
          ? new Date(person.lastInteraction).toISOString()
          : undefined;
        openConversationStarters({
          contactId: person.contactId,
          contactName: person.name,
          lastContact: lastContactDate,
          sharedInterests: person.interests,
          onSelect: () => {},
        });
      }
      break;
  }
}

export async function handlePhotoUpload(file: File, ctx: RelationshipCardActionContext): Promise<void> {
  if (!ctx.state.person) return;

  if (!file.type.startsWith('image/')) {
    toast.error(t('toasts.pleaseSelectAnImageFile'));
    return;
  }

  if (file.size > 5 * 1024 * 1024) {
    toast.error(t('toasts.imageMustBeLessThan5mb'));
    return;
  }

  toast.info(t('toasts.uploadingPhoto'));

  try {
    const base64 = await resizePhotoToDataUrl(file);
    const response = await apiFetch(`/api/contacts/${ctx.state.person.contactId}`, {
      method: 'PUT',
      body: JSON.stringify({ photo: base64 }),
    });

    if (response.ok) {
      ctx.state.person.photo = base64;
      ctx.render();
      toast.success(t('toasts.photoUpdated'));
    } else {
      toast.error(t('toasts.couldNotSavePhoto'));
    }
  } catch (error) {
    log.error('Failed to upload photo:', error);
    toast.error(t('toasts.couldNotUploadPhoto'));
  }
}
