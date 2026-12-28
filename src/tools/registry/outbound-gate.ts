/**
 * Every registered tool that calls, texts or emails someone other than the
 * account owner acts only on the caller's spoken yes to a read-back
 * (outreach-confirm.ts), and so does triggerWebhook, which fires the owner's own
 * home automations. ToolRegistry.register() runs every definition through
 * gateOutboundTool, so all live tool paths (orchestrator, semantic router,
 * registry builds) share the gate. createDomainExport gates every exported
 * definition too, so code that builds tools straight from a domain's
 * definitions (persona agents, the shortcut hand-off) gets the gated tool. Wrapping is idempotent, so outreach's
 * own wrapping is not applied twice.
 *
 * Not listed on purpose: quickCall/quickText/quickEmail hand off to
 * callOnBehalf/reachOut, which are gated; tools that only reach the account
 * owner, at the verified phone or email on the account and never a saved or
 * model-supplied one, texts through the guarded sender (callUser,
 * sendImmediateOutreach, sendMessageNow, schedule*; see call-user-port.ts).
 *
 * @module tools/registry/outbound-gate
 */

import { flagOn } from '../../config/env-flag.js';
import { isSyntheticUserId, namesNoAccount } from '../../utils/synthetic-user.js';
import {
  bridgeOutboundToolCheck,
  isUnifiedActionGateEnabled,
} from '../../services/actions/index.js';
import {
  isOutreachConfirmOn,
  testAccountReply,
  withOutreachConfirmation,
  type ConfirmSpec,
} from '../domains/communication/outreach/outreach-confirm.js';
import {
  argsConfirm,
  multiOutreachConfirm,
  postConfirm,
  reminderConfirm,
  reachOutConfirm,
  sendBatchConfirm,
} from '../domains/communication/outreach/outreach-confirm-specs.js';
import { errandAnswerConfirm } from '../domains/concierge/errand-tools.js';
import { inviteConfirm } from '../domains/group-conversation/invite-confirm.js';
import { callConfirm } from '../domains/telephony/call-confirm.js';
import { retryCallConfirm } from '../domains/telephony/call-retry-tool.js';
import { webhookConfirm } from '../domains/webhooks/webhook-confirm.js';
import type { Tool, ToolContext, ToolDefinition } from './types.js';

/**
 * Spoken read-back for concierge business calls, active only when CONCIERGE_LIVE_CALLS=on.
 * With ERRANDS on these tools start an errand, which calls no one: its own yes is answerErrand's.
 */
const conciergeCallConfirm: ConfirmSpec = {
  applies: () => flagOn('CONCIERGE_LIVE_CALLS') && !flagOn('ERRANDS'),
  prepare: async (args) => {
    const str = (k: string): string => (typeof args[k] === 'string' ? args[k].trim() : '');
    const who =
      str('restaurantName') ||
      str('providerType') ||
      str('serviceType') ||
      (str('destination') && `a hotel in ${str('destination')}`) ||
      'that business';
    const phone = str('phoneNumber');
    let ask = '';
    if (typeof args.partySize === 'number' && str('date')) {
      ask = `to book a table for ${args.partySize} on ${str('date')}${str('time') ? ` around ${str('time')}` : ''}`;
    } else if (str('checkIn') && str('checkOut')) {
      ask = `to check rates from ${str('checkIn')} to ${str('checkOut')}`;
    } else if (str('description')) {
      ask = `for a quote on ${str('description').slice(0, 100)}`;
    } else if (str('reason')) {
      ask = `to schedule an appointment for ${str('reason').slice(0, 100)}`;
    } else if (str('providerType')) {
      ask = `to schedule a ${str('providerType')} appointment`;
    }
    const target = phone ? `${who} at ${phone}` : who;
    return { args, readBack: ask ? `call ${target} ${ask}` : `call ${target}` };
  },
};

