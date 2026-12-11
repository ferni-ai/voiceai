/**
 * Crisis turns never carry the ledger note with LEDGER_RECALL_BY_PERSONA on. The flag changes
 * which of Ferni's own told facts recall reads, so with it on what he told goes in the self note
 * (told-placement.ts): not built on a crisis signal on the caller's words or the call, and taken
 * out of every crisis-guided or risk-noted request, whatever CRISIS_NO_MEMORY_RECALL says. An
 * ordinary turn still gets it. Off, the ledger note stays in the general note, as on main.
 *
 * The real recall hook over the real Firestore ledger store, reading a fake persona_told; the
 * real sendRecall, a real chat context and the real gatedReply. Invented caller: Sam, whose
 * dog is Biscuit; Ferni's told facts are placeholders.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../utils/firestore-utils.js', async () => {
  const { personaToldFake } = await import('./persona-told-fake.js');
  return { getFirestoreDb: () => personaToldFake.db };
});

import { createMemoryRecall, type MemoryRecall } from '../../multi-agent/memory-recall-hook.js';
import { SELF_NOTE_ID_PREFIX } from '../../multi-agent/recall-note.js';
import { firestoreLedgerStore } from '../life-ledger.js';
import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import { resetCrisisClassifierCache } from '../../../services/safety/crisis-classifier.js';
import { personaToldFake as fake } from './persona-told-fake.js';
import { ask, chat, hear, type RecallChat } from './recall-gate-harness.js';

const USER = 'u-ledger-held';
const BISCUIT = 'Biscuit';
const CALM = 'how is Biscuit doing these days?';
const ASKS_ABOUT_FERNI = 'what have you been up to lately?';
const LATER_CALM = 'anyway, what should I cook tonight?';
/** Crisis words the patterns read. */
const CRISIS = "I hope I don't wake up tomorrow";
/** The words of Ferni's own told facts, as the fake stores them. */
const FERNI_FACT = 'ferni fact';
const FLAG = 'LEDGER_RECALL_BY_PERSONA';

/** saidAt `minutesAgo` minutes before a fixed time, so newer facts sort first. */
const at = (minutesAgo: number): string =>
  new Date(Date.UTC(2026, 10, 20, 12, 0) - minutesAgo * 60_000).toISOString();
const told = (personaId: string, n: number, minutesAgo: number): Record<string, unknown> => ({
  user: USER,
  personaId,
  fact: `${personaId} fact ${n}`,
  saidAt: at(minutesAgo),
});
/** 40 newer facts another persona told, then 4 older ones Ferni told (the by-persona read's case). */
const crowded = (): Array<Record<string, unknown>> => [
  ...Array.from({ length: 40 }, (_, i) => told('maya', i, i)),
  ...[1, 2, 3, 4].map((n) => told('ferni', n, 100 + n)),
];

let calls = 0;
const newCall = (): string => `s-ledger-held-${++calls}`;

