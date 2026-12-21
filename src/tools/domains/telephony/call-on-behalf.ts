/**
 * Call On Behalf Tool
 *
 * Enables agents to make phone calls ON BEHALF of users to third parties.
 * This is different from calling THE USER - here the agent calls a doctor,
 * restaurant, family member, etc. and handles the conversation autonomously.
 *
 * Flow:
 * 1. User says "Call my doctor to reschedule my appointment"
 * 2. Semantic router routes to this tool
 * 3. Tool resolves contact, builds script, initiates call
 * 4. Agent joins call with full context via outbound-call-context builder
 * 5. Agent handles conversation, captures outcome
 * 6. Original session notified of result
 *
 * @module tools/domains/telephony/call-on-behalf
 */

import { llm } from '@livekit/agents';
import { flagOn } from '../../../config/env-flag.js';
import { dispatchedUserName, opensByFirstName } from '../../../utils/ferni-intro.js';
import { callOnBehalfSchema } from './call-on-behalf-schema.js';
import { askingPersonaRecord, callingLead } from './scripts/index.js';
import { getLogger } from '../../../utils/safe-logger.js';
import type { ToolContext, Tool } from '../../registry/types.js';
import { pickFromTie, savedThenCaptured, type PickRow } from './contact-pick.js';
import { isAgentNotJoined, isCallNotStarted, NO_AGENT_REPLY, NOT_STARTED_REPLY as NO_CALL, requireCallId } from './call-not-placed.js'; // prettier-ignore
import type {
  CallType,
  CallObjective,
  OnBehalfCallRequest,
  CallOutcome,
  ResolvedContact,
  CallScriptTemplate,
} from './types.js';

export type {
  CallType,
  CallObjective,
  OnBehalfCallRequest,
  CallOutcome,
  ResolvedContact,
  CallScriptTemplate,
} from './types.js';

const log = getLogger().child({ module: 'call-on-behalf' });

// ============================================================================
// CONTACT RESOLUTION
// ============================================================================

/**
 * Resolve a contact query to a phone number
 *
 * Resolution priority:
 * 1. Unified Entity Store (primary) - "Better Than Human" memory
 * 2. Legacy contact_relationships (fallback) - for backwards compatibility
 *
 * The entity store handles:
 * - "my brother" → finds entity with specificRelation="brother"
 * - "Mike" → finds entity with canonicalName/alias="Mike"
 * - Deduplication across all legacy collections
 */
async function findContact(
  contactQuery: string,
  userId: string
): Promise<ResolvedContact | { choices: ResolvedContact[]; ask: string } | null> {
  try {
    // CONTACT_SAVE_ON_YES: the person as both stores hold them, "my dad" too (owner-contact.ts)
    if (flagOn('CONTACT_SAVE_ON_YES')) {
      const { oneNumber, resolveOwnerContact } = await import('./owner-contact.js');
      const one = oneNumber(await resolveOwnerContact(userId, contactQuery).catch(() => null));
      if (one) return one;
    }
    // =========================================================================
    // PRIMARY: Try unified entity store first
    // =========================================================================
    try {
      const { findContactForTelephony, isEntityStoreReady } =
        await import('../../../memory/entity-store/integration.js');
      if (isEntityStoreReady()) {
        const entityResult = await findContactForTelephony(userId, contactQuery);
        if (entityResult) {
          log.info(
            { source: 'entity_store' }, // never who: the person called never signed up
            '📇 Contact resolved from unified entity store'
          );
          return entityResult;
        }
      }
    } catch (entityError) {
      log.debug(
        { error: String(entityError), contactQuery },
        'Entity store lookup failed, falling back to legacy'
      );
    }

    // =========================================================================
    // FALLBACK: Legacy contact_relationships collection
    // =========================================================================
    const store = await import('../../../services/contacts/contact-relationship-service.js');
    // A phoneless first row yields to its same-named duplicate; CONTACT_PICK_V2 scores (contact-pick.ts)
    const { findContactToCall } = await import('./contact-pick.js');
    const list = async (id: string) => store.getContacts(id);
    const pick = await findContactToCall(
      { search: store.searchContacts, list },
      userId,
      contactQuery
    );
    const resolved = (c: PickRow): ResolvedContact => {
      const { id, notes, relationship } = c;
      return { id, name: c.name || contactQuery, phone: c.phone ?? '', relationship, notes };
    };
    log.info({ found: pick ? ('ask' in pick ? 'ask' : 'one') : 'none' }, '📇 Legacy lookup');
    // Only when no saved number: one captured in conversation (attributes.phone)
    const captured = async (): Promise<ResolvedContact | null> =>
      (await import('../../../memory/entity-store/integration.js')).findContactForTelephony(
        userId,
        contactQuery,
        { captured: true }
      );
    if (!pick) return await savedThenCaptured(null, captured);
    return 'ask' in pick
      ? { ...pick, choices: pick.choices.map(resolved) }
      : await savedThenCaptured(resolved(pick.contact), captured);
  } catch (error) {
    log.error({ error: String(error), contactQuery }, 'Contact resolution failed');
    return null;
  }
}