const CONCIERGE_CALL_TOOLS: ReadonlySet<string> = new Set([
  'requesthotelquotes',
  'makerestaurantreservation',
  'schedulehealthcareappointment',
  'getservicequotes',
]);

/** Tool id → what it reads back before acting. */
export const OUTBOUND_TOOLS: Readonly<Record<string, ConfirmSpec>> = {
  callOnBehalf: callConfirm,
  callAndConverse: callConfirm,
  // CALL_RETRY_ASKS_FIRST: one more try at a missed call, only on the owner's yes (owner 2026-11-26)
  retryMissedCall: retryCallConfirm,
  reachOut: reachOutConfirm,
  multiOutreach: multiOutreachConfirm,
  sendBatchMessages: sendBatchConfirm,
  backgroundCall: argsConfirm('a call'),
  inviteFriendByCall: argsConfirm('a call'),
  sendSupportCall: argsConfirm('a call'),
  // GROUP_CALL rings someone into this call (#3979); it asks only when it can dial
  inviteParticipant: inviteConfirm,
  backgroundFollowUp: argsConfirm('an email'),
  postToTwitter: postConfirm('Twitter'),
  postToLinkedIn: postConfirm('LinkedIn'),
  // Legacy tool set (communication-tools.ts) that the Alex persona agent builds directly
  sendTextMessage: argsConfirm('a text'),
  makePhoneCall: argsConfirm('a call'),
  sendVoiceMessage: argsConfirm('a voice message'),
  sendApprovedEmail: argsConfirm('an email'),
  // A reminder sent to an address the model names (setReminder is gated in productivity/reminders.ts)
  scheduleReminder: reminderConfirm,
  // The owner's own automations (IFTTT, Zapier, Home Assistant): they can open a garage or a lock
  triggerWebhook: webhookConfirm,
  // Concierge live business outreach (gated whenever CONCIERGE_LIVE_CALLS=on)
  requestHotelQuotes: conciergeCallConfirm,
  makeRestaurantReservation: conciergeCallConfirm,
  scheduleHealthcareAppointment: conciergeCallConfirm,
  getServiceQuotes: conciergeCallConfirm,
  // ERRANDS: the owner's yes to an errand's question is what lets the worker call a place
  answerErrand: errandAnswerConfirm,
  // Workplace write tools always require spoken owner confirmation regardless of UNIFIED_ACTION_GATE
  sendWorkplaceMessage: {
    prepare: async (args) => {
      const channel =
        typeof args.channel === 'string' && args.channel.trim() ? args.channel.trim() : 'Slack';
      const text =
        typeof args.text === 'string' && args.text.trim() ? args.text.trim().slice(0, 140) : '';
      const readBack = text
        ? `post to Slack ${channel}: "${text}"`
        : `post a message to Slack ${channel}`;
      return { args, readBack };
    },
  },
  createWorkplaceIssue: {
    prepare: async (args) => {
      const provider =
        typeof args.provider === 'string' && args.provider.trim()
          ? args.provider.trim()
          : 'workplace';
      const target =
        typeof args.target === 'string' && args.target.trim() ? args.target.trim() : 'the project';
      const title =
        typeof args.title === 'string' && args.title.trim() ? args.title.trim().slice(0, 140) : '';
      const readBack = title
        ? `create a ${provider} issue in ${target}: "${title}"`
        : `create a ${provider} issue in ${target}`;
      return { args, readBack };
    },
  },
};

/**
 * Run a tool built without a ToolDefinition (legacy persona tool sets) through
 * a definition wrapper. The user is read from each run's session
 * (ctx.userData.userId), never a fixed placeholder, so test accounts and the
 * owner checks apply to the real caller.
 */
