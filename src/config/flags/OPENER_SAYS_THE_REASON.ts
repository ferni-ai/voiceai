import type { FlagSpec } from '../flag-spec.js';

// On: a personal call Ferni places for a user says why the user asked (services/outreach/opener-reason.ts). Someone saved by name is first only asked "Hi, is this Linda? It's Ferni, Sam's AI friend.", and the reason follows their yes (opening-line.ts reasonOnceConfirmed): a check-in keeps "Sam asked me to check in on you"; a message or a general call says "Sam asked me to give you a call", and a short thank-you or birthday wish leads with it ("Sam wanted me to say thanks for breakfast"). A personal voicemail says only who called for whom and asks for a call back, never why (a mailbox can be shared; call-opening.ts voicemailInstructions). A contact saved only as a relation is asked who they are first; neither it nor a call to no name hears the user's words. The AI disclosure's words, business, healthcare and restaurant calls and family check-ins keep main's text, and every other objective keeps main's reason after the yes. Off: main's opener, byte for byte.
export const OPENER_SAYS_THE_REASON = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-02-27',
  issue: '#4470',
  context:
    'Keep if openers of message and thank-you calls stop saying "check in on you" with no rise in hang-ups in the first turn; the same sentence is the reply to "Hello?" under CALL_OPENING_AMD and what a silent pickup hears.',
} as const satisfies FlagSpec;