/** The one contact to call, or null (none, or a question to ask first). */
async function resolveContact(contactQuery: string, userId: string) {
  const found = await findContact(contactQuery, userId);
  return found && 'ask' in found ? null : found;
}

/**
 * Infer call type from contact relationship
 */
function inferCallType(contact: ResolvedContact, purpose: string): CallType {
  const relationship = (contact.relationship || '').toLowerCase();
  const purposeLower = purpose.toLowerCase();

  // Emergency keywords
  if (purposeLower.includes('emergency') || purposeLower.includes('urgent')) {
    return 'emergency';
  }

  // Personal relationships
  const personalKeywords = [
    'mom',
    'mother',
    'dad',
    'father',
    'parent',
    'grandma',
    'grandmother',
    'grandpa',
    'grandfather',
    'sister',
    'brother',
    'sibling',
    'wife',
    'husband',
    'partner',
    'spouse',
    'son',
    'daughter',
    'child',
    'friend',
    'family',
  ];

  if (personalKeywords.some((kw) => relationship.includes(kw))) {
    return 'personal';
  }

  // Business relationships
  const businessKeywords = [
    'doctor',
    'dentist',
    'therapist',
    'lawyer',
    'accountant',
    'restaurant',
    'bank',
    'office',
    'company',
    'service',
    'pharmacy',
    'clinic',
    'hospital',
  ];

  if (businessKeywords.some((kw) => relationship.includes(kw))) {
    return 'business';
  }

  // Default to business if we have a company
  if (contact.company) {
    return 'business';
  }

  return 'personal';
}

/**
 * Infer call objective from purpose
 */
function inferObjective(purpose: string): CallObjective {
  const purposeLower = purpose.toLowerCase();

  if (purposeLower.includes('reschedule')) return 'reschedule';
  if (purposeLower.includes('cancel')) return 'cancel';
  if (purposeLower.includes('appointment') || purposeLower.includes('schedule'))
    return 'new_appointment';
  if (purposeLower.includes('reservation') || purposeLower.includes('book')) return 'reservation';
  if (purposeLower.includes('check') && purposeLower.includes('on')) return 'check_in';
  if (purposeLower.includes('tell') || purposeLower.includes('message')) return 'deliver_message';
  if (purposeLower.includes('ask') || purposeLower.includes('question')) return 'inquiry';

  return 'general';
}

// ============================================================================
// CALL INITIATION (dependency injection to avoid circular dependency with orchestrator)
// ============================================================================

let onBehalfCallInitiator: ((request: OnBehalfCallRequest) => Promise<string>) | null = null;

/**
 * Register the function that initiates on-behalf calls.
 * Called by the orchestrator at startup so the tool never imports the orchestrator.
 */
export function registerOnBehalfCallInitiator(
  initiator: (request: OnBehalfCallRequest) => Promise<string>
): void {
  onBehalfCallInitiator = initiator;
}

/**
 * Initiate the call via the registered initiator (set by the orchestrator).
 * If not yet registered, triggers orchestrator init once so it can register.
 */
async function initiateOnBehalfCall(request: OnBehalfCallRequest): Promise<string> {
  let initiator = onBehalfCallInitiator;
  if (!initiator) {
    // Lazy init: trigger orchestrator creation so it registers (dynamic import is inside function so no circular edge at module level)
    const { getOnBehalfCallOrchestrator } =
      await import('../../../services/outreach/on-behalf-call-orchestrator.js');
    getOnBehalfCallOrchestrator();
    initiator = onBehalfCallInitiator;
  }
  if (!initiator) {
    throw new Error(
      'On-behalf call initiator not registered. Ensure the outreach orchestrator is initialized (e.g. getOnBehalfCallOrchestrator() has been called).'
    );
  }
  return requireCallId(await initiator(request)); // no call id: nothing started (#4746)
}

