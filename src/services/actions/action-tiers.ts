/**
 * Strict 4-tier irreversibility classification for UnifiedActionGate, modeled
 * on Magentic-UI ActionGuard.
 *
 * Callers may escalate strictness (never downgrade); unknown kinds fail closed
 * to external-comm or irreversible tiers.
 *
 * @module services/actions/action-tiers
 */

const ACTION_TIERS = [
  'T0_READ_ONLY',
  'T1_REVERSIBLE_LOCAL',
  'T2_EXTERNAL_COMM_OR_WRITE',
  'T3_IRREVERSIBLE_OR_FINANCIAL',
] as const;

export type ActionTier = (typeof ACTION_TIERS)[number];

const ACTION_CHANNELS = [
  'read',
  'local',
  'reminder',
  'calendar',
  'sms',
  'email',
  'outbound_call',
  'errand',
  'webhook',
  'social_post',
  'commerce',
  'payment',
] as const;

export type ActionChannel = (typeof ACTION_CHANNELS)[number];

type GuardApprovalMode = 'never' | 'maybe' | 'always' | 'always_passkey';

interface TierPolicy {
  readonly tier: ActionTier;
  readonly guardApproval: GuardApprovalMode;
  readonly requiresConfirmation: boolean;
  readonly requiresVerifiedSpeaker: boolean;
  readonly requiresPasskey: boolean;
  readonly allowCalleeSpeaker: boolean;
  readonly defaultWindowLimit: number;
  readonly defaultDailyLimit: number;
}

const TIER_ORDER: Readonly<Record<ActionTier, number>> = {
  T0_READ_ONLY: 0,
  T1_REVERSIBLE_LOCAL: 1,
  T2_EXTERNAL_COMM_OR_WRITE: 2,
  T3_IRREVERSIBLE_OR_FINANCIAL: 3,
};

const TIER_POLICIES: Readonly<Record<ActionTier, TierPolicy>> = {
  T0_READ_ONLY: {
    tier: 'T0_READ_ONLY',
    guardApproval: 'never',
    requiresConfirmation: false,
    requiresVerifiedSpeaker: false,
    requiresPasskey: false,
    allowCalleeSpeaker: true,
    defaultWindowLimit: 120,
    defaultDailyLimit: 2000,
  },
  T1_REVERSIBLE_LOCAL: {
    tier: 'T1_REVERSIBLE_LOCAL',
    guardApproval: 'maybe',
    requiresConfirmation: false,
    requiresVerifiedSpeaker: false,
    requiresPasskey: false,
    allowCalleeSpeaker: false,
    defaultWindowLimit: 20,
    defaultDailyLimit: 100,
  },
  T2_EXTERNAL_COMM_OR_WRITE: {
    tier: 'T2_EXTERNAL_COMM_OR_WRITE',
    guardApproval: 'always',
    requiresConfirmation: true,
    requiresVerifiedSpeaker: true,
    requiresPasskey: false,
    allowCalleeSpeaker: false,
    defaultWindowLimit: 8,
    defaultDailyLimit: 30,
  },
  T3_IRREVERSIBLE_OR_FINANCIAL: {
    tier: 'T3_IRREVERSIBLE_OR_FINANCIAL',
    guardApproval: 'always_passkey',
    requiresConfirmation: true,
    requiresVerifiedSpeaker: true,
    requiresPasskey: true,
    allowCalleeSpeaker: false,
    defaultWindowLimit: 3,
    defaultDailyLimit: 10,
  },
};

