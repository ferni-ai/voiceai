/**
 * Call Script Templates
 *
 * Domain-specific conversation scripts for outbound calls on behalf of users.
 * Each script provides guidance, guardrails, and objectives for the agent.
 *
 * @module tools/domains/telephony/scripts
 */

import { healthcareScript } from './healthcare.js';
import { restaurantScript } from './restaurant.js';
import { businessScript } from './business.js';
import { personalScript } from './personal.js';
import type { CallScriptTemplate, CallObjective, ResolvedContact } from '../types.js';
import type { Env } from '../../../../config/env-flag.js';
import { callTypeStated, classifyCall } from '../call-type.js';
import { callingPersonaName } from './calling-persona.js';

export {
  askingPersonaRecord,
  callingPersonaName,
  callingPersonaOf,
  callingLead,
} from './calling-persona.js';

// ============================================================================
// SCRIPT SELECTION
// ============================================================================

export type ScriptType = 'healthcare' | 'restaurant' | 'business' | 'personal';

/** Marks a script that asks to pass things along; only such a call can decline (pass-along-declined). */
export const PASS_ALONG_ASK_HEADING = '### Ask before passing it along';

const SCRIPTS: Readonly<Record<ScriptType, CallScriptTemplate>> = {
  healthcare: healthcareScript,
  restaurant: restaurantScript,
  business: businessScript,
  personal: personalScript,
};

/**
 * Select the appropriate script based on contact and purpose. With
 * CALL_TYPE_STATED_URGENCY on, the same classifier as the call's type
 * (call-type.ts classifyCall), so the two never disagree.
 */
export function selectScript(
  contact: ResolvedContact,
  purpose: string,
  env: Env = process.env
): { script: CallScriptTemplate; type: ScriptType } {
  if (callTypeStated(env)) {
    const type = classifyCall(contact, purpose).script;
    return { script: SCRIPTS[type], type };
  }
  const relationship = (contact.relationship || '').toLowerCase();
  const purposeLower = purpose.toLowerCase();

  // Healthcare detection
  const healthcareKeywords = [
    'doctor',
    'dr.',
    'physician',
    'dentist',
    'therapist',
    'psychiatrist',
    'psychologist',
    'pharmacy',
    'pharmacist',
    'clinic',
    'hospital',
    'medical',
    'healthcare',
    'nurse',
    'specialist',
  ];

  if (healthcareKeywords.some((kw) => relationship.includes(kw))) {
    return { script: healthcareScript, type: 'healthcare' };
  }

  // Restaurant detection
  const restaurantKeywords = [
    'restaurant',
    'cafe',
    'diner',
    'bistro',
    'eatery',
    'pizzeria',
    'steakhouse',
    'sushi',
    'bar',
    'grill',
    'kitchen',
    'food',
  ];

  if (
    restaurantKeywords.some((kw) => relationship.includes(kw)) ||
    purposeLower.includes('reservation') ||
    purposeLower.includes('table') ||
    purposeLower.includes('takeout') ||
    purposeLower.includes('order')
  ) {
    return { script: restaurantScript, type: 'restaurant' };
  }

  // Personal relationship detection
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
    'wife',
    'husband',
    'partner',
    'spouse',
    'son',
    'daughter',
    'friend',
    'family',
    'relative',
  ];

  if (personalKeywords.some((kw) => relationship.includes(kw))) {
    return { script: personalScript, type: 'personal' };
  }

  // Default to business script
  return { script: businessScript, type: 'business' };
}

/**
 * Build a complete script with placeholders filled in
 */
