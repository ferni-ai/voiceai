/**
 * Personalized Outreach Service — context-aware batch messaging and proactive
 * relationship suggestions.
 *
 * Decomposed into cohesive modules under `./personalized-outreach/`:
 * - `occasion-templates.ts`: occasion phrase templates, tone styles, and email subjects
 * - `message-generator.ts`: LLM prompt builder, template fallback, and personalization notes
 * - `contact-mapping.ts`: channel normalization, sentiment mapping, and holiday calendar
 * - `suggestions-builder.ts`: overdue, upcoming-date, and seasonal group suggestion builders
 *
 * @module services/contacts/personalized-outreach
 */

import type { Firestore as FirestoreType } from '@google-cloud/firestore';
import { LLM_TIMEOUT_MS, MAX_TOKENS_SHORT, TEMP_REASONING } from '../../config/gemini-config.js';
import { cleanForFirestore } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';
import { sendEmail, sendSMS } from '../communication-service.js';
import { onContactInteractionChange } from '../data-layer/hooks/contacts-hooks.js';
import { callLLM } from '../llm-utils.js';
import { loadNetwork } from '../superhuman/relationship-network.js';
import { loadPersonalDates } from '../superhuman/seasonal-awareness.js';
import { getGroup, getGroups } from './contact-groups.js';
import { getContact, getContacts, recordInteraction } from './contact-relationship-service.js';
import { daysSinceLastInteraction } from './last-interaction.js';
import {
  buildContextEnhancedContact,
  collectUpcomingContactDates,
  getBestChannel,
  getUpcomingHolidays,
} from './personalized-outreach/contact-mapping.js';
import {
  buildMessagePrompt,
  buildPersonalizationNotes,
  cleanLLMMessage,
  generatePersonalizedMessage,
  personalizeBaseMessage,
} from './personalized-outreach/message-generator.js';
import { getSubjectForOccasion } from './personalized-outreach/occasion-templates.js';
import {
  buildOverdueSuggestion,
  buildSeasonalGroupSuggestion,
  buildUpcomingDateSuggestions,
  filterGroupsForHoliday,
  sortAndLimitSuggestions,
} from './personalized-outreach/suggestions-builder.js';
import { isRememberedContact, REMEMBERED_SKIP_REASON } from './remembered-contacts.js';
import type {
  BatchOutreachRequest,
  BatchOutreachResult,
  OutreachContext,
  OutreachOccasion,
  OutreachSuggestion,
  OutreachTone,
  PersonalizedMessage,
} from './types.js';

export { generatePersonalizedMessage } from './personalized-outreach/message-generator.js';

const log = createLogger({ module: 'personalized-outreach' });
const OUTREACH_COLLECTION = 'outreach_history';

let db: FirestoreType | null = null;
let dbInitPromise: Promise<FirestoreType | null> | null = null;

async function initializeFirestore(): Promise<FirestoreType | null> {
  try {
    const { Firestore } = await import('@google-cloud/firestore');
    db = new Firestore({
      projectId: process.env.GOOGLE_CLOUD_PROJECT ?? process.env.GCLOUD_PROJECT,
      databaseId: process.env.FIRESTORE_DATABASE ?? '(default)',
    });
    return db;
  } catch (error) {
    log.warn({ error }, 'Firestore not available for outreach history');
    dbInitPromise = null;
    return null;
  }
}

async function getFirestore(): Promise<FirestoreType | null> {
  if (db !== null) return db;
  if (dbInitPromise !== null) return dbInitPromise;
  dbInitPromise = initializeFirestore();
  return dbInitPromise;
}

/** Build outreach context for a contact (null when there is no one to write to). */
export async function buildOutreachContext(
  userId: string,
  contactId: string,
  occasion: OutreachOccasion,
  tone: OutreachTone = 'warm'
): Promise<OutreachContext | null> {
  const contact = await getContact(userId, contactId);
  if (contact === null || isRememberedContact(contact)) {
    log.warn(
      { userId, contactId, remembered: contact !== null },
      'No outreach: not found or passed away'
    );
    return null;
  }

  const now = new Date();
  const lastContactedDays = daysSinceLastInteraction(contact, now);
  const network = await loadNetwork(userId);
  const lowerName = contact.name.toLowerCase();
  const networkPerson = network.find(
    (p) =>
      p.name.toLowerCase() === lowerName || p.aliases.some((a) => a.toLowerCase() === lowerName)
  );

  const personalDates = await loadPersonalDates(userId);
  const upcomingDates = collectUpcomingContactDates(personalDates, lowerName, now);
  const enhancedContact = buildContextEnhancedContact(
    contact,
    networkPerson,
    upcomingDates,
    lastContactedDays
  );

  return {
    contact: enhancedContact,
    lastContactedDays: lastContactedDays ?? 0,
    recentTopicsDiscussed: contact.topics?.map((t) => t.topic) ?? [],
    sharedExperiences: contact.recentContext ?? [],
    occasion,
    upcomingDates,
    theirInterests: networkPerson?.themes ?? [],
    theirChallenges: networkPerson?.painPoints ?? [],
    insideJokes: [],
    tone,
  };
}