const CHANNEL_BASE_TIER: Readonly<Record<ActionChannel, ActionTier>> = {
  read: 'T0_READ_ONLY',
  local: 'T1_REVERSIBLE_LOCAL',
  reminder: 'T1_REVERSIBLE_LOCAL',
  calendar: 'T2_EXTERNAL_COMM_OR_WRITE',
  sms: 'T2_EXTERNAL_COMM_OR_WRITE',
  email: 'T2_EXTERNAL_COMM_OR_WRITE',
  outbound_call: 'T2_EXTERNAL_COMM_OR_WRITE',
  errand: 'T2_EXTERNAL_COMM_OR_WRITE',
  webhook: 'T2_EXTERNAL_COMM_OR_WRITE',
  social_post: 'T2_EXTERNAL_COMM_OR_WRITE',
  commerce: 'T3_IRREVERSIBLE_OR_FINANCIAL',
  payment: 'T3_IRREVERSIBLE_OR_FINANCIAL',
};

const EXACT_KIND_TIER: Readonly<Record<string, ActionTier>> = {
  // T0 read-only lookups
  read_calendar: 'T0_READ_ONLY',
  read_email: 'T0_READ_ONLY',
  read_contacts: 'T0_READ_ONLY',
  lookup_weather: 'T0_READ_ONLY',
  search_notes: 'T0_READ_ONLY',
  // T1 reversible local state changes
  set_reminder: 'T1_REVERSIBLE_LOCAL',
  create_reminder: 'T1_REVERSIBLE_LOCAL',
  create_task: 'T1_REVERSIBLE_LOCAL',
  update_task: 'T1_REVERSIBLE_LOCAL',
  create_local_note: 'T1_REVERSIBLE_LOCAL',
  create_calendar_hold: 'T1_REVERSIBLE_LOCAL',
  // T2 external communications & external writes
  send_sms: 'T2_EXTERNAL_COMM_OR_WRITE',
  send_text: 'T2_EXTERNAL_COMM_OR_WRITE',
  send_email: 'T2_EXTERNAL_COMM_OR_WRITE',
  reachout: 'T2_EXTERNAL_COMM_OR_WRITE',
  multioutreach: 'T2_EXTERNAL_COMM_OR_WRITE',
  sendbatchmessages: 'T2_EXTERNAL_COMM_OR_WRITE',
  callonbehalf: 'T2_EXTERNAL_COMM_OR_WRITE',
  callandconverse: 'T2_EXTERNAL_COMM_OR_WRITE',
  retrymissedcall: 'T2_EXTERNAL_COMM_OR_WRITE',
  sendtextmessage: 'T2_EXTERNAL_COMM_OR_WRITE',
  sendapprovedemail: 'T2_EXTERNAL_COMM_OR_WRITE',
  makephonecall: 'T2_EXTERNAL_COMM_OR_WRITE',
  schedulereminder: 'T2_EXTERNAL_COMM_OR_WRITE',
  setreminder: 'T2_EXTERNAL_COMM_OR_WRITE',
  calendar_invite: 'T2_EXTERNAL_COMM_OR_WRITE',
  calendar_event: 'T2_EXTERNAL_COMM_OR_WRITE',
  createcalendarevent: 'T2_EXTERNAL_COMM_OR_WRITE',
  updatecalendarevent: 'T2_EXTERNAL_COMM_OR_WRITE',
  deletecalendarevent: 'T2_EXTERNAL_COMM_OR_WRITE',
  scheduleeventnatural: 'T2_EXTERNAL_COMM_OR_WRITE',
  sendmeetinginvite: 'T2_EXTERNAL_COMM_OR_WRITE',
  blockrecoverytime: 'T2_EXTERNAL_COMM_OR_WRITE',
  schedulefamilycheckin: 'T2_EXTERNAL_COMM_OR_WRITE',
  triggerautomation: 'T2_EXTERNAL_COMM_OR_WRITE',
  sendwhatsapp: 'T2_EXTERNAL_COMM_OR_WRITE',
  sendtelegram: 'T2_EXTERNAL_COMM_OR_WRITE',
  senddiscord: 'T2_EXTERNAL_COMM_OR_WRITE',
  sendslack: 'T2_EXTERNAL_COMM_OR_WRITE',
  sendmessagechannel: 'T2_EXTERNAL_COMM_OR_WRITE',
  sendmessagenow: 'T2_EXTERNAL_COMM_OR_WRITE',
  sendimmediateoutreach: 'T2_EXTERNAL_COMM_OR_WRITE',
  calluser: 'T2_EXTERNAL_COMM_OR_WRITE',
  schedulemessage: 'T2_EXTERNAL_COMM_OR_WRITE',
  schedulecall: 'T2_EXTERNAL_COMM_OR_WRITE',
  scheduleemail: 'T2_EXTERNAL_COMM_OR_WRITE',
  controllock: 'T2_EXTERNAL_COMM_OR_WRITE',
  triggerwebhook: 'T2_EXTERNAL_COMM_OR_WRITE',
  posttotwitter: 'T2_EXTERNAL_COMM_OR_WRITE',
  posttolinkedin: 'T2_EXTERNAL_COMM_OR_WRITE',
  errand_call: 'T2_EXTERNAL_COMM_OR_WRITE',
  errand_text: 'T2_EXTERNAL_COMM_OR_WRITE',
  // T3 irreversible or financial actions
  purchase: 'T3_IRREVERSIBLE_OR_FINANCIAL',
  send_payment: 'T3_IRREVERSIBLE_OR_FINANCIAL',
  transfer_money: 'T3_IRREVERSIBLE_OR_FINANCIAL',
  pay_bill: 'T3_IRREVERSIBLE_OR_FINANCIAL',
  instacart_order: 'T3_IRREVERSIBLE_OR_FINANCIAL',
  doordash_order: 'T3_IRREVERSIBLE_OR_FINANCIAL',
  uber_ride: 'T3_IRREVERSIBLE_OR_FINANCIAL',
  lyft_ride: 'T3_IRREVERSIBLE_OR_FINANCIAL',
  amazon_order: 'T3_IRREVERSIBLE_OR_FINANCIAL',
  delete_account: 'T3_IRREVERSIBLE_OR_FINANCIAL',
  erase_user_data: 'T3_IRREVERSIBLE_OR_FINANCIAL',
  wire_transfer: 'T3_IRREVERSIBLE_OR_FINANCIAL',
};

