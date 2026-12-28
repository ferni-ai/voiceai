/**
 * inviteParticipant rings someone into the live call once GROUP_CALL is on (issue #3979), so it
 * waits for the owner's spoken yes to a read-back of the name and number. That holds on the model
 * path (ToolRegistry.register applies the outbound gate) and on the semantic-router path, whose
 * bridge runs the same registered tool. With GROUP_CALL off nothing can dial: no read-back, and
 * both paths say nothing was dialed. Numbers are fictional (555-01xx).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('livekit-server-sdk', () => ({
  SipClient: class {},
  RoomServiceClient: class {},
  AgentDispatchClient: class {},
}));
vi.mock('../../../../services/global-services.js', () => ({ getGlobalServicesSync: () => null }));

import { toolRegistry } from '../../../registry/index.js';
import { OUTBOUND_TOOLS, THIRD_PARTY_TOOLS } from '../../../registry/outbound-gate.js';
import type { ToolContext } from '../../../registry/types.js';
import { executeDomainTool } from '../../../semantic-router/domain-bridge/index.js';
import { outreachConfirmListeners } from '../../communication/outreach/outreach-confirm.js';
import { getToolDefinitions as crisisDefinitions } from '../../crisis/index.js';
import { definitions } from '../index.js';

const ROSA = { phoneNumber: '555-555-0142', name: 'Rosa' };
const NOT_DIALED = "Nothing was dialed: I can't add Rosa to this call by phone yet.";
const NO_LIVE_YES = 'Nothing was sent: I can only send this after the caller says yes on a call.';

/** The model path: the registered tool run the way the live agent runs it, with a session. */
async function spoken(args: Record<string, unknown>): Promise<string> {
  const ctx: ToolContext = { userId: 'user-1', agentId: 'ferni', agentDisplayName: 'Ferni' };
  const session = { agentState: 'listening' };
  const listeners = outreachConfirmListeners(session);
  const def = toolRegistry.get('inviteParticipant');
  if (!def) throw new Error('inviteParticipant is not registered');
  const tool = def.create(ctx);
  const out = await tool.execute(args, { ctx: { session }, toolCallId: 'c1' });
  listeners.onToolsExecuted({ functionCalls: [{ callId: 'c1' }] });
  return String(out);
}

/** The semantic-router path: the bridge looks the tool up in the registry and runs it. */
async function routed(args: Record<string, unknown>): Promise<string | undefined> {
  const out = await executeDomainTool('inviteParticipant', args, {
    userId: 'user-1',
    sessionId: 'session-invite-1',
    personaId: 'ferni',
    conversationHistory: [],
    services: null,
  });
  return out.naturalResponse;
}

beforeEach(() => {
  vi.stubEnv('OUTBOUND_CONFIRM', '');
  toolRegistry.clear();
  toolRegistry.registerAll(definitions);
});
afterEach(() => {
  toolRegistry.clear();
  vi.unstubAllEnvs();
});

describe('inviteParticipant waits for the owner before it rings anyone', () => {
  it('GROUP_CALL on, model path: reads back the name and the number, and runs nothing yet', async () => {
    vi.stubEnv('GROUP_CALL', 'on');
    const reply = await spoken(ROSA);
    expect(reply).toContain('NOT SENT YET');
    expect(reply).toContain('a call to Rosa at 555-555-0142, to add them to this call');
    expect(reply).not.toContain('Nothing was dialed');
  });

  it('GROUP_CALL on, router path: a routed invite needs the yes on the call and runs nothing', async () => {
    vi.stubEnv('GROUP_CALL', 'on');
    expect(await routed(ROSA)).toBe(NO_LIVE_YES);
  });

  it('GROUP_CALL off: no read-back on either path, and both say nothing was dialed', async () => {
    vi.stubEnv('GROUP_CALL', 'off');
    expect(await spoken(ROSA)).toBe(NOT_DIALED);
    expect(await routed(ROSA)).toBe(NOT_DIALED);
  });

  it('the crisis tools stay outside the outbound gate', async () => {
    const crisis = await crisisDefinitions();
    expect(crisis.length).toBeGreaterThan(0);
    for (const def of crisis) {
      expect(Object.hasOwn(OUTBOUND_TOOLS, def.id), def.id).toBe(false);
      expect(THIRD_PARTY_TOOLS.has(def.id), def.id).toBe(false);
    }
  });
});