/** Generate a personalized message using LLM with template fallback. */
export async function generatePersonalizedMessageLLM(context: OutreachContext): Promise<string> {
  const prompt = buildMessagePrompt(context);
  try {
    const llmResponse = await callLLM(prompt, {
      maxTokens: MAX_TOKENS_SHORT,
      temperature: TEMP_REASONING,
      timeout: LLM_TIMEOUT_MS,
    });
    if (llmResponse !== null && llmResponse !== undefined && llmResponse.length > 20) {
      log.debug({ contactId: context.contact.id }, 'Generated message via LLM');
      return cleanLLMMessage(llmResponse);
    }
  } catch (error) {
    log.warn({ error: String(error) }, 'LLM message generation failed, using template');
  }
  return generatePersonalizedMessage(context);
}

async function resolveRecipients(userId: string, recipients: string | string[]): Promise<string[]> {
  if (typeof recipients === 'string') {
    const group = await getGroup(userId, recipients);
    return group !== null ? group.members : [recipients];
  }
  return recipients;
}

async function previewSingleContact(
  request: BatchOutreachRequest,
  contactId: string
): Promise<
  | { kind: 'message'; message: PersonalizedMessage }
  | { kind: 'skipped'; skipped: BatchOutreachResult['skipped'][number] }
> {
  try {
    const context = await buildOutreachContext(
      request.userId,
      contactId,
      request.occasion,
      request.tone
    );
    if (context === null) {
      return {
        kind: 'skipped',
        skipped: {
          contactId,
          contactName: 'Unknown',
          reason: 'Contact not found, or they have passed away',
        },
      };
    }

    const channel = getBestChannel(context.contact);
    if (channel === null) {
      return {
        kind: 'skipped',
        skipped: {
          contactId,
          contactName: context.contact.name,
          reason: 'No valid communication channel (no email or phone)',
        },
      };
    }

    const message =
      request.baseMessage !== undefined && request.baseMessage !== ''
        ? personalizeBaseMessage(request.baseMessage, context)
        : generatePersonalizedMessage(context);

    return {
      kind: 'message',
      message: {
        contactId,
        contactName: context.contact.name,
        message,
        channel: channel.type,
        channelValue: channel.value,
        occasion: request.occasion,
        personalizationNotes: buildPersonalizationNotes(context),
        approved: !request.requireApproval,
        sent: false,
      },
    };
  } catch (error) {
    log.warn({ error: String(error), contactId }, 'Failed to generate message');
    return {
      kind: 'skipped',
      skipped: { contactId, contactName: contactId, reason: `Error: ${String(error)}` },
    };
  }
}