const T3_KIND_PATTERN =
  /(?:pay|payment|purchase|transfer|wire|charge|checkout|order|refund|delete_account|erase|money|financial|bill)/i;

function maxTier(a: ActionTier, b: ActionTier): ActionTier {
  return TIER_ORDER[a] >= TIER_ORDER[b] ? a : b;
}

export function getTierPolicy(tier: ActionTier): TierPolicy {
  return TIER_POLICIES[tier];
}

export function classifyActionTier(
  kind: string,
  channel: ActionChannel,
  requestedTier?: ActionTier
): ActionTier {
  const normalizedKind = kind.trim().toLowerCase();
  const channelFloor = CHANNEL_BASE_TIER[channel] ?? 'T2_EXTERNAL_COMM_OR_WRITE';
  let computed: ActionTier;

  if (Object.hasOwn(EXACT_KIND_TIER, normalizedKind)) {
    computed = maxTier(EXACT_KIND_TIER[normalizedKind], channelFloor);
  } else if (T3_KIND_PATTERN.test(normalizedKind)) {
    computed = 'T3_IRREVERSIBLE_OR_FINANCIAL';
  } else if (channel === 'read' && /^(?:read|get|list|lookup|search|fetch)_/.test(normalizedKind)) {
    computed = 'T0_READ_ONLY';
  } else {
    // Unknown kinds fail closed: never below T2 on non-local channels, and never below channel floor.
    computed = maxTier(
      channelFloor,
      channel === 'local' || channel === 'reminder'
        ? 'T1_REVERSIBLE_LOCAL'
        : 'T2_EXTERNAL_COMM_OR_WRITE'
    );
  }

  return requestedTier ? maxTier(computed, requestedTier) : computed;
}
