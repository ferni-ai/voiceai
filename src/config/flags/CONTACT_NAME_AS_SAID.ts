import type { FlagSpec } from '../flag-spec.js';

// On: a call Ferni places for the user says the person it phones the way people do (utils/contact-as-said.ts). To them, the call script and prompt (scripts/index.ts buildCallScript, outbound-call-context.ts) greet and thank them by the name in what was saved ("Hi Linda!", the first name on a personal call), and with no name only ask ("Hi, is this Sam's mom?"), never "Hi my mom!" or "Thanks, my mom.". To the user, Ferni's own report lines (the call outcome, the live report, push, email, While You Were Away) say them in the user's words: "your mom", never "my mom" echoed back. The crisis and money lines and their screens keep the saved name. Off: main's words, byte for byte.
export const CONTACT_NAME_AS_SAID = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-02-27',
  issue: '#4471',
  context:
    'Keep if calls placed for the user never greet or thank someone as "my mom" and reports say "your mom"; turn on with ON_BEHALF_FULL_CONTEXT (#4477), which reads "Sam\'s mom" on Sam\'s call as a relation and gives the family relationship.',
} as const satisfies FlagSpec;