export function wrapLegacyRuns(
  wrap: (def: ToolDefinition) => ToolDefinition,
  id: string,
  tool: unknown,
  ctx: Omit<ToolContext, 'userId'>
): unknown {
  const def: ToolDefinition = {
    id,
    name: id,
    description: id,
    domain: 'communication',
    create: () => tool as Tool,
  };
  const wrapped = wrap(def);
  if (wrapped === def) return tool;
  type Run = { ctx?: { userData?: { userId?: unknown } } } | undefined;
  const execute = (args: Record<string, unknown>, opts?: unknown): Promise<unknown> => {
    const userId = (opts as Run)?.ctx?.userData?.userId;
    const user = typeof userId === 'string' ? userId : ''; // no session user: the gate sends nothing
    return wrapped.create({ ...ctx, userId: user }).execute(args, opts) as Promise<unknown>;
  };
  return { ...(tool as Tool), execute };
}

/** Gate a legacy tool that may reach someone other than the owner (wrapLegacyRuns). */
export const gateLegacyTool = (
  id: string,
  tool: unknown,
  ctx: Omit<ToolContext, 'userId'>
): unknown => wrapLegacyRuns(gateOutboundTool, id, tool, ctx);

/**
 * Tools that call, text or email someone other than the account owner: the
 * gated ones above plus the shortcuts that hand off to them. Never offered to
 * a caller who isn't a verified account owner (agents/shared/third-party-tools.ts).
 */
export const THIRD_PARTY_TOOLS: ReadonlySet<string> = new Set([
  ...Object.keys(OUTBOUND_TOOLS),
  ...['quickCall', 'quickText', 'quickEmail'],
]);

/** What an outbound tool says to a caller with no account (an anon: session, no id). */
export const NO_ACCOUNT_REFUSAL =
  "Nothing was sent: I can only reach out to people for you once I know it's you.";

/** The refusal for a caller with no account, or null when `userIds` all name one. */
export function noAccountRefusal(...userIds: Array<string | undefined>): string | null {
  const ids = userIds.filter((id) => id !== undefined);
  return ids.length === 0 || ids.some(namesNoAccount) ? NO_ACCOUNT_REFUSAL : null;
}

/** Arguments that name who a tool reaches, and those that give an address for them. */
const TARGET_ARGS = ['contactQuery', 'contact', 'contactName', 'recipientName', 'friendName'];
const ADDRESS_ARGS = ['phoneNumber', 'phone', 'email', 'to'];
const textArg = (args: Record<string, unknown>, k: string): string => {
  const v = args[k];
  return typeof v === 'string' ? v.trim() : '';
};

/**
 * A person from a persona's own life (Hollis, Ferni's friend) asked for by name,
 * with no number or address given and none of the owner's contacts by that
 * name: the refusal, or null. The owner's own Hollis (saved, or given with a
 * number) is reached as before.
 */
async function canonTargetRefusal(
  args: Record<string, unknown>,
  userId: string
): Promise<string | null> {
  if (ADDRESS_ARGS.some((k) => textArg(args, k))) return null;
  const target = TARGET_ARGS.map((k) => textArg(args, k)).find(Boolean);
  if (!target) return null;
  const { canonPeople, canonPersonIn } = await import('../../personas/index.js');
  const canon = canonPersonIn(target, await canonPeople());
  if (!canon) return null;
  const { findContact } = await import('../domains/telephony/call-on-behalf.js');
  if (await findContact(target, userId).catch(() => null)) return null; // one, or a choice
  const name = canon[0].toUpperCase() + canon.slice(1);
  return (
    `Nothing was sent: ${name} is someone from my own life, and you have no saved number for ` +
    `anyone by that name. If you mean someone you know, I'll need their number.`
  );
}

/** Marks a definition already wrapped by withCallerChecks. */
const CHECKED = Symbol.for('ferni.outbound-caller-checks');
/** Tracks definitions already wrapped by withUnifiedActionGate. */
const actionGatedDefs = new WeakSet<ToolDefinition>();

