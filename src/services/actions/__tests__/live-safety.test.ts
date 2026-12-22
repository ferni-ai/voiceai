/**
 * The action gate's safety state, filled from live readers (live-safety.ts): each hold a
 * reader finds raises its field, a reader that can't answer holds, and crisis help is
 * never behind the gate. The readers' sources are faked here; the resolver is real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fakes = vi.hoisted(() => ({
  crisisRiskThisCall: vi.fn(),
  hadCrisisWithin: vi.fn(),
  minorHeld: vi.fn(),
  backgroundHeld: vi.fn(),
  userDoc: vi.fn(),
  warn: vi.fn(),
}));

vi.mock('../../safety/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../safety/index.js')>()),
  crisisRiskThisCall: fakes.crisisRiskThisCall,
}));
vi.mock('../../human-transfer/crisis-signals.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../human-transfer/crisis-signals.js')>()),
  hadCrisisWithin: fakes.hadCrisisWithin,
}));
vi.mock('../../../utils/minor-care.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/minor-care.js')>()),
  minorHeld: fakes.minorHeld,
}));
vi.mock('../../../utils/minor-care-background-hold.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/minor-care-background-hold.js')>()),
  backgroundHeld: fakes.backgroundHeld,
}));
vi.mock('../../../utils/shared-firestore.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/shared-firestore.js')>()),
  sharedFirestore: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({ get: async () => fakes.userDoc(name, id) }),
    }),
  }),
}));
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  return {
    ...real,
    createLogger: (opts: Parameters<typeof real.createLogger>[0]) => {
      const logger = real.createLogger(opts);
      return opts?.module === 'live-safety' ? { ...logger, warn: fakes.warn } : logger;
    },
  };
});

import { getToolDefinitions as crisisTools } from '../../../tools/domains/crisis/index.js';
import { getToolDefinitions as humanTransferTools } from '../../../tools/domains/human-transfer/index.js';
import { OUTBOUND_TOOLS, outboundDispatchRefusal } from '../../../tools/registry/outbound-gate.js';
import { CRISIS_QUIET_DAYS } from '../../human-transfer/crisis-signals.js';
import {
  bridgeActionEngineConfirm,
  bridgeConfirmedOutboundExecution,
  bridgeOutboundToolCheck,
  bridgeTrustLevelCheck,
} from '../action-gate-bridge.js';
import { liveSafetyState } from '../live-safety.js';

const OWNER = { speakerVerified: true, actorKind: 'owner' } as const;
const CRISIS_REFUSAL =
  'Nothing was sent: outbound actions are paused while we focus on your safety.';

const userRecord = (data: Record<string, unknown>) => ({ exists: true, data: () => data });

// No reader finds a hold; each row raises the one it is about.
beforeEach(() => {
  fakes.crisisRiskThisCall.mockReturnValue(false);
  fakes.hadCrisisWithin.mockResolvedValue(false);
  fakes.minorHeld.mockReturnValue(false);
  fakes.backgroundHeld.mockResolvedValue(false);
  fakes.userDoc.mockResolvedValue(userRecord({}));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe('on a live call, the holds on that call are added to the account holds', () => {
  it("the call's crisis read raises activeCrisis, for that call only", async () => {
    fakes.crisisRiskThisCall.mockImplementation((id: string) => id === 'call-crisis');
    const held = await liveSafetyState('user-1', 'call-crisis', OWNER);
    expect(held).toEqual({ ...OWNER, activeCrisis: true, minorHeld: false, erasing: false });
    expect((await liveSafetyState('user-1', 'call-calm', OWNER)).activeCrisis).toBe(false);
  });

  it("the call's minor hold raises minorHeld, for that call only", async () => {
    fakes.minorHeld.mockImplementation((id: string) => id === 'call-minor');
    expect((await liveSafetyState('user-1', 'call-minor', OWNER)).minorHeld).toBe(true);
    expect((await liveSafetyState('user-1', 'call-calm', OWNER)).minorHeld).toBe(false);
  });

  it('a crisis signal in the lookback holds a call with no crisis read of its own', async () => {
    fakes.hadCrisisWithin.mockResolvedValue(true);
    expect((await liveSafetyState('user-1', 'call-fresh', OWNER)).activeCrisis).toBe(true);
  });

  it('the background minor hold holds a call with no minor hold of its own', async () => {
    fakes.backgroundHeld.mockResolvedValue(true);
    expect((await liveSafetyState('user-1', 'call-fresh', OWNER)).minorHeld).toBe(true);
  });
});

describe('with no call, the holds come from the account', () => {
  it('a crisis signal in the lookback raises activeCrisis', async () => {
    fakes.crisisRiskThisCall.mockReturnValue(true);
    fakes.hadCrisisWithin.mockImplementation(async (_db, uid: string) => uid === 'user-crisis');
    expect((await liveSafetyState('user-crisis', undefined, OWNER)).activeCrisis).toBe(true);
    expect((await liveSafetyState('user-calm', undefined, OWNER)).activeCrisis).toBe(false);
  });

  it('the background minor hold raises minorHeld', async () => {
    fakes.minorHeld.mockReturnValue(true);
    fakes.backgroundHeld.mockImplementation(async (uid: string) => uid === 'user-minor');
    expect((await liveSafetyState('user-minor', undefined, OWNER)).minorHeld).toBe(true);
    expect((await liveSafetyState('user-calm', undefined, OWNER)).minorHeld).toBe(false);
  });

  it('a blank session id counts as no call: no call reader is asked about it', async () => {
    fakes.hadCrisisWithin.mockResolvedValue(true);
    expect((await liveSafetyState('user-1', '  ', OWNER)).activeCrisis).toBe(true);
    expect(fakes.crisisRiskThisCall).not.toHaveBeenCalled();
    expect(fakes.minorHeld).not.toHaveBeenCalled();
  });

  it('actions with no call look back CRISIS_QUIET_DAYS = 14 days (owner call)', async () => {
    expect(CRISIS_QUIET_DAYS).toBe(14);
    await liveSafetyState('user-1', undefined, OWNER);
    expect(fakes.hadCrisisWithin).toHaveBeenCalledWith(expect.anything(), 'user-1', 14);
  });
});

describe("the erasure mark, read from the account's user record", () => {
  it('raises erasing, with or without a call', async () => {
    fakes.userDoc.mockImplementation(async (name: string, id: string) =>
      userRecord({ erasing: name === 'bogle_users' && id === 'user-erasing' })
    );
    expect((await liveSafetyState('user-erasing', 'call-1', OWNER)).erasing).toBe(true);
    expect((await liveSafetyState('user-erasing', undefined, OWNER)).erasing).toBe(true);
    expect((await liveSafetyState('user-calm', 'call-1', OWNER)).erasing).toBe(false);
  });

  it('a record with no mark does not', async () => {
    expect((await liveSafetyState('user-1', 'call-1', OWNER)).erasing).toBe(false);
  });

  it('a missing record counts as erasing (isErasedOrErasing)', async () => {
    fakes.userDoc.mockResolvedValue({ exists: false, data: (): unknown => undefined });
    expect((await liveSafetyState('user-1', 'call-1', OWNER)).erasing).toBe(true);
  });
});

describe('holds are only ever added', () => {
  it('a hold the caller already knows of is kept when the readers find none', async () => {
    const claimed = { ...OWNER, activeCrisis: true, minorHeld: true, erasing: true };
    expect(await liveSafetyState('user-1', 'call-1', claimed)).toEqual(claimed);
  });

  it('with no claim, the speaker is unverified, never the owner', async () => {
    const state = await liveSafetyState('user-1', 'call-1');
    expect(state.speakerVerified).toBe(false);
    expect(state.actorKind).toBe('unverified');
  });
});

describe('a reader that cannot answer holds the action', () => {
  it('a throw holds, and is logged once per reader with nothing about the user', async () => {
    vi.resetModules(); // a fresh module, so no reader has warned yet
    const fresh = (await import('../live-safety.js')).liveSafetyState;
    const boom = (key: string): never => {
      throw new Error(`lookup failed for ${key}`);
    };
    fakes.crisisRiskThisCall.mockImplementation(boom);
    fakes.minorHeld.mockImplementation(boom);
    fakes.userDoc.mockRejectedValue(new Error('lookup failed for user-secret-9'));
    const first = await fresh('user-secret-9', 'call-secret-9', OWNER);
    const again = await fresh('user-secret-9', 'call-secret-9', OWNER);
    for (const state of [first, again]) {
      expect(state).toMatchObject({ activeCrisis: true, minorHeld: true, erasing: true });
    }
    expect(fakes.warn).toHaveBeenCalledTimes(3);
    const logged = JSON.stringify(fakes.warn.mock.calls);
    expect(logged).not.toContain('secret-9');
    expect(logged).toContain('crisisOnCall');
  });

  it('an answer other than false holds', async () => {
    fakes.hadCrisisWithin.mockResolvedValue(undefined);
    fakes.backgroundHeld.mockRejectedValue(new Error('down'));
    const state = await liveSafetyState('user-1', undefined, OWNER);
    expect(state.activeCrisis).toBe(true);
    expect(state.minorHeld).toBe(true);
  });
});

describe('every action gate entry point reads the live holds (UNIFIED_ACTION_GATE=on)', () => {
  const env = { UNIFIED_ACTION_GATE: 'on' };
  // The caller claims no hold at all; only the live readers can find one.
  const NO_HOLDS = { ...OWNER, activeCrisis: false, minorHeld: false, erasing: false };
  const send = { toolId: 'callOnBehalf', args: {}, confirmed: true, env };
  const never = vi.fn(async () => 'sent');

  it("a crisis read on the call refuses the call's outbound tools", async () => {
    fakes.crisisRiskThisCall.mockImplementation((id: string) => id === 'call-crisis');
    const base = { ...send, userId: 'user-1', sessionId: 'call-crisis', safety: NO_HOLDS };
    expect((await bridgeOutboundToolCheck(base)).reasonCode).toBe('BLOCKED_ACTIVE_CRISIS');
    const ran = await bridgeConfirmedOutboundExecution(base, never);
    expect(ran).toMatchObject({ executed: false, reasonCode: 'BLOCKED_ACTIVE_CRISIS' });
    expect(never).not.toHaveBeenCalled();
  });

  it('a crisis signal in the lookback refuses a fresh call, the action engine and the API', async () => {
    fakes.hadCrisisWithin.mockResolvedValue(true);
    const base = { ...send, userId: 'user-1', sessionId: 'call-fresh', safety: NO_HOLDS };
    const ran = await bridgeConfirmedOutboundExecution(base, never);
    expect(ran.reasonCode).toBe('BLOCKED_ACTIVE_CRISIS');
    const payload = { to: 'someone@example.invalid' };
    const engine = { actionId: 'a1', userId: 'user-1', actionType: 'send_email', env };
    const confirmed = await bridgeActionEngineConfirm({ ...engine, originalPayload: payload });
    expect(confirmed).toMatchObject({ allowed: false, reasonCode: 'BLOCKED_ACTIVE_CRISIS' });
    const trust = await bridgeTrustLevelCheck({ ...engine, payload });
    expect(trust).toMatchObject({ blocked: true, reasonCode: 'BLOCKED_ACTIVE_CRISIS' });
    expect(never).not.toHaveBeenCalled();
  });

  it('the background minor hold refuses an action on a call', async () => {
    fakes.backgroundHeld.mockResolvedValue(true);
    const base = { ...send, userId: 'user-1', sessionId: 'call-fresh', safety: NO_HOLDS };
    const ran = await bridgeConfirmedOutboundExecution(base, never);
    expect(ran.reasonCode).toBe('BLOCKED_MINOR_HELD');
    expect(never).not.toHaveBeenCalled();
  });

  it('a crisis the caller already knows of refuses, though no reader finds one', async () => {
    const claimed = { ...NO_HOLDS, activeCrisis: true };
    const base = { ...send, userId: 'user-1', sessionId: 'call-calm', safety: claimed };
    const ran = await bridgeConfirmedOutboundExecution(base, never);
    expect(ran.reasonCode).toBe('BLOCKED_ACTIVE_CRISIS');
    expect(never).not.toHaveBeenCalled();
  });

  it('with no hold anywhere, the same confirmed call runs', async () => {
    const base = { ...send, userId: 'user-1', sessionId: 'call-calm', safety: NO_HOLDS };
    const ran = await bridgeConfirmedOutboundExecution(base, never);
    expect(ran).toMatchObject({ executed: true, value: 'sent' });
  });
});

describe('crisis help is never behind the action gate (UNIFIED_ACTION_GATE=on)', () => {
  const CRISIS_HELP = [
    'provideCrisisResources',
    'quickCrisisResources',
    'evaluateHumanTransfer',
    'connectToHumanExpert',
    'createSafetyPlan',
    'findSafeResources',
    'guideGroundingExercise',
    'deEscalateAnxiety',
  ];

  beforeEach(() => {
    vi.stubEnv('UNIFIED_ACTION_GATE', 'on');
    fakes.hadCrisisWithin.mockResolvedValue(true);
  });

  it('the 8 crisis tools run during a crisis hold', async () => {
    // Every gated set is checked here: with the gate on, outboundDispatchRefusal refuses
    // any name in OUTBOUND_TOOLS, ACTION_GATE_EXTRA_TOOLS or DISPATCH_OUTBOUND.
    const defs = [...(await crisisTools()), ...(await humanTransferTools())];
    const ids = defs.map((d) => d.id).filter((id) => CRISIS_HELP.includes(id));
    expect(ids.sort()).toEqual([...CRISIS_HELP].sort());
    const refusals = await Promise.all(
      CRISIS_HELP.map(async (id) => outboundDispatchRefusal(id, 'user-1'))
    );
    CRISIS_HELP.forEach((id, i) => {
      expect(Object.hasOwn(OUTBOUND_TOOLS, id), id).toBe(false);
      expect(refusals[i], id).toBeNull();
    });
  });

  it('while a call to a third party in the same hold is refused', async () => {
    expect(await outboundDispatchRefusal('callOnBehalf', 'user-1')).toBe(CRISIS_REFUSAL);
  });
});
