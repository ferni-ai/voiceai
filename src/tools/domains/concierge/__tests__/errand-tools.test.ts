/**
 * ERRANDS from a call: the concierge booking tools start an errand while the
 * flag is on (and only then), the start never claims a call, and answerErrand
 * keeps a yes as the owner's spoken yes only from the verified owner.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applySignal, memoryStore } from '../../../../services/errands/__tests__/memory-store.js';
import type { DiscoveredBusiness } from '../../../../services/concierge/types.js';

const h = vi.hoisted(() => ({
  store: null as ReturnType<typeof memoryStore> | null,
  found: [] as DiscoveredBusiness[],
  ownerKnown: vi.fn(() => true),
  placeCall: vi.fn(),
  lookupLine: vi.fn(
    async (_phone: string): Promise<'landline' | 'mobile' | 'voip' | 'unknown'> => 'landline'
  ),
}));

vi.mock('../../../../services/concierge/index.js', () => ({
  discoverBusinesses: vi.fn(async () => h.found),
  registerNotifier: vi.fn(async () => undefined),
}));
vi.mock('../../../../services/concierge/outreach/live-call-bridge.js', () => ({
  placeConciergeBusinessCall: h.placeCall,
}));
vi.mock('../../communication/outreach/outreach-confirm.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ownerKnown: h.ownerKnown,
}));

import {
  errandAnswerConfirm,
  errandToolDefinitions,
  registerErrandPorts,
} from '../errand-tools.js';
import { definitions } from '../index.js';
import { OUTBOUND_TOOLS } from '../../../registry/outbound-gate.js';

type Runnable = { execute: (args: unknown, opts?: unknown) => Promise<unknown> };
const CTX = { userId: 'user_1', agentId: 'ferni', agentDisplayName: 'Ferni' };
const OPTS = { ctx: { session: {}, userData: {} } };

const biz = (n: number, name: string, phone?: string): DiscoveredBusiness => ({
  placeId: `place_${n}`,
  name,
  address: `${n} Main St`,
  ...(phone ? { phone } : {}),
  rating: 4.8,
  types: ['dentist'],
  location: { lat: 0, lng: 0 },
});

function tool(id: string): Runnable {
  const def =
    definitions.find((d) => d.id === id) ?? errandToolDefinitions().find((d) => d.id === id);
  if (!def) throw new Error(`no ${id}`);
  return def.create(CTX) as unknown as Runnable;
}

const book = (): Promise<unknown> =>
  tool('scheduleHealthcareAppointment').execute({ providerType: 'dentist', location: 'Tampa' });

beforeEach(() => {
  // Tuesday 10:00 in New York, inside the default business hours.
  vi.useFakeTimers({ now: new Date('2026-10-20T14:00:00.000Z'), toFake: ['Date'] });
  h.store = memoryStore();
  registerErrandPorts({ store: () => h.store, lookupLine: h.lookupLine });
  h.found = [biz(1, 'Bright Smiles', '(555) 010-0101'), biz(2, 'No Phone Dental')];
  h.ownerKnown.mockReturnValue(true);
  h.lookupLine.mockResolvedValue('landline');
  vi.stubEnv('ERRANDS', 'on');
  vi.stubEnv('CONCIERGE_LIVE_CALLS', 'on');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('a concierge booking ask with ERRANDS on', () => {
  it('starts an errand with the places found, calls nobody and says so', async () => {
    const said = await book();

    expect(h.placeCall).not.toHaveBeenCalled();
    const [errand] = h.store?.rows.values() ?? [];
    expect(errand?.kind).toBe('appointment');
    // The place without a number is dropped; the one kept is dialled in E.164.
    expect(errand?.candidates.map((c) => [c.name, c.phone, c.why])).toEqual([
      ['Bright Smiles', '+15550100101', 'rated 4.8, 1 Main St'],
    ]);
    expect(said).toContain("I found 1 place to try: Bright Smiles. I haven't called anyone yet.");
  });

  it('looks the lines up on the call, so the owner is asked before it ends', async () => {
    const said = await book();

    expect(h.lookupLine).toHaveBeenCalledWith('+15550100101');
    expect(said).toContain('Ask them if they want you to call Bright Smiles.');
    expect(h.store?.rows.get('err_1')?.pending?.action).toEqual({
      verb: 'call',
      placeIds: ['place_1'],
    });
  });

  it('offers a text for a mobile line, and leaves a failed lookup to the worker', async () => {
    h.lookupLine.mockResolvedValue('mobile');
    expect(await book()).toContain('want you to text Bright Smiles, because');

    h.store = memoryStore();
    h.lookupLine.mockRejectedValue(new Error('down'));
    expect(await book()).toContain("I'm checking which of them take calls first");
    expect(h.store.rows.get('err_1')?.candidates[0]?.status).toBe('lookup');
  });

  it('says it found nothing when no place has a number', async () => {
    h.found = [biz(2, 'No Phone Dental')];
    expect(await book()).toContain("I couldn't find a place to try for that");
  });

  it('says it cannot when the errand store is unreachable or not registered', async () => {
    h.store = null;
    expect(await book()).toContain("I haven't started anything or called anyone");
    registerErrandPorts(null);
    expect(await tool('answerErrand').execute({ answer: 'yes' }, OPTS)).toContain(
      "I haven't started anything or called anyone"
    );
  });

  it('with ERRANDS off, keeps the old path and starts no errand', async () => {
    vi.stubEnv('ERRANDS', 'off');
    vi.stubEnv('CONCIERGE_LIVE_CALLS', 'off');

    expect(await book()).toContain("I can't call businesses for you yet");
    expect(h.store?.rows.size).toBe(0);
    expect(errandToolDefinitions()).toEqual([]);
  });
});

/** Starts an errand and makes its one place a landline, so it asks to call it. */
async function asking(): Promise<void> {
  await book();
  if (!h.store) throw new Error('no store');
  const signal = { type: 'line_type_found', placeId: 'place_1', lineType: 'landline' } as const;
  await applySignal(h.store, 'err_1', signal, new Date());
}

