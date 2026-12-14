/**
 * #4589 (privacy): the names a caller spoke, their own and the family member who referred
 * them, reach a log line as a length, never as the name. A caller who rings an unknown number
 * and says "I'm Quillon, Odalys sent me" has given those names to the call, not to the logs.
 *
 * Before the fix, sponsor-notifications.ts logged `callerName` and `sponsorName` on seven
 * lines, registerFamilyCaller (conversation-tools.ts) on two, and the phone voice enrollment
 * tool (phone-enrollment-tool.ts) on one.
 *
 * Each row runs the REAL function with the logger faked to record every call (arguments and
 * message, as JSON), then asserts that none of the spoken words is in what was logged and that
 * the line ran (its message is there, with the name's length). All data is fictional.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const logged = vi.hoisted(() => [] as string[]);
vi.mock('../../../utils/safe-logger.js', async (orig) => {
  const line = (...args: unknown[]): void => void logged.push(JSON.stringify(args));
  const logger: Record<string, unknown> = {
    debug: line,
    info: line,
    warn: line,
    error: line,
    trace: line,
    fatal: line,
  };
  logger.child = () => logger;
  return {
    ...(await orig<Record<string, unknown>>()),
    getLogger: () => logger,
    createLogger: () => logger,
  };
});

const store = vi.hoisted(() => ({ fail: false }));
const SPONSOR_PROFILE = { id: 'sponsor-1', name: 'Odalys Branwick' };
vi.mock('../../../memory/profile-store.js', () => ({
  getProfileStore: async () => ({
    listProfiles: async () => {
      if (store.fail) throw new Error('store down');
      return [SPONSOR_PROFILE];
    },
  }),
  isAgentProfilePersistenceOn: () => false,
}));
vi.mock('../../push-notifications.js', () => ({
  getPushNotificationsService: () => ({ sendNotification: async () => true }),
}));
vi.mock('../sponsored-identity.js', () => ({
  approveSelfRegisteredIdentity: async () => ({ id: 'identity-1', status: 'active' }),
  createSelfRegisteredIdentity: async () => ({ id: 'identity-1' }),
  startPhoneVoiceEnrollment: async () => ({ success: true, prompts: ['say this', 'then this'] }),
}));
vi.mock('../../../intelligence/context-builders/external/inbound-call-context.js', () => ({
  getInboundCallContext: () => ({ callerPhone: '+15551230000' }),
}));

import { createConversationTools } from '../../../tools/domains/conversation/conversation-tools.js';
import { getToolDefinitions } from '../../../tools/domains/voice-enrollment/phone-enrollment-tool.js';
import {
  addPendingApproval,
  approvePendingApproval,
  findUsersByName,
  notifyPotentialSponsors,
  rejectPendingApproval,
  updateApprovalStatus,
} from '../sponsor-notifications.js';

const CALLER = 'Quillon Vexley'; // 14 characters
const SPONSOR = 'Odalys Branwick'; // 15 characters
const WORDS = ['quillon', 'vexley', 'odalys', 'branwick'];

/** Everything logged since the last reset, lower-cased. */
const everything = (): string => logged.join('\n').toLowerCase();

function expectNoSpokenWords(): void {
  const text = everything();
  for (const word of WORDS) expect(text, `"${word}" reached a log line`).not.toContain(word);
}

