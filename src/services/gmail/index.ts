/**
 * Gmail Service Module
 *
 * Read-only Gmail access for Alex (Communication Specialist).
 * Outbound send functions (`sendEmail`, `replyToThread`) are intentionally
 * omitted from this barrel so all sends route through UnifiedActionGate.
 *
 * @module services/gmail
 */

import {
  isGmailConfigured,
  getInboxMessages,
  getUnreadMessages,
  getImportantUnread,
  searchEmails,
  getInboxStats,
  getEmailThread,
  triageUnreadEmails,
  formatEmailForSpeech,
  formatInboxSummaryForSpeech,
  createDraft,
  generateEmailSuggestions,
  type EmailSummary,
  type EmailThread,
  type InboxStats,
  type SearchOptions,
  type TriageResult,
  type ComposeEmailOptions,
  type DraftResult,
  type SendResult,
  type EmailSuggestion,
} from './gmail-service.js';

export {
  isGmailConfigured,
  getInboxMessages,
  getUnreadMessages,
  getImportantUnread,
  searchEmails,
  getInboxStats,
  getEmailThread,
  triageUnreadEmails,
  formatEmailForSpeech,
  formatInboxSummaryForSpeech,
  createDraft,
  generateEmailSuggestions,
};

export type {
  EmailSummary,
  EmailThread,
  InboxStats,
  SearchOptions,
  TriageResult,
  ComposeEmailOptions,
  DraftResult,
  SendResult,
  EmailSuggestion,
};