/**
 * External send/write tools outside OUTBOUND_TOOLS that are gated when
 * UNIFIED_ACTION_GATE=on (calendar provider writes, family check-ins,
 * automations, owner outreach/scheduling, OpenClaw channels, smart locks).
 */
const ACTION_GATE_EXTRA_TOOLS: ReadonlySet<string> = new Set([
  'createCalendarEvent',
  'updateCalendarEvent',
  'deleteCalendarEvent',
  'scheduleEventNatural',
  'blockRecoveryTime',
  'sendMeetingInvite',
  'scheduleFamilyCheckin',
  'triggerAutomation',
  'sendImmediateOutreach',
  'callUser',
  'sendMessageNow',
  'scheduleMessage',
  'scheduleCall',
  'scheduleEmail',
  'sendWhatsApp',
  'sendTelegram',
  'sendDiscord',
  'sendSlack',
  'sendMessageChannel',
  'controlLock',
]);

const ACTION_GATE_EXTRA_LOWER: ReadonlySet<string> = new Set(
  [...ACTION_GATE_EXTRA_TOOLS].map((id) => id.toLowerCase())
);

/**
 * Generic spoken-confirmation spec for Class B external write/send tools
 * (`ACTION_GATE_EXTRA_TOOLS`) activated only when `UNIFIED_ACTION_GATE=on`.
 */
function extraActionGateConfirmSpec(toolId: string): ConfirmSpec {
  return {
    prepare: async (args) => {
      const label =
        typeof args.title === 'string' && args.title.trim()
          ? `${toolId}: "${args.title.trim()}"`
          : typeof args.summary === 'string' && args.summary.trim()
            ? `${toolId}: "${args.summary.trim()}"`
            : toolId;
      return { args, readBack: label };
    },
  };
}

/**
 * Wraps a Class B external write/send tool so legacy execution is byte-identical
 * when `UNIFIED_ACTION_GATE` is off (zero extra `def.create(ctx)` work), and lazily
 * activates `withCallerChecks` + `withOutreachConfirmation` (including `UnifiedActionGate`)
 * only when `UNIFIED_ACTION_GATE=on`.
 */
function withExtraActionGate(def: ToolDefinition): ToolDefinition {
  if (actionGatedDefs.has(def)) return def;
  const spec = extraActionGateConfirmSpec(def.id);
  const gatedDef = withCallerChecks(withOutreachConfirmation(def, spec));
  const wrapped: ToolDefinition = {
    ...def,
    create: (ctx: ToolContext): Tool => {
      const rawTool = def.create(ctx);
      type Execute = (a: unknown, o?: unknown) => Promise<unknown>;
      const rawExec = (rawTool as { execute: Execute }).execute.bind(rawTool);
      let gatedExec: Execute | null = null;
      const run = async (args: Record<string, unknown>, opts?: unknown): Promise<unknown> => {
        if (!isUnifiedActionGateEnabled()) return rawExec(args, opts);
        if (!gatedExec) {
          const gatedTool = gatedDef.create(ctx);
          gatedExec = (gatedTool as { execute: Execute }).execute.bind(gatedTool);
        }
        return gatedExec(args, opts);
      };
      return { ...rawTool, execute: run } as Tool;
    },
  };
  actionGatedDefs.add(wrapped);
  return wrapped;
}

/**
 * Before the confirm gate: a caller with no account reaches nobody, and no one
 * is reached for a name from a persona's own life. Nothing runs (no contact is
 * looked up or saved, no read-back) when either refuses.
 */
