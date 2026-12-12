/**
 * #5097 ratchet: no log call carries a phone number or an email address. log-contact-shapes.ts
 * says which calls do: a contact key (`phone`, `email`, `toPhone`...) or a contact value
 * (`to: contact.phone`, `${user.email}`). Log whether there was one, the last four digits, or a
 * keyed hash instead.
 *
 * The name-key ratchet (log-name-keys-ratchet.test.ts) reads names and not contact details; this
 * one reads logger calls with the same reader (log-guard.ts), over every production file (the
 * source walk in tests/helpers/clock-readers.ts), and shares its list check (log-ratchet-lists.ts).
 *
 * REVIEWED lists the calls that may stay, with the reason. PENDING_5097 lists the calls #5097
 * fixes, each by what it logs. A new call fails, and so does a listed call that is gone (remove
 * it here, so the lists only shrink). The pin holds PENDING_5097 to the size it had when this
 * ratchet landed, so a new call cannot be listed instead of fixed.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { sourceFiles } from '../../tests/helpers/clock-readers.js';
import { contactLogsIn } from './log-contact-shapes.js';
import { type Calls, countOf, type Found, listed, unreviewed } from './log-ratchet-lists.js';

const ROOT = join(__dirname, '..', '..', '..');

/** Calls that may stay, each with the reason. */
const REVIEWED: Calls = {
  // The caller's number passes through maskPhoneNumber (last two digits); the reader sees the
  // raw reference inside its argument.
  'src/agents/voice-agent-entry/metadata-parser.ts': [
    "${JSON.stringify({ callSid: metadata.callSid, callerPhone: maskPhoneNumber( typeof metadata.callerPhone === 'string' ? metadata.callerPhone : undefined ) ?? 'unknown', isKnownCaller: metadata.isKnownCaller, isSponsored: !!metadata.sponsoredIdentityId, })}",
  ],
};

/** #5097 part 2 fixes each of these, then removes it here. */
const PENDING_5097: Calls = {
  'src/agents/group-conversation/conference-call-manager.ts': [
    'phoneNumber: e164',
    'phoneNumber: e164',
    'phoneNumber: phoneNumber',
    'phoneNumber: phoneNumber',
    'phoneNumber: phoneNumber',
  ],
  'src/agents/shared/call-wrap-up.ts': ['phone: phone'],
  'src/agents/shared/tool-executors/communication-executor.ts': [
    'to: contact.phone',
    'to: contact.phone',
    'to: contact.email',
  ],
  'src/api/calendar-routes/schedule-handlers.ts': ['personEmail: personEmail'],
  'src/api/custom-agent-features.routes.ts': ['email: invite.email', 'email: body.email'],
  'src/api/publisher-auth.ts': ['email: email'],
  'src/api/review-queue.ts': ['toEmail: toEmail', 'toEmail: toEmail'],
  'src/api/routes/marketplace-admin.ts': [
    'publisherEmail: publisherEmail',
    'publisherEmail: publisherEmail',
    'publisherEmail: publisherEmail',
    'publisherEmail: publisherEmail',
  ],
  'src/api/v1/developers/auth-routes.ts': ['email: email'],
  'src/api/waitlist-routes.ts': [
    'email: hashEmail(body.email)',
    'email: hashEmail(email)',
    'email: hashEmail(email)',
    'email: hashEmail(email)',
    'email: hashEmail(email)',
    'email: hashEmail(email)',
    'email: hashEmail(email)',
    'email: hashEmail(email)',
    'email: hashEmail(email)',
    'email: hashEmail(body.email)',
    'email: hashEmail(email)',
    'email: hashEmail(email)',
    '${phone.slice(0, 4)}',
    'email: hashEmail(email)',
    'email: hashEmail(email)',
    'email: hashEmail(email)',
  ],
  'src/memory/entity-store/entity-resolver.ts': ['phone: phone'],
  'src/memory/entity-store/legacy-adapter.ts': ['phone: phone'],
  'src/services/background-agents/unified-result-capture.ts': ['email: email'],
  'src/services/calendar/meeting-memory-service.ts': [
    'attendeeEmail: attendeeEmail',
    'personEmail: interaction.personEmail',
    'email: email',
  ],
  'src/services/calendar/providers/outlook-provider.ts': ['email: tokens.email'],
  'src/services/concierge/outreach/phone-caller.ts': ['phone: target.phone'],
  'src/services/concierge/outreach/sms-sender.ts': ['phone: target.phone', 'to: target.phone'],
  'src/services/contacts/voice-message-service.ts': ['to: request.contactPhone'],
  'src/services/di/user-identification-di.ts': ['phone: normalized', 'phone: normalized'],
  'src/services/email/unsubscribe-detector.ts': [
    'senderEmail: senderEmail',
    'senderEmail: senderEmail',
  ],
  'src/services/identity/sponsored-identity.ts': [
    'phone: normalized',
    'phone: normalizedPhone',
    'phoneNumber: phoneNumber',
    'phoneNumber: phoneNumber',
  ],
  'src/services/identity/user-identification.ts': [
    'phone: normalized',
    'phone: normalized',
    'phone: normalized',
    'phone: normalized',
    'phone: normalized',
    'phone: normalized',
    'phone: normalized',
    'email: hints.email',
    'email: hints.email',
    'phone: normalizedPhone',
    'phone: normalizedPhone',
    'phone: normalizedPhone',
    'phone: normalizedPhone',
  ],
  'src/services/memory/memory-management.ts': ['phone: phone', 'phone: phone', 'phone: phone'],
  'src/services/monetization/b2b-licensing.ts': ['email: email'],
  'src/services/outreach/sip-bridge.ts': ['toPhone: toPhone', 'toPhone: toPhone'],
  'src/services/trust-systems/notification-delivery.ts': ['email: maskEmail(email)'],
  'src/services/voice/voice-call.ts': ['to: e164Phone'],
  'src/tools/domains/communication/phone-call.ts': ['to: sanitizePhoneForLog(validPhone)'],
  'src/tools/scheduling/appointments-tools.ts': [
    'phone: sanitizePhoneForLog(validation.sanitized as string)',
  ],
};