// ============================================================================
// CONTACT HELPERS
// ============================================================================

/**
 * Infer relationship type from the contact query
 * e.g., "my mom" → "mom", "doctor" → "doctor"
 */
function inferRelationshipFromQuery(query: string): string | undefined {
  const queryLower = query.toLowerCase();

  // Family relationships
  const familyWords = [
    'mom',
    'mother',
    'dad',
    'father',
    'brother',
    'sister',
    'grandma',
    'grandpa',
    'aunt',
    'uncle',
    'cousin',
  ];
  for (const word of familyWords) {
    if (queryLower.includes(word)) return word;
  }

  // Professional relationships
  const proWords = ['doctor', 'dentist', 'therapist', 'lawyer', 'accountant'];
  for (const word of proWords) {
    if (queryLower.includes(word)) return word;
  }

  return undefined;
}

/**
 * Save a contact for future use
 * This enables "remembering" phone numbers across sessions
 */
async function saveContactForFuture(
  userId: string,
  contactQuery: string,
  phone: string
): Promise<void> {
  if (flagOn('CONTACT_SAVE_ON_YES')) return; // saved on the yes instead (call-confirm.ts onYes), or refused
  try {
    const { upsertContact } =
      await import('../../../services/contacts/contact-relationship-service.js');

    const { saveFieldsFor } = await import('./contact-pick.js');
    const fields = saveFieldsFor(contactQuery, inferRelationshipFromQuery(contactQuery));
    if (!fields) return; // CONTACT_PICK_V2: "them" / "contact" names no one to save
    await upsertContact(userId, { ...fields, contactId: `phone_${phone}`, phone });
    log.info({ userId }, '📇 Contact saved for future calls'); // never the contact's name
  } catch (error) {
    log.warn({ error: String(error) }, 'Failed to save contact');
    // Non-critical - don't throw
  }
}

// ============================================================================
// TOOL DEFINITION
// ============================================================================

/**
 * Create the call on behalf tool
 */