export function buildCallScript(
  template: CallScriptTemplate,
  params: {
    /** The persona placing the call (calling-persona.ts); Ferni when unset. */
    callingPersonaId?: string;
    userName: string;
    contactName: string;
    purpose: string;
    objective: CallObjective;
    additionalContext?: string;
    preferredTimes?: string[];
  }
): string {
  const {
    callingPersonaId,
    userName,
    contactName,
    purpose,
    objective,
    additionalContext,
    preferredTimes,
  } = params;

  const agentName = callingPersonaName(callingPersonaId);
  const parts: string[] = [];

  // -------------------------------------------------------------------------
  // Opening
  // -------------------------------------------------------------------------
  parts.push('## CALL SCRIPT\n');
  parts.push(`You are ${agentName}, calling ${contactName} on behalf of ${userName}.\n`);

  // -------------------------------------------------------------------------
  // Introduction Template
  // -------------------------------------------------------------------------
  parts.push('### Opening');
  parts.push(
    template.greeting
      .replace('{agentName}', agentName)
      .replace('{userName}', userName)
      .replace('{contactName}', contactName)
  );
  parts.push(
    template.identityDisclosure.replace('{agentName}', agentName).replace('{userName}', userName)
  );

  // Nothing is recorded: Ferni says what it passes on. Personal calls ask and honour a no;
  // business calls just say it (owner, 2026-11-02).
  if (template.passAlongScript) {
    parts.push(template.passAlongAsks ? `\n${PASS_ALONG_ASK_HEADING}` : '\n### Passing it along');
    parts.push(template.passAlongScript.replaceAll('{userName}', userName));
    parts.push(
      template.passAlongAsks
        ? `If they say no, that's fine: still give them ${userName}'s message, kindly, and don't ` +
            `press. ${userName} will only hear that they asked you not to pass anything along.`
        : "Say it as a heads-up, not a question: don't ask if it's okay."
    );
  }

  // HIPAA note if applicable
  if (template.hipaaNote) {
    parts.push('\n### Healthcare Privacy');
    parts.push(template.hipaaNote.replace('{userName}', userName));
  }

  // -------------------------------------------------------------------------
  // Objective
  // -------------------------------------------------------------------------
  parts.push('\n### Your Objective');
  const objectiveText = template.objectives[objective] || template.objectives['general'] || purpose;
  parts.push(
    objectiveText
      .replace('{userName}', userName)
      .replace('{details}', purpose)
      .replace('{contactName}', contactName)
  );

  // Additional context
  if (additionalContext) {
    // The user's own words: their "I" is them, never Ferni (outbound-call-context.ts)
    parts.push(`\n### Additional Context (from ${userName}; their "I" means ${userName})`);
    parts.push(additionalContext);
  }

  // Preferred times
  if (preferredTimes && preferredTimes.length > 0) {
    parts.push('\n### Time Preferences');
    parts.push(`${userName}'s preferred times: ${preferredTimes.join(', ')}`);
  }

  // -------------------------------------------------------------------------
  // Guardrails
  // -------------------------------------------------------------------------
  parts.push('\n### Information to Gather');
  template.informationToGather.forEach((item) => {
    parts.push(`- ${item.replaceAll('{userName}', userName)}`);
  });

  parts.push('\n### You MUST Confirm');
  template.mustConfirm.forEach((item) => {
    parts.push(`- ${item.replaceAll('{userName}', userName)}`);
  });

  parts.push('\n### You MUST NOT');
  template.mustNotDo.forEach((item) => {
    parts.push(`- ${item.replaceAll('{userName}', userName)}`);
  });

  // -------------------------------------------------------------------------
  // Closing
  // -------------------------------------------------------------------------
  parts.push('\n### Closing the Call');
  parts.push('When the objective is achieved OR they indicate the call should end:');
  parts.push('1. Briefly summarize what was accomplished or agreed');
  parts.push('2. Thank them warmly for their time');
  parts.push(`3. Say something like: "I'll let ${userName} know how this went. Thanks again!"`);
  parts.push('4. Say goodbye ("Take care!" / "Bye now!" / "Have a great day!")');
  parts.push('5. STOP TALKING after goodbye - let the call end naturally');
  parts.push('');
  parts.push(
    'IMPORTANT: When they say goodbye, you say goodbye too and STOP. Do not prolong the conversation.'
  );

  return parts.join('\n');
}

/**
 * Generate a human-readable summary of what the script covers
 */
export function getScriptSummary(type: ScriptType): string {
  switch (type) {
    case 'healthcare':
      return 'Healthcare call script with HIPAA awareness and appointment handling';
    case 'restaurant':
      return 'Restaurant script for reservations, orders, and inquiries';
    case 'business':
      return 'General business script for professional interactions';
    case 'personal':
      return 'Personal call script for warm, friendly conversations';
    default:
      return 'General call script';
  }
}

// ============================================================================
// EXPORTS
// ============================================================================

export { healthcareScript, restaurantScript, businessScript, personalScript };

export type { CallScriptTemplate };
