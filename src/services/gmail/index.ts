/**
 * Gmail Service Module
 *
 * Read-only Gmail access and draft management for Alex (Communication Specialist).
 * Outbound sends must go through UnifiedActionGate (sendGatedEmail).
 *
 * @module services/gmail
 */

export {
  createDraft,
  deleteDraft,
  formatEmailForSpeech,
  formatInboxSummaryForSpeech,
  generateEmailSuggestions,
  getEmailThread,
  getImportantUnread,
  getInboxMessages,
  getInboxStats,
  getUnreadMessages,
  isGmailConfigured,
  listDrafts,
  searchEmails,
  triageUnreadEmails,
  updateDraft,
  type ComposeEmailOptions,
  type DraftResult,
  type EmailSuggestion,
  type EmailSummary,
  type EmailThread,
  type GmailHeader,
  type GmailMessage,
  type GmailPayload,
  type InboxStats,
  type SearchOptions,
  type SendResult,
  type TriageResult,
} from './gmail-service.js';
