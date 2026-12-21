/**
 * Static allowlist and raw outbound send/write primitive tables for the
 * ActionGate send-bypass AST ratchet.
 *
 * @module quality/action-gate-bypass-rules
 */

/** Approved low-level transport/gateway modules that sit behind UnifiedActionGate. */
export const APPROVED_GATEWAY_FILES: ReadonlySet<string> = new Set([
  'src/services/actions/action-gate.ts',
  'src/services/actions/action-gate-bridge.ts',
  'src/services/email-transport/index.ts',
  'src/services/email-transport/gmail-sender.ts',
  'src/services/external-apis/twilio-sms.ts',
  'src/services/twilio-sms.ts',
  'src/services/outreach/delivery/index.ts',
  'src/services/outreach/delivery/sms-delivery.ts',
  'src/services/outreach/delivery/email-delivery.ts',
  'src/services/outreach/delivery/workspace-email.ts',
  'src/services/outreach/sip-bridge.ts',
  'src/services/outreach/guarded-text-store.ts',
]);

export const RAW_OUTBOUND_PACKAGES = [
  'twilio',
  '@sendgrid/mail',
  '@sendgrid/client',
  'nodemailer',
  'resend',
] as const;

export const RAW_OUTBOUND_MODULES: ReadonlySet<string> = new Set([
  'src/services/external-apis/twilio-sms.ts',
  'src/services/twilio-sms.ts',
  'src/services/outreach/delivery/sms-delivery.ts',
  'src/services/outreach/delivery/email-delivery.ts',
  'src/services/outreach/delivery/workspace-email.ts',
  'src/services/email-transport/index.ts',
  'src/services/email-transport/gmail-sender.ts',
  'src/services/outreach/sip-bridge.ts',
]);

/**
 * Names a raw outbound module exports that are the gate's own wrappers or send nothing.
 * Importing one of these through a barrel is not a bypass. Default deny: every other name a
 * raw module exports counts. Each entry is pinned to the module that declares it.
 */
export const NON_SEND_RAW_EXPORTS: Readonly<Record<string, ReadonlySet<string>>> = {
  'src/services/external-apis/twilio-sms.ts': new Set([
    'sendGatedTwilioMessage',
    'initiateGatedTwilioCall',
    'endGatedTwilioCall',
    'createGatedTwilioSdkCall',
    'listTwilioSdkMessages',
  ]),
  'src/services/outreach/delivery/email-delivery.ts': new Set([
    'isEmailDeliveryAvailable',
    'generatePersonaEmailHTML',
    'generatePlainText',
  ]),
  'src/services/outreach/delivery/sms-delivery.ts': new Set([
    'isSMSDeliveryAvailable',
    'formatSMSMessage',
    'shortenLinks',
  ]),
};

export const RAW_WRITE_SYMBOLS: Readonly<Record<string, ReadonlySet<string>>> = {
  'src/services/gmail/gmail-service.ts': new Set([
    'sendEmail',
    'sendGmail',
    'sendGmailMessage',
    'replyToEmail',
  ]),
  'src/services/calendar/calendar-service.ts': new Set([
    'createEvent',
    'updateEvent',
    'deleteEvent',
  ]),
  'src/services/automation/calendar-on-behalf.ts': new Set([
    'createEventOnBehalf',
    'createCalendarEventOnBehalf',
    'updateEventOnBehalf',
    'deleteEvent',
  ]),
  'src/services/scheduling/reminder-scheduler.ts': new Set([
    'scheduleReminder',
    'createReminder',
    'cancelReminder',
    'deleteReminder',
  ]),
};

export const TWILIO_MESSAGES_URL = /api\.twilio\.com\/[^"'\s`]*\/(?:Messages|Calls)\.json/i;