function withCallerChecks(def: ToolDefinition): ToolDefinition {
  const checked: ToolDefinition = {
    ...def,
    create: (ctx: ToolContext): Tool => {
      const tool = def.create(ctx);
      type Execute = (a: unknown, o?: unknown) => Promise<unknown>;
      const execute = (tool as { execute: Execute }).execute.bind(tool);
      const run = async (args: Record<string, unknown>, opts?: unknown): Promise<unknown> => {
        const spec = OUTBOUND_TOOLS[def.id];
        if (spec?.applies && !spec.applies(args)) return execute(args, opts); // e.g. to the owner
        if (isSyntheticUserId(ctx.userId)) return execute(args, opts); // the confirm gate answers
        type Run = { ctx?: { userData?: { userId?: unknown } } } | undefined;
        const caller = (opts as Run)?.ctx?.userData?.userId;
        const refusal =
          noAccountRefusal(
            ctx.userId || undefined,
            typeof caller === 'string' ? caller : undefined
          ) ?? (await canonTargetRefusal(args ?? {}, ctx.userId));
        if (refusal) return refusal;
        return execute(args, opts);
      };
      return { ...tool, execute: run } as Tool;
    },
  };
  (checked as unknown as Record<symbol, unknown>)[CHECKED] = true;
  return checked;
}

/** The definition, wrapped to wait for the caller's yes if it reaches a third party. */
export function gateOutboundTool(def: ToolDefinition): ToolDefinition {
  if ((def as unknown as Record<symbol, unknown>)[CHECKED] || actionGatedDefs.has(def)) return def;
  const spec = Object.hasOwn(OUTBOUND_TOOLS, def.id) ? OUTBOUND_TOOLS[def.id] : undefined;
  if (spec) {
    return withCallerChecks(withOutreachConfirmation(def, spec));
  }
  if (ACTION_GATE_EXTRA_TOOLS.has(def.id)) {
    return withExtraActionGate(def);
  }
  return def;
}

/** Names the executor path (agents/shared/tool-executors) runs that reach a third party. */
const DISPATCH_OUTBOUND = new Set([
  ...Object.keys(OUTBOUND_TOOLS).map((id) => id.toLowerCase()),
  ...['call_make', 'telephony_call', 'makephonecall', 'callcontact', 'havefernicall'],
  ...['callforconversation', 'sendvoicemessage', 'sendmessage', 'sendtext', 'sendsms'],
  ...['sendemail', 'sms_send', 'message_send', 'sendwhatsapp', 'sendtelegram', 'senddiscord'],
  ...['sendslack', 'sendmessagechannel', 'requesthotelquotes', 'makerestaurantreservation'],
  ...['schedulehealthcareappointment', 'getservicequotes'],
]);

/**
 * For the executor path (chat API, text dispatch), which has no live call to
 * hear a yes: why an outbound tool sent nothing, or null to run it.
 */
export async function outboundDispatchRefusal(
  fn: string,
  userId: string | undefined,
  args: Record<string, unknown> = {}
): Promise<string | null> {
  const lower = fn.toLowerCase();
  const inDispatch = DISPATCH_OUTBOUND.has(lower);
  const gateOn = isUnifiedActionGateEnabled();
  const isSetReminder = gateOn && lower === 'setreminder';
  const inExtraGate = gateOn && ACTION_GATE_EXTRA_LOWER.has(lower);
  if (!inDispatch && !inExtraGate && !isSetReminder) return null;
  const spec = Object.entries(OUTBOUND_TOOLS).find(([id]) => id.toLowerCase() === lower);
  const appliesSpec = spec?.[1] ?? (isSetReminder ? reminderConfirm : undefined);
  if (appliesSpec?.applies && !CONCIERGE_CALL_TOOLS.has(lower) && !appliesSpec.applies(args)) {
    return null; // e.g. a reminder to the owner
  }
  if (isSyntheticUserId(userId)) return testAccountReply(fn);
  const noAccount = noAccountRefusal(userId); // with or without the confirm gate
  if (noAccount) return noAccount;
  const bridged = await bridgeOutboundToolCheck({ toolId: fn, userId: userId ?? '', args });
  if (bridged.delegated) return bridged.refusal;
  if (!isOutreachConfirmOn()) return null;
  return 'Nothing was sent: I can only call, text or email someone after the caller says yes on a live call.';
}