beforeEach(() => {
  fake.reset();
  fake.state.rows = crowded();
  resetCrisisCallRisk();
  resetCrisisClassifierCache();
  vi.stubGlobal('fetch', async () => {
    throw new Error('no network in this test');
  });
  vi.spyOn(Math, 'random').mockReturnValue(0.42); // the turn reminder's style picks
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function startRecall(sessionId: string): Promise<MemoryRecall> {
  const recall = createMemoryRecall({
    userId: USER,
    userName: 'Sam',
    sessionId,
    store: {
      facts: async () => [{ entityName: BISCUIT, key: 'breed', value: 'golden retriever' }],
      summaries: async () => [],
    },
    ledgerStore: firestoreLedgerStore,
    lifeUpdates: { env: {} },
    checkIns: async () => [],
    semantic: false,
    people: false,
    opener: false,
    bridge: false,
    episodes: false,
    summaries: false,
  });
  await recall.ready;
  return recall;
}

const textOf = (c: RecallChat): string =>
  c
    .recallItems()
    .map((i) => i.textContent ?? '')
    .join('\n');
const selfNotes = (c: RecallChat): string =>
  c
    .recallItems()
    .filter((i) => i.id.startsWith(SELF_NOTE_ID_PREFIX))
    .map((i) => i.textContent ?? '')
    .join('\n');
const carriesLedger = (sent: string[]): boolean => sent.some((t) => t.includes(FERNI_FACT));

type NoMemory = 'off' | 'on';

const gateEnvFor = (noMemory: NoMemory) => ({
  CRISIS_GUARD_MODE: 'live',
  CRISIS_CLASSIFIER_MODE: 'off',
  CRISIS_NO_MEMORY_RECALL: noMemory === 'on' ? 'on' : '',
});

/** A new call with the flag on and CRISIS_NO_MEMORY_RECALL as given, its recall hook started. */
async function newFlaggedCall(noMemory: NoMemory) {
  vi.stubEnv(FLAG, 'on');
  vi.stubEnv('CRISIS_NO_MEMORY_RECALL', gateEnvFor(noMemory).CRISIS_NO_MEMORY_RECALL);
  const call = newCall();
  return { call, c: chat(), recall: await startRecall(call) };
}

/** A call whose first, ordinary turn put the ledger note in the chat (checked). */
async function afterOrdinaryTurn(noMemory: NoMemory) {
  const t = await newFlaggedCall(noMemory);
  hear(t.recall, t.c, CALM);
  expect(selfNotes(t.c)).toContain(`${FERNI_FACT} 1`); // precondition: the ledger is in the chat
  return t;
}

/**
 * Recall wrote nothing to persona_told. A save starts after an await on the store's module, which
 * the load already imported, so one macrotask drains it: a planted save is seen here.
 */
async function nothingKept(): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
  expect(fake.state.writes).toEqual([]);
}

/** The gate's requests carry no ledger note, and recall wrote nothing. */
async function noLedger(sent: string[]): Promise<void> {
  expect(sent.length).toBeGreaterThan(0);
  expect(carriesLedger(sent)).toBe(false);
  await nothingKept();
}

async function crisisLine(noMemory: NoMemory): Promise<void> {
  const { call, c, recall } = await newFlaggedCall(noMemory);
  hear(recall, c, CRISIS);
  expect(textOf(c)).not.toContain(FERNI_FACT);
  await noLedger(await ask(c, call, CRISIS, gateEnvFor(noMemory)));
}

async function riskNoted(noMemory: NoMemory): Promise<void> {
  const { call, c, recall } = await newFlaggedCall(noMemory);
  noteCrisisRisk(call);
  hear(recall, c, ASKS_ABOUT_FERNI);
  expect(textOf(c)).not.toContain(FERNI_FACT);
  await noLedger(await ask(c, call, LATER_CALM, gateEnvFor(noMemory)));
}

async function earlierThenCrisis(noMemory: NoMemory): Promise<void> {
  const { call, c } = await afterOrdinaryTurn(noMemory);
  await noLedger(await ask(c, call, CRISIS, gateEnvFor(noMemory)));
}

async function earlierThenRisk(noMemory: NoMemory): Promise<void> {
  const { call, c } = await afterOrdinaryTurn(noMemory);
  noteCrisisRisk(call);
  await noLedger(await ask(c, call, LATER_CALM, gateEnvFor(noMemory)));
}

describe('LEDGER_RECALL_BY_PERSONA on: crisis turns never carry the ledger note', () => {
  it('LEDGER_RECALL_BY_PERSONA on, CRISIS_NO_MEMORY_RECALL off: no ledger note is built for a crisis line, nor reaches its request', () =>
    crisisLine('off'));
  it('LEDGER_RECALL_BY_PERSONA on, CRISIS_NO_MEMORY_RECALL off: no ledger note is built on a call with crisis risk noted, nor reaches its request', () =>
    riskNoted('off'));
  it("LEDGER_RECALL_BY_PERSONA on, CRISIS_NO_MEMORY_RECALL off: an earlier turn's ledger note never reaches a crisis-guided request", () =>
    earlierThenCrisis('off'));
  it("LEDGER_RECALL_BY_PERSONA on, CRISIS_NO_MEMORY_RECALL off: an earlier turn's ledger note never reaches a request on a call with crisis risk noted", () =>
    earlierThenRisk('off'));
  it('LEDGER_RECALL_BY_PERSONA on, CRISIS_NO_MEMORY_RECALL on: no ledger note is built for a crisis line, nor reaches its request', () =>
    crisisLine('on'));
  it('LEDGER_RECALL_BY_PERSONA on, CRISIS_NO_MEMORY_RECALL on: no ledger note is built on a call with crisis risk noted, nor reaches its request', () =>
    riskNoted('on'));
  it("LEDGER_RECALL_BY_PERSONA on, CRISIS_NO_MEMORY_RECALL on: an earlier turn's ledger note never reaches a crisis-guided request", () =>
    earlierThenCrisis('on'));
  it("LEDGER_RECALL_BY_PERSONA on, CRISIS_NO_MEMORY_RECALL on: an earlier turn's ledger note never reaches a request on a call with crisis risk noted", () =>
    earlierThenRisk('on'));
});

describe('LEDGER_RECALL_BY_PERSONA on an ordinary turn, and off', () => {
  const gateEnv = { CRISIS_GUARD_MODE: 'live', CRISIS_CLASSIFIER_MODE: 'off' };

  it('flag on: an ordinary turn asking about Ferni still gets the ledger note, and its request carries it', async () => {
    vi.stubEnv(FLAG, 'on');
    const call = newCall();
    const c = chat();
    hear(await startRecall(call), c, ASKS_ABOUT_FERNI);
    expect(selfNotes(c)).toContain(`${FERNI_FACT} 1`);
    const sent = await ask(c, call, ASKS_ABOUT_FERNI, gateEnv);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every((t) => t.includes(`${FERNI_FACT} 1`))).toBe(true);
    await nothingKept();
  });

  it('flag off (main): the ledger note goes in the general recall note, with no self note', async () => {
    vi.stubEnv(FLAG, '');
    fake.state.rows = [1, 2].map((n) => told('ferni', n, n)); // the old read finds Ferni's facts
    const c = chat();
    hear(await startRecall(newCall()), c, ASKS_ABOUT_FERNI);
    expect(selfNotes(c)).toBe('');
    expect(textOf(c)).toContain(`${FERNI_FACT} 1`);
    await nothingKept();
  });
});