describe('answerErrand', () => {
  it('is an outbound tool: its yes goes through the spoken read-back', () => {
    expect(OUTBOUND_TOOLS.answerErrand).toBe(errandAnswerConfirm);
  });

  it('reads back the open question and pins its errand before a yes counts', async () => {
    await asking();
    expect(errandAnswerConfirm.applies?.({ answer: 'yes' })).toBe(true);
    expect(errandAnswerConfirm.applies?.({ answer: 'no' })).toBe(false);

    const plan = vi.fn();
    const prepared = await errandAnswerConfirm.prepare({ answer: 'yes' }, 'user_1', plan);

    expect(prepared).toEqual({
      args: { answer: 'yes', errandId: 'err_1', questionId: 'err_1:ask:call:place_1:1' },
      readBack: 'call Bright Smiles',
    });
  });

  it("keeps the verified owner's yes as a spoken yes and queues the call", async () => {
    await asking();
    const prepared = await errandAnswerConfirm.prepare({ answer: 'yes' }, 'user_1', vi.fn());
    if (typeof prepared === 'string') throw new Error(prepared);
    const said = await tool('answerErrand').execute(prepared.args, OPTS);

    expect(said).toBe("Okay. I'll take it from here and let you know how it goes.");
    const errand = h.store?.rows.get('err_1');
    expect(errand?.approvals[0]?.confirmedBy?.method).toBe('spoken_yes');
    expect(h.store?.queued.some((f) => f.kind === 'call')).toBe(true);
  });

  it('changes nothing for a speaker who is not the verified owner', async () => {
    await asking();
    h.ownerKnown.mockReturnValue(false);
    const before = h.store?.rows.get('err_1');

    for (const answer of ['yes', 'no', 'cancel']) {
      const said = await tool('answerErrand').execute(
        { answer, questionId: before?.pending?.id },
        OPTS
      );
      expect(said).toContain("I haven't changed anything");
    }
    expect(h.store?.rows.get('err_1')).toBe(before);
  });

  it('does nothing on a yes to a question that changed after its read-back', async () => {
    await asking();
    const prepared = await errandAnswerConfirm.prepare({ answer: 'yes' }, 'user_1', vi.fn());
    if (typeof prepared === 'string') throw new Error(prepared);
    // Before the yes lands, the open question moves on to another one.
    const e = h.store?.rows.get('err_1');
    if (!e?.pending || !h.store) throw new Error('no question');
    const moved = {
      ...e.pending,
      id: 'err_1:ask:release:place_1:2',
      action: { verb: 'release' as const, placeIds: ['place_1'] },
    };
    h.store.rows.set('err_1', { ...e, pending: moved });

    const said = await tool('answerErrand').execute(prepared.args, OPTS);

    expect(said).toContain("That changed before I could act on it, so I haven't done anything.");
    expect(said).toContain('ask to release the booking at Bright Smiles');
    expect(h.store.rows.get('err_1')?.approvals).toEqual([]);
    // A yes that no read-back pinned is refused the same way.
    expect(await tool('answerErrand').execute({ answer: 'yes' }, OPTS)).toContain('That changed');
  });

  it('stops the errand on a cancel, with or without an open question', async () => {
    await book();
    expect(await tool('answerErrand').execute({ answer: 'cancel' }, OPTS)).toBe(
      "Okay, I've stopped that errand. I won't call anyone about it."
    );
    expect(h.store?.rows.get('err_1')?.state).toBe('cancelled');
    expect(await tool('answerErrand').execute({ answer: 'cancel' }, OPTS)).toBe(
      "There's no errand I'm running for you right now."
    );
  });

  it('says nothing is waiting when there is no open question', async () => {
    h.lookupLine.mockRejectedValue(new Error('down'));
    await book();
    expect(await tool('answerErrand').execute({ answer: 'yes' }, OPTS)).toBe(
      "There's nothing I'm waiting on you to answer about an errand."
    );
    expect(await errandAnswerConfirm.prepare({ answer: 'yes' }, 'user_1', vi.fn())).toBe(
      "There's nothing I'm waiting on you to answer about an errand."
    );
  });
});