let seq = 0;
function approval(): Parameters<typeof addPendingApproval>[1] {
  const now = new Date();
  return {
    id: `approval-${++seq}`,
    identityId: 'identity-1',
    callerName: CALLER,
    callerPhone: '+15551230000',
    mentionedSponsorName: SPONSOR,
    callTimestamp: now,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
}

beforeEach(() => {
  logged.length = 0;
  store.fail = false;
});

describe('sponsor notifications log lengths, not the names a caller spoke', () => {
  it('addPendingApproval: the pending line carries the caller name length', async () => {
    await addPendingApproval('sponsor-1', approval());
    expect(everything()).toContain('added pending approval');
    expect(everything()).toContain('"callernamelength":14');
    expectNoSpokenWords();
  });

  it('updateApprovalStatus: the status line carries the caller name length', async () => {
    const a = approval();
    await addPendingApproval('sponsor-1', a);
    logged.length = 0;
    expect(updateApprovalStatus(a.id, 'approved')).toBe(true);
    expect(everything()).toContain('pending approval approved');
    expect(everything()).toContain('"callernamelength":14');
    expectNoSpokenWords();
  });

  it('findUsersByName: the search lines carry the sponsor name length, on success and on error', async () => {
    await findUsersByName(SPONSOR);
    expect(everything()).toContain('found potential sponsors by name');
    expect(everything()).toContain('"sponsornamelength":15');
    logged.length = 0;
    store.fail = true;
    // the store throws inside the search: the warn line runs and names no one
    await findUsersByName(SPONSOR);
    expect(everything()).toContain('error searching for sponsors by name');
    expect(everything()).toContain('"sponsornamelength":15');
    expectNoSpokenWords();
  });

  it('notifyPotentialSponsors: no match, then a match, log lengths only', async () => {
    await notifyPotentialSponsors('Nobody Matches', 'identity-2', { name: CALLER, phone: '+1555' });
    expect(everything()).toContain('no potential sponsors found');
    expect(everything()).toContain('"callernamelength":14');
    expectNoSpokenWords();
    logged.length = 0;

    const result = await notifyPotentialSponsors(SPONSOR, 'identity-3', {
      name: CALLER,
      phone: '+15551230000',
      relationship: 'friend',
    });
    expect(result.notifiedCount).toBe(1);
    expect(everything()).toContain('sending notification to potential sponsor');
    expect(everything()).toContain('notified 1 potential sponsor');
    expect(everything()).toContain('"sponsornamelength":15');
    expectNoSpokenWords();
  });

  it('approvePendingApproval and rejectPendingApproval: the outcome lines carry lengths', async () => {
    const yes = approval();
    const no = approval();
    await addPendingApproval('sponsor-1', yes);
    await addPendingApproval('sponsor-1', no);
    logged.length = 0;
    expect((await approvePendingApproval(yes.id, 'sponsor-1')).success).toBe(true);
    expect(everything()).toContain('family member activated');
    expect((await rejectPendingApproval(no.id, 'sponsor-1')).success).toBe(true);
    expect(everything()).toContain('pending approval rejected');
    expect(everything()).toContain('"callernamelength":14');
    expectNoSpokenWords();
  });
});

describe('the family caller and voice enrollment tools log lengths too', () => {
  it('registerFamilyCaller: the registering line and the notified line carry lengths', async () => {
    const { registerFamilyCaller } = createConversationTools() as unknown as {
      registerFamilyCaller: {
        execute: (a: object, o: { ctx: object }) => Promise<unknown>;
      };
    };
    const ctx = { userData: { services: { sessionId: 'session-4589' } } };
    await registerFamilyCaller.execute(
      { callerName: CALLER, sponsorName: SPONSOR, relationship: 'friend' },
      { ctx }
    );
    expect(everything()).toContain('registering family caller');
    expect(everything()).toContain('"callerlen":14');
    expect(everything()).toContain('"sponsorlen":15');
    expect(everything()).toContain('family caller registered and sponsors notified');
    expectNoSpokenWords();
  });

  it('startPhoneVoiceEnrollment: the started line carries the caller name length', async () => {
    const start = getToolDefinitions().find((d) => d.id === 'startPhoneVoiceEnrollment');
    const tool = start?.create({} as never) as unknown as {
      execute: (a: object) => Promise<{ success: boolean }>;
    };
    const result = await tool.execute({ callerName: CALLER, identityId: 'identity-1' });
    expect(result.success).toBe(true);
    expect(everything()).toContain('started phone voice enrollment');
    expect(everything()).toContain('"callernamelength":14');
    expectNoSpokenWords();
  });
});
