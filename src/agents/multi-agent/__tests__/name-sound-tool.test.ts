/**
 * rememberHowToSayName (SAY_NAMES_RIGHT): the proven owner's taught name is saved only after a
 * yes to the read-back, and never while a guest is on the call; the Firestore adapter keeps it
 * under the owner's record. Fictional names and ids only.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createFakeFirestore,
  newFakeFirestoreState,
  resetFakeFirestore,
} from '../../../tests/helpers/fake-firestore.js';
import { isEssentialTool } from '../../../config/tool-config.js';
import {
  firestoreNameSoundStore,
  type NameSound,
  type NameSoundStore,
} from '../../../memory/index.js';
import { forgetRoom, roomGuestsNote } from '../../personas/room-guests.js';
import {
  REMEMBER_HOW_TO_SAY_NAME,
  rememberNameSound,
  withNameSoundTool,
} from '../name-sound-tool.js';

const ON = { SAY_NAMES_RIGHT: 'on' };
const UID = 'riley-test-uid';
const SESSION = 'call-riley-names';
const owner = { userId: UID, verifiedCaller: true };
const TAUGHT = { name: 'Siobhan', soundsLike: 'shiv-awn', theySaidYes: true };
const NOW = new Date('2026-12-29T10:00:00Z');

function memoryStore(): NameSoundStore & { saved: NameSound[] } {
  const saved: NameSound[] = [];
  return {
    saved,
    list: async () => [...saved],
    save: async (_uid, sound) => void saved.push(sound),
  };
}

const call = (userData: unknown = owner) => ({ userData, sessionId: SESSION });

afterEach(() => {
  forgetRoom(SESSION);
  delete process.env.SAY_NAMES_RIGHT;
});

describe('rememberNameSound', () => {
  it("saves the owner's name after a yes", async () => {
    const store = memoryStore();
    const result = await rememberNameSound(TAUGHT, call(), store, ON, NOW);
    expect(result.outcome).toBe('saved');
    expect(store.saved).toEqual([
      { name: 'Siobhan', soundsLike: 'shiv-awn', taughtAt: NOW.toISOString() },
    ]);
  });

  it('saves nothing with the flag off', async () => {
    const store = memoryStore();
    expect((await rememberNameSound(TAUGHT, call(), store, {}, NOW)).outcome).toBe('off');
    expect(store.saved).toEqual([]);
  });

  it('saves nothing before a yes to the read-back', async () => {
    const store = memoryStore();
    const result = await rememberNameSound({ ...TAUGHT, theySaidYes: false }, call(), store, ON);
    expect(result.outcome).toBe('no_yes');
    expect(store.saved).toEqual([]);
  });

  it.each([
    ['an unverified caller', { userId: UID }],
    ['an anon caller marked verified', { userId: 'anon:abc', verifiedCaller: true }],
    ['a family member a sponsor set up', { userId: 'family_sp1', verifiedCaller: true }],
  ])('saves nothing for %s', async (_label, userData) => {
    const store = memoryStore();
    expect((await rememberNameSound(TAUGHT, call(userData), store, ON)).outcome).toBe('not_owner');
    expect(store.saved).toEqual([]);
  });

  it('saves nothing while a guest is on the call', async () => {
    const store = memoryStore();
    const session = { userData: { userName: 'Riley', services: { sessionId: SESSION } } };
    roomGuestsNote(session, "I'm with my friend Owen.", { ROOM_GUESTS: 'on' });
    expect((await rememberNameSound(TAUGHT, call(), store, ON)).outcome).toBe('guest');
    expect(store.saved).toEqual([]);
  });

  it.each([
    ['a respelling with capitals spelled out by Sonic', { soundsLike: 'SHIV-awn' }, 'saved'],
    ['digits in the respelling', { soundsLike: 'shiv-4wn' }, 'unclear'],
    ['a name with digits', { name: 'S10bhan' }, 'unclear'],
    ['three words for a name', { name: 'Ana Maria Luz' }, 'unclear'],
  ])('handles %s', async (_label, change, outcome) => {
    const store = memoryStore();
    expect((await rememberNameSound({ ...TAUGHT, ...change }, call(), store, ON)).outcome).toBe(
      outcome
    );
    if (outcome === 'saved') expect(store.saved[0]?.soundsLike).toBe('shiv-awn');
  });

  it('says it was not saved when the store fails, or there is none', async () => {
    const failing: NameSoundStore = {
      list: async () => null,
      save: async () => {
        throw new Error('unavailable');
      },
    };
    expect((await rememberNameSound(TAUGHT, call(), failing, ON)).outcome).toBe('not_saved');
    expect((await rememberNameSound(TAUGHT, call(), undefined, ON)).outcome).toBe('not_saved');
  });
});

describe('withNameSoundTool', () => {
  it('adds the tool only with the flag on, and the cap keeps it then', () => {
    expect(withNameSoundTool({}, { sessionId: SESSION }, {})).toEqual({});
    expect(Object.keys(withNameSoundTool({}, { sessionId: SESSION }, ON))).toEqual([
      REMEMBER_HOW_TO_SAY_NAME,
    ]);
    expect(isEssentialTool(REMEMBER_HOW_TO_SAY_NAME)).toBe(false);
    process.env.SAY_NAMES_RIGHT = 'on';
    expect(isEssentialTool(REMEMBER_HOW_TO_SAY_NAME)).toBe(true);
  });
});

describe('firestoreNameSoundStore', () => {
  const fake = newFakeFirestoreState();
  beforeEach(() => resetFakeFirestore(fake));

  it("keeps one entry a name under the owner's record, and reads back only valid ones", async () => {
    const db = createFakeFirestore(fake)();
    const store = firestoreNameSoundStore(db as never);
    await store.save(UID, { name: 'Siobhan', soundsLike: 'shiv-awn', taughtAt: 't1' });
    await store.save(UID, { name: 'siobhan', soundsLike: 'shuh-vawn', taughtAt: 't2' });
    expect([...fake.docs.keys()]).toEqual([`bogle_users/${UID}/name_sounds/siobhan`]);
    expect(await store.list(UID)).toEqual([
      { name: 'siobhan', soundsLike: 'shuh-vawn', taughtAt: 't2' },
    ]);
  });
});
