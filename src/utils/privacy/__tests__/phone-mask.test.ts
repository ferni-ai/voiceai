/**
 * One phone mask (#5105): maskPhone keeps the last digits and nothing else, and the
 * files that each had their own mask now call it, so a number reads the same in every
 * log, screen and prompt.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { maskPhone, PHONE_MASK_KEEP } from '../phone-mask.js';

// Fictional numbers (555 exchange).
const NUMBERS = ['+15551234567', '(555) 123-4589', '555.010.7788', '+44 20 7946 0958'];

describe('maskPhone', () => {
  it('keeps the last four digits by default', () => {
    expect(PHONE_MASK_KEEP).toBe(4);
    expect(maskPhone('+15551234567')).toBe('***4567');
    expect(maskPhone('(555) 123-4589')).toBe('***4589');
    expect(maskPhone('+44 20 7946 0958')).toBe('***0958');
  });

  it('keeps the number of digits asked for', () => {
    expect(maskPhone('+15551234567', 2)).toBe('***67');
    expect(maskPhone('sip:+15551234567@trunk.example', 2)).toBe('***67');
  });

  it('never shows a leading digit or a country code', () => {
    for (const n of NUMBERS) {
      const masked = maskPhone(n);
      expect(masked).toMatch(/^\*\*\*\d{4}$/);
      expect(masked.slice(3)).toBe(n.replace(/\D/g, '').slice(-4));
    }
  });

  it('shows no digit when there are not more digits than it keeps', () => {
    for (const input of ['', null, undefined, 'anonymous', '1234', '7']) {
      expect(maskPhone(input)).toBe('***');
    }
    expect(maskPhone('12', 2)).toBe('***');
    expect(maskPhone('+15551234567', 0)).toBe('***');
  });
});

/**
 * Every file below had its own phone mask, each keeping different digits (first 3 or 4
 * characters plus the last 2, a country code plus the last 4, the last 2, the last 4).
 * Each now calls maskPhone, so the set of masks they use is {maskPhone}.
 */
const FORMER_MASKS: ReadonlyArray<readonly [file: string, calls: number]> = [
  ['src/api/admin-routes.ts', 1],
  ['src/services/admin/daily-report.ts', 1],
  ['src/services/platform/privacy-crypto.ts', 0], // its only caller, gdpr-routes, is below
  ['src/api/gdpr-routes.ts', 1],
  ['src/services/trust-systems/notification-delivery.ts', 2],
  ['src/services/voice/conversational-call-service.ts', 1],
  ['src/services/identity/phone-attestation.ts', 0], // its callers are the next three
  ['src/agents/voice-agent-entry/sip-caller.ts', 1],
  ['src/agents/voice-agent-entry/metadata-parser.ts', 1],
  ['src/api/voice-auth/inbound-call-routes.ts', 2],
  ['src/api/sponsored-identity-routes.ts', 2],
  ['src/intelligence/context-builders/external/inbound-call-context.ts', 4],
  ['src/services/outreach/on-behalf-call-orchestrator.ts', 2],
  ['src/utils/validation.ts', 0], // its callers are the next four
  ['src/services/communication-service.ts', 5],
  ['src/tools/domains/communication/communication-tools.ts', 1],
  ['src/tools/domains/communication/phone-call.ts', 2],
  ['src/tools/scheduling/appointments-tools.ts', 1],
];

/** A function or method whose name says it masks or sanitizes a phone number. */
const OWN_MASK =
  /(?:function\s+|(?:private|public|static)\s+|const\s+)(\w*(?:mask\w*phone|phone\w*mask|sanitize\w*phone)\w*)\s*[=(]/i;
/** A call to a phone mask: maskPhone( or any other name of that shape. */
const MASK_CALL = /(?<![\w.])(?:this\.)?(\w*(?:mask\w*phone|phone\w*mask|sanitize\w*phone)\w*)\(/gi;

describe('every former phone mask is maskPhone', () => {
  it.each(FORMER_MASKS)('%s defines no mask and calls only maskPhone', (file, calls) => {
    const source = readFileSync(file, 'utf8');
    expect(source.match(OWN_MASK)?.[1]).toBeUndefined();

    const called = [...source.matchAll(MASK_CALL)].map((m) => m[1]);
    expect(new Set(called)).toEqual(new Set(calls ? ['maskPhone'] : []));
    expect(called).toHaveLength(calls);
    if (calls)
      expect(source).toMatch(
        /import \{ maskPhone \} from '[./]+\/(?:utils\/)?privacy\/phone-mask\.js';/
      );
  });
});
