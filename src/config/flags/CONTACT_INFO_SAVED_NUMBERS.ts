import type { FlagSpec } from '../flag-spec.js';

// on: getContactInfo, the always-on contact tool, also reads the address book (user_contacts) and gives the person's saved number and email, the most recently saved record first, with forgotten details left off (tools/domains/communication/contact-info-reply.ts); its description says so. Off: it reads only contact_relationships and never gives a number, as before.

export const CONTACT_INFO_SAVED_NUMBERS = {
  default: 'off',
  owner: 'tools',
  kind: 'experiment',
  expires: '2027-03-15',
  issue: '#5320',
  context:
    'Keep if the nightly recall update bucket rises from 0 with invented calls at 0; else delete.',
} as const satisfies FlagSpec;
