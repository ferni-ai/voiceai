/**
 * One phone mask (#5105): maskPhone keeps the last digits and nothing else, and the
 * files that each had their own mask now call it, so a number reads the same in every
 * log, screen and prompt.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { maskPhone } from '../phone-mask.js';

// Fictional numbers (555 exchange).
const NUMBERS = ['+15551234567', '(555) 123-4589', '555.010.7788', '+44 20 7946 0958'];

describe('maskPhone', () => {
  it('keeps the last four digits by default', () => {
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

/** Test files, and any path named like an eval set, are never read. */
const NOT_SCANNED =
  /(^|\/)(__tests__|tests)\/|\.(test|spec)\.[mc]?tsx?$|fixtures|heldout|held-out|blind|sealed|corpus/;
/** `***` (or more stars) beside the last N characters of a value. */
const STAR_TAIL = /\*{2,}[^\n]{0,40}\.slice\(-\w+\)|\.slice\(-\w+\)[^\n]{0,20}\*{2,}/g;
/** The last N characters of a value named like a phone number, digits only or not. */
const PHONE_TAIL =
  /(?:\w*(?:[Pp]hone|[Ee]164|[Dd]igits|[Nn]umber|[Dd]ialed|[Mm]sisdn)\w*|\w*(?:From|To)\b|(?<![.\w])(?:from|to)\b)(?:\([^()\n]*\))?\??(?:\.replace\(\/\\D\/g, ''\))?\.slice\(-[1-9]\)/g;
const OWN_MASK_ALL = new RegExp(OWN_MASK.source, 'gi');

/** The only files the scan may hit, how often, and why each hit is not a second mask. */
const ALLOWED: Record<string, readonly [hits: number, why: string]> = {
  'src/utils/privacy/phone-mask.ts': [3, 'the one mask'],
  'src/utils/log-object-redaction.ts': [
    1,
    'maskPhoneValue finds numbers in a value; maskPhone masks',
  ],
  'src/services/outreach/checkin-replies.ts': [
    1,
    'last4: the phoneLast4 field, also returned to callers and stored; folding it is its own change',
  ],
  'src/tools/domains/telephony/contact-pick-v2.ts': [2, 'spoken: "number ending 4567"'],
  'src/tools/domains/communication/outreach/consent-readback.ts': [1, 'spoken read-back'],
  'src/tools/domains/communication/outreach/consent-window.ts': [1, 'the judge hears last four'],
  'src/utils/dialable-number.ts': [1, 'reads a short code such as 911; not a mask'],
  'src/services/trust-and-identity/human-first-2fa.ts': [
    1,
    'a log tail in a file over the 500-line size cap: an import would grow it',
  ],
  'src/services/trust-and-identity/voice-agent-integration.ts': [
    1,
    'a log tail in a file over the 500-line size cap: an import would grow it',
  ],
  'src/tools/domains/referral/voice-referral.ts': [
    2,
    'log tails in a file over the 500-line size cap',
  ],
};

function scannedFiles(): string[] {
  return (readdirSync('src', { recursive: true }) as string[])
    .map((f) => `src/${f.split('\\').join('/')}`)
    .filter((f) => /\.[mc]?tsx?$/.test(f) && !NOT_SCANNED.test(f));
}

function maskHits(source: string): number {
  return [STAR_TAIL, PHONE_TAIL, OWN_MASK_ALL].reduce(
    (n, re) => n + [...source.matchAll(re)].length,
    0
  );
}

describe('no file under src/ has its own phone mask', () => {
  it('only the allowed files hit the scan, each as often as allowed', () => {
    const files = scannedFiles();
    expect(files.length).toBeGreaterThan(1000); // the walk really reached src/
    const found = Object.fromEntries(
      files.map((f) => [f, maskHits(readFileSync(f, 'utf8'))] as const).filter(([, n]) => n > 0)
    );
    expect(found).toEqual(Object.fromEntries(Object.entries(ALLOWED).map(([f, [n]]) => [f, n])));
  });
});