/** Preview batch messages before sending. */
export async function previewBatchMessages(
  request: BatchOutreachRequest
): Promise<BatchOutreachResult> {
  const requestId = `batch_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const contactIds = await resolveRecipients(request.userId, request.recipients);
  const outcomes = await Promise.all(
    contactIds.map(async (contactId) => previewSingleContact(request, contactId))
  );
  const messages: PersonalizedMessage[] = [];
  const skipped: BatchOutreachResult['skipped'] = [];
  for (const outcome of outcomes) {
    if (outcome.kind === 'message') {
      messages.push(outcome.message);
    } else {
      skipped.push(outcome.skipped);
    }
  }

  log.info(
    {
      requestId,
      userId: request.userId,
      total: contactIds.length,
      generated: messages.length,
      skipped: skipped.length,
    },
    'Batch messages preview generated'
  );

  return {
    requestId,
    messages,
    skipped,
    stats: {
      total: contactIds.length,
      generated: messages.length,
      skipped: skipped.length,
      sent: 0,
    },
  };
}

async function saveOutreachHistory(
  userId: string,
  requestId: string,
  messages: PersonalizedMessage[]
): Promise<void> {
  const firestore = await getFirestore();
  if (firestore === null) return;

  try {
    await firestore
      .collection(OUTREACH_COLLECTION)
      .doc(requestId)
      .set(
        cleanForFirestore({
          userId,
          requestId,
          messages: messages.map((m) => ({
            contactId: m.contactId,
            contactName: m.contactName,
            occasion: m.occasion,
            channel: m.channel,
            sentAt: m.sentAt,
          })),
          createdAt: new Date(),
        })
      );

    for (const msg of messages) {
      void onContactInteractionChange(
        userId,
        `outreach_${requestId}_${msg.contactId}`,
        {
          contactName: msg.contactName,
          interactionType: 'message',
          summary: `${msg.occasion} message via ${msg.channel}`,
          date: msg.sentAt?.toISOString() ?? new Date().toISOString(),
          sentiment: 'positive',
          followUpNeeded: false,
        },
        'create'
      );
    }
  } catch (error) {
    log.warn({ error: String(error) }, 'Failed to save outreach history');
  }
}

async function deliverSingleMessage(
  userId: string,
  msg: PersonalizedMessage,
  skipped: BatchOutreachResult['skipped']
): Promise<boolean> {
  const remembered = msg.approved && isRememberedContact(await getContact(userId, msg.contactId));
  if (!msg.approved || remembered) {
    skipped.push({
      contactId: msg.contactId,
      contactName: msg.contactName,
      reason: remembered ? REMEMBERED_SKIP_REASON : 'Not approved',
    });
    return false;
  }

  try {
    if (msg.channel === 'email') {
      const subject = getSubjectForOccasion(msg.occasion, msg.contactName);
      await sendEmail(msg.channelValue, subject, msg.message);
    } else if (msg.channel === 'sms') {
      await sendSMS(msg.channelValue, msg.message, { userId });
    }
    Object.assign(msg, { sent: true, sentAt: new Date() });

    await recordInteraction(userId, {
      contactId: msg.contactId,
      userId,
      date: new Date(),
      type: msg.channel === 'email' ? 'email' : 'text',
      direction: 'outbound',
      summary: `${msg.occasion} message: ${msg.message.slice(0, 100)}`,
    });
    log.info({ contactId: msg.contactId, channel: msg.channel }, 'Message sent');
    return true;
  } catch (error) {
    log.error({ error: String(error), contactId: msg.contactId }, 'Failed to send message');
    skipped.push({
      contactId: msg.contactId,
      contactName: msg.contactName,
      reason: `Send failed: ${String(error)}`,
    });
    return false;
  }
}

/** Send approved batch messages and persist history. */
export async function sendBatchMessages(
  userId: string,
  messages: PersonalizedMessage[]
): Promise<BatchOutreachResult> {
  const requestId = `send_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const skipped: BatchOutreachResult['skipped'] = [];
  const sentCount = await messages.reduce<Promise<number>>(async (accPromise, msg) => {
    const count = await accPromise;
    const didSend = await deliverSingleMessage(userId, msg, skipped);
    return count + (didSend ? 1 : 0);
  }, Promise.resolve(0));

  await saveOutreachHistory(
    userId,
    requestId,
    messages.filter((m) => m.sent)
  );
  log.info({ requestId, userId, sent: sentCount, skipped: skipped.length }, 'Batch send completed');

  return {
    requestId,
    messages,
    skipped,
    stats: {
      total: messages.length,
      generated: messages.length,
      skipped: skipped.length,
      sent: sentCount,
    },
  };
}

/** Proactive outreach suggestions for overdue contacts, upcoming dates, and holidays. */
export async function getOutreachSuggestions(
  userId: string,
  limit = 10
): Promise<OutreachSuggestion[]> {
  const contacts = (await getContacts(userId)).filter((c) => !isRememberedContact(c));
  const personalDates = await loadPersonalDates(userId);
  const now = new Date();
  const suggestions: OutreachSuggestion[] = [];

  for (const contact of contacts) {
    const overdue = buildOverdueSuggestion(userId, contact, daysSinceLastInteraction(contact, now));
    if (overdue !== null) suggestions.push(overdue);
    suggestions.push(...buildUpcomingDateSuggestions(userId, contact, personalDates, now));
  }

  const upcomingHolidays = getUpcomingHolidays(now);
  if (upcomingHolidays.length > 0) {
    const groups = await getGroups(userId);
    const seasonalSuggestions = await Promise.all(
      upcomingHolidays.map(async (holiday) => {
        const relevantGroups = filterGroupsForHoliday(groups, holiday);
        const firstGroup = relevantGroups.find((g) => g.members.length > 0);
        const repId = firstGroup?.members[0];
        if (repId === undefined) return null;
        const rep = await getContact(userId, repId);
        return rep !== null
          ? buildSeasonalGroupSuggestion(userId, rep.id, relevantGroups, holiday)
          : null;
      })
    );
    for (const suggestion of seasonalSuggestions) {
      if (suggestion !== null) suggestions.push(suggestion);
    }
  }

  return sortAndLimitSuggestions(suggestions, limit);
}

export default {
  buildOutreachContext,
  generatePersonalizedMessage,
  previewBatchMessages,
  sendBatchMessages,
  getOutreachSuggestions,
};