/** PENDING_5097's size when this ratchet landed. It may only go down. */
const PENDING_5097_PIN = 78;

const call = (args: string): string => `log.info(${args});`;
const flags = (source: string): string[] => contactLogsIn(source).map((c) => c.what);

describe('log-contact-shapes: which calls carry a phone number or an email address', () => {
  it('flags a contact key, a contact value, an unkeyed hash and a first-digits slice', () => {
    expect(flags(call("{ phone: normalized }, 'x'"))).toEqual(['phone: normalized']);
    expect(flags(call("{ to: contact.phone }, 'sent'"))).toEqual(['to: contact.phone']);
    expect(flags(call("{ senderEmail }, 'x'"))).toEqual(['senderEmail: senderEmail']);
    expect(flags(call("{ email: hashEmail(email) }, 'x'"))).toEqual(['email: hashEmail(email)']);
    expect(flags(call("{ email: maskEmail(email) }, 'x'"))).toEqual(['email: maskEmail(email)']);
    expect(flags('log.info(`Texting ${user.email}`);')).toEqual(['${user.email}']);
    expect(flags('log.info(`Calling ${phone.slice(0, 4)}`);')).toEqual(['${phone.slice(0, 4)}']);
  });

  it('does not flag a yes/no, a length, the last four digits, or a fixed choice', () => {
    expect(flags(call("{ hasPhone: !!phone, phoneLength: phone.length }, 'x'"))).toEqual([]);
    expect(flags(call("{ hasPhone: identityContext.hasPhone }, 'x'"))).toEqual([]);
    expect(flags(call("{ phone: phone.slice(-4), phoneLast4: last4(e164) }, 'x'"))).toEqual([]);
    expect(flags(call("{ phone: tail(phone), caller: maskPhoneNumber(from) }, 'x'"))).toEqual([]);
    expect(flags(call("{ phone: caller.phone === true }, 'x'"))).toEqual([]);
    expect(flags(call("{ phoneNumber: phoneNumber ? '***' : undefined }, 'x'"))).toEqual([]);
    expect(flags(call("{ email: null, userId }, 'x'"))).toEqual([]);
    expect(flags('const phone = body.phone;')).toEqual([]); // not a logger call
  });
});

describe('contact-details ratchet (#5097)', () => {
  it('a new call that logs a number turns it red, and a fixed call must leave the list', () => {
    const plant = contactLogsIn(call("{ phone: target.phone }, 'x'"));
    expect(unreviewed({ 'src/new/file.ts': plant }, {})).toEqual([
      'src/new/file.ts:1 phone: target.phone',
    ]);
    expect(unreviewed({}, { 'src/b.ts': ['email: email'] })).toEqual([
      "src/b.ts: 'email: email' is gone, remove it",
    ]);
  });

  it('no production log call carries a phone number or an email address unless a list says why', () => {
    const found: Record<string, Found[]> = {};
    for (const file of sourceFiles(ROOT)) {
      const calls = contactLogsIn(readFileSync(join(ROOT, file), 'utf8'));
      if (calls.length) found[file] = calls;
    }
    expect(unreviewed(found, listed([REVIEWED, PENDING_5097]))).toEqual([]);
  });

  it('PENDING_5097 only shrinks', () => {
    expect(countOf(PENDING_5097)).toBeLessThanOrEqual(PENDING_5097_PIN);
  });
});
