/**
 * "Want me to know it's you when you call?" Link the member's phone to their
 * account from a call in the app, the same way Contact Settings does: text a
 * code to the number they say, they read it back, and the number goes on
 * their own Firebase account (services/outreach/verify-phone-code.ts, with the
 * same send and confirm limits). Caller recognition only matches a number put
 * there this way.
 *
 * PHONE_LINK_BY_VOICE=on (default off). Only for a signed-in account (a
 * Firebase uid). A phone caller never gets these tools: they aren't on the
 * phone-safe allowlist (agents/shared/phone-safe-tools.ts), and a stranger has
 * no account to link to.
 *
 * What Ferni says never repeats the number or the code.
 *
 * @module tools/domains/settings/phone-link-tools
 */
import { z } from 'zod';
import { flagOn } from '../../../config/env-flag.js';
import { isFirebaseUid } from '../../../services/identity/identity-error-handler.js';
import { getLogger } from '../../../utils/safe-logger.js';
import { defineTool } from '../../ports/tool-factory.js';
import type { Tool, ToolContext, ToolDefinition } from '../../registry/types.js';

const log = getLogger().child({ module: 'phone-link-tools' });

type Env = Record<string, string | undefined>;

const phoneLinkByVoiceOn = (env: Env = process.env): boolean => flagOn('PHONE_LINK_BY_VOICE', env);

const PHONE_LINK_SAY = {
  noAccount:
    "I can only link a number once you're signed in to the app. You can add it later in Settings.",
  sent: "I've texted a code to that number. Read it to me when it arrives.",
  invalid: 'I can text US and Canadian mobile numbers. Could you say the number again?',
  wait: 'I just sent one. Give it a minute before I send another.',
  tooMany: "That's a lot of codes for one hour. Let's try again a little later.",
  cantSend: "Texting codes isn't working right now. You can try again later in Settings.",
  linked: "Done. That number's linked, so I'll know it's you when you call.",
  inUse:
    "That number is already on another Ferni account, so I didn't link it. You can sort it out in Settings.",
  failed: "That code didn't work. Want me to send a new one?",
} as const;

/** Why a session can't link a number, as words for Ferni, or null when it can. */
function refusal(ctx: ToolContext, env: Env): string | null {
  if (!phoneLinkByVoiceOn(env)) return PHONE_LINK_SAY.noAccount;
  return isFirebaseUid(ctx.userId) ? null : PHONE_LINK_SAY.noAccount;
}

type CodeOutcome =
  | { sent: true }
  | {
      sent: false;
      reason: 'invalid-number' | 'unavailable' | 'too-soon' | 'too-many' | 'quiet' | 'send-failed';
    };
type ConfirmOutcome =
  { ok: true; phone: string; linked: boolean } | { ok: false; reason: 'failed' | 'in-use' };

/** The shared send and confirm step (services/outreach/verify-phone-code.ts), given at startup. */
export interface PhoneLinkPorts {
  send: (userId: string, phone: string) => Promise<CodeOutcome>;
  confirm: (userId: string, code: string, attach: boolean) => Promise<ConfirmOutcome>;
}

let registered: PhoneLinkPorts | null = null;

/** Set by agents/voice-agent-entry/phone-link-register.ts; until then the tools can't send. */
export function registerPhoneLinkPorts(given: PhoneLinkPorts | null): void {
  registered = given;
}

async function textPhoneLinkCode(
  ctx: ToolContext,
  phoneNumber: string,
  env: Env = process.env,
  ports?: PhoneLinkPorts
): Promise<string> {
  const no = refusal(ctx, env);
  if (no) return no;
  try {
    const p = ports ?? registered;
    if (!p) return PHONE_LINK_SAY.cantSend;
    const outcome = await p.send(ctx.userId, phoneNumber);
    if (outcome.sent || outcome.reason === 'quiet') return PHONE_LINK_SAY.sent;
    if (outcome.reason === 'invalid-number') return PHONE_LINK_SAY.invalid;
    if (outcome.reason === 'too-soon') return PHONE_LINK_SAY.wait;
    if (outcome.reason === 'too-many') return PHONE_LINK_SAY.tooMany;
    return PHONE_LINK_SAY.cantSend;
  } catch (error) {
    log.error({ error: String(error).replace(/\d{4,}/g, '#') }, 'Phone link code send failed');
    return PHONE_LINK_SAY.cantSend;
  }
}

async function confirmPhoneLinkCode(
  ctx: ToolContext,
  code: string,
  env: Env = process.env,
  ports?: PhoneLinkPorts
): Promise<string> {
  const no = refusal(ctx, env);
  if (no) return no;
  try {
    const digits = code.replace(/\D/g, '');
    const p = ports ?? registered;
    if (!p) return PHONE_LINK_SAY.failed;
    const result = await p.confirm(ctx.userId, digits, true);
    if (result.ok) return result.linked ? PHONE_LINK_SAY.linked : PHONE_LINK_SAY.cantSend;
    return result.reason === 'in-use' ? PHONE_LINK_SAY.inUse : PHONE_LINK_SAY.failed;
  } catch (error) {
    log.error({ error: String(error).replace(/\d{4,}/g, '#') }, 'Phone link confirm failed');
    return PHONE_LINK_SAY.failed;
  }
}

const textCodeDef: ToolDefinition = {
  id: 'textPhoneLinkCode',
  name: 'Text Phone Link Code',
  description:
    'Texts a code to link the member phone number to their account, so Ferni knows them when they call.',
  domain: 'settings',
  tags: ['phone', 'verify', 'caller-recognition', 'settings'],
  create: (ctx: ToolContext): Tool =>
    defineTool({
      description: `Only when the member asks Ferni to know them when they phone, or agrees when asked. Texts a code to the number they say. Ask for the number first; never guess it.`,
      parameters: z.object({
        phoneNumber: z.string().describe('The mobile number the member said, as they said it'),
      }),
      execute: async ({ phoneNumber }) => textPhoneLinkCode(ctx, phoneNumber),
    }),
};

const confirmCodeDef: ToolDefinition = {
  id: 'confirmPhoneLinkCode',
  name: 'Confirm Phone Link Code',
  description: 'Checks the code the member read back and links that number to their account.',
  domain: 'settings',
  tags: ['phone', 'verify', 'caller-recognition', 'settings'],
  create: (ctx: ToolContext): Tool =>
    defineTool({
      description: `After textPhoneLinkCode, when the member reads the code they got. Pass the digits they said.`,
      parameters: z.object({ code: z.string().describe('The code the member read out') }),
      execute: async ({ code }) => confirmPhoneLinkCode(ctx, code),
    }),
};

/** The two tools, or none while PHONE_LINK_BY_VOICE is off. */
export const phoneLinkToolDefinitions = (env: Env = process.env): ToolDefinition[] =>
  phoneLinkByVoiceOn(env) ? [textCodeDef, confirmCodeDef] : [];