export function createCallOnBehalfTool(ctx: ToolContext): Tool {
  return llm.tool({
    description:
      'Call a third party (doctor, restaurant, family member, etc.) on behalf of the user. ' +
      'Use this when the user asks you to make a call to someone else. ' +
      'IMPORTANT: If the user provides a phone number, extract it into the phoneNumber parameter. ' +
      'Example: "call my mom at 801-555-0142" → contactQuery: "my mom", phoneNumber: "8015550142". ' +
      'You will handle the entire conversation autonomously and report back the outcome.',

    parameters: callOnBehalfSchema,

    execute: async (params) => {
      const {
        contactQuery,
        phoneNumber,
        purpose,
        additionalContext,
        preferredTimes,
        recordingConsent,
        callNow,
        lateConfirmed,
      } = params;

      log.info(
        { userId: ctx.userId, hasPhone: Boolean(phoneNumber) }, // never who or why
        'Initiating call on behalf of user'
      );

      try {
        // Step 1: Resolve the contact (or create from provided phone number); a question
        // (CONTACT_PICK_V2: several match, or only a name like "Father Tom") dials nothing
        let contact = pickFromTie(await findContact(contactQuery, ctx.userId), phoneNumber);
        if (typeof contact === 'string') return contact;

        // If user provided a phone number, use it (and optionally save the contact)
        if (phoneNumber) {
          const normalizedPhone = phoneNumber.replace(/\D/g, ''); // Strip non-digits

          if (contact) {
            // Update existing contact with new phone number
            contact.phone = normalizedPhone;
            log.info('Using provided phone number for existing contact');
          } else {
            // Create a temporary contact from the provided info
            contact = {
              name: contactQuery,
              phone: normalizedPhone,
              relationship: inferRelationshipFromQuery(contactQuery),
            };
            log.info('Using provided phone number for new contact');

            // Save this contact for future use (async, don't wait)
            saveContactForFuture(ctx.userId, contactQuery, normalizedPhone).catch((err) => {
              log.warn({ error: String(err) }, 'Failed to save contact for future');
            });
          }
        }

        if (!contact) {
          return (
            `I couldn't find a contact matching "${contactQuery}". ` +
            `Could you tell me their phone number? For example, "call my mom at 555-123-4567"`
          );
        }

        if (!contact.phone) {
          return (
            `I found ${contact.name}, but I don't have a phone number for them. ` +
            `Could you provide their number?`
          );
        }

        // Step 2: Infer call type and objective
        const callType = inferCallType(contact, purpose);
        const personal = opensByFirstName({ recipientName: contact.name, callType });
        const objective = inferObjective(purpose);

        // Step 3: Get user profile for context
        let userTimezone = 'America/Los_Angeles';
        let userName = 'the user';
        try {
          // Use the global services to get user profile
          const { getGlobalServicesSync } = await import('../../../services/global-services.js');
          const global = getGlobalServicesSync();
          if (global?.store) {
            const profile = await global.store.getProfile(ctx.userId);
            if (profile) {
              userTimezone = profile.contactInfo?.timezone || 'America/Los_Angeles';
              userName = dispatchedUserName(profile.preferredName, profile.name, personal);
            }
          }
        } catch {
          // Use defaults if profile load fails
        }

        // Step 4: Build the request
        const request: OnBehalfCallRequest = {
          contactQuery,
          resolvedContact: contact,
          purpose,
          objective,
          callType,
          originalSessionId: ctx.sessionId ?? '', // the requesting call; never an agent id
          userId: ctx.userId,
          userTimezone,
          userName,
          userPreferences: {
            preferredTimes,
            additionalContext,
          },
          recordingConsent: recordingConsent ?? false,
          ...askingPersonaRecord(ctx.agentId), // CALL_AS_PERSONA: the persona asked places it
          ...(callNow && { callNow, ...(lateConfirmed && { lateConfirmed }) }),
          requiresHIPAA:
            callType === 'business' &&
            ['doctor', 'dentist', 'therapist', 'pharmacy', 'clinic', 'hospital'].some((kw) =>
              (contact.relationship || '').toLowerCase().includes(kw)
            ),
        };

        // Step 5: Check compliance
        const { checkCallCompliance } = await import('./compliance.js');
        const compliance = checkCallCompliance(request);

        if (!compliance.passed) {
          log.warn({ issues: compliance.issues }, 'Compliance check failed');
          // A result marked failed, so a confirmed call that didn't ring is never "placed".
          const why = `I can't make this call because: ${compliance.issues.join(', ')}.`;
          return { success: false, error: `${why} Could you help me resolve these issues?` };
        }
        // Step 6: Initiate the call, unless one to this number already waits (deferred-calls.ts)
        const { placeOrHold } = await import('../../../services/outreach/deferred-calls.js');
        const { callId, held, others = '', promise } = await placeOrHold(request, initiateOnBehalfCall); // prettier-ignore
        if (held) return held;
        log.info({ callId }, 'Call initiated successfully'); // never the name or the purpose
        const callTypeLabel = callType === 'personal' ? '' : ` (${callType})`;
        return (
          `Got it! ${callingLead(request.callingPersonaId)} ${contact.name}${callTypeLabel} now to ${purpose}.` +
          `${promise === '' ? '' : ` ${promise ?? "I'll let you know how it goes once the call is complete."}`}${others}` // prettier-ignore
        );
      } catch (error) {
        log.error({ error: String(error) }, 'Failed to initiate call'); // never who or why
        if (isAgentNotJoined(error)) return { success: false, error: NO_AGENT_REPLY };
        if (isCallNotStarted(error)) return { success: false, error: NO_CALL, code: 'NOT_STARTED' };
        const sorry = `Sorry, I ran into a problem trying to call ${contactQuery}.`;
        return { success: false, error: `${sorry} Would you like me to try again?` };
      }
    },
  });
}

// ============================================================================
// EXPORTS
// ============================================================================

export {
  findContact,
  resolveContact,
  inferCallType,
  inferObjective,
  initiateOnBehalfCall,
  callOnBehalfSchema,
};
export {
  alreadySetReply,
  pendingCallTo,
  wantsCallNow,
} from '../../../services/outreach/deferred-calls.js';
