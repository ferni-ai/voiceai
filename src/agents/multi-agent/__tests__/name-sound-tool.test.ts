/**
 * rememberHowToSayName (SAY_NAMES_RIGHT), through the tool the model calls: the proven owner's
 * taught name is saved under their record only after a yes to the read-back, and never while a
 * guest is on the call. Only Firestore is a double. Fictional names and ids only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetFakeFirestore } from '../../../tests/helpers/fake-firestore.js';

const fake = await vi.hoisted(async () =>
  (await import('../../../tests/helpers/fake-firestore.js')).newFakeFirestoreState()
);
const db = vi.hoisted(() => ({ down: false }));
vi.mock('../../../utils/firestore-utils.js', async (importOriginal) => {
  const { createFakeFirestore } = await import('../../../tests/helpers/fake-firestore.js');
  const real = await importOriginal<typeof import('../../../utils/firestore-utils.js')>();
  const fakeDb = createFakeFirestore(fake);
  return { ...real, getFirestoreDb: () => (db.down ? null : fakeDb()) };
});

const { withNameSoundTool } = await import('../name-sound-tool.js');
const { isEssentialTool } = await import('../../../config/tool-config.js');
const { forgetRoom, roomGuestsNote } = await import('../../personas/room-guests.js');

const TOOL = 'rememberHowToSayName';
const UID = 'riley-test-uid';
const SESSION = 'call-riley-names';
const owner = { userId: UID, verifiedCaller: true };
const TAUGHT = { name: 'Siobhan', soundsLike: 'shiv-awn', theySaidYes: true };
const saved = () =>
  [...fake.docs.entries()].filter(([path]) => path.startsWith(`bogle_users/${UID}/name_sounds/`));

type Taught = { name: string; soundsLike: string; theySaidYes: boolean };
async function teach(input: Taught, userData: unknown = owner): Promise<string> {
  const tools = withNameSoundTool({}, { sessionId: SESSION });
  const tool = tools[TOOL] as unknown as {
    execute: (a: object, c: object) => Promise<{ outcome: string }>;
  };
  return (await tool.execute(input, { ctx: { userData } })).outcome;
}

beforeEach(() => {
  resetFakeFirestore(fake);
  db.down = false;
  process.env.SAY_NAMES_RIGHT = 'on';
});
afterEach(() => {
  forgetRoom(SESSION);
  delete process.env.SAY_NAMES_RIGHT;
});

describe('rememberHowToSayName', () => {
  it("saves the owner's name under their record after a yes", async () => {
    expect(await teach(TAUGHT)).toBe('saved');
    expect(saved()).toHaveLength(1);
    expect(saved()[0]?.[0]).toBe(`bogle_users/${UID}/name_sounds/siobhan`);
    expect(saved()[0]?.[1]).toMatchObject({ name: 'Siobhan', soundsLike: 'shiv-awn' });
  });

  it('keeps one entry a name: a second teaching replaces the first', async () => {
    await teach(TAUGHT);
    await teach({ ...TAUGHT, name: 'siobhan', soundsLike: 'shuh-vawn' });
    expect(saved()).toHaveLength(1);
    expect(saved()[0]?.[1]).toMatchObject({ soundsLike: 'shuh-vawn' });
  });

  it('is not offered with the flag off, and the cap keeps it only with the flag on', () => {
    expect(isEssentialTool(TOOL)).toBe(true);
    delete process.env.SAY_NAMES_RIGHT;
    expect(withNameSoundTool({}, { sessionId: SESSION })).toEqual({});
    expect(isEssentialTool(TOOL)).toBe(false);
  });

  it('saves nothing before a yes to the read-back', async () => {
    expect(await teach({ ...TAUGHT, theySaidYes: false })).toBe('no_yes');
    expect(saved()).toEqual([]);
  });

  it.each([
    ['an unverified caller', { userId: UID }],
    ['an anon caller marked verified', { userId: 'anon:abc', verifiedCaller: true }],
    ['a family member a sponsor set up', { userId: 'family_sp1', verifiedCaller: true }],
  ])('saves nothing for %s', async (_label, userData) => {
    expect(await teach(TAUGHT, userData)).toBe('not_owner');
    expect(saved()).toEqual([]);
  });

  it('saves nothing while a guest is on the call', async () => {
    const session = { userData: { userName: 'Riley', services: { sessionId: SESSION } } };
    roomGuestsNote(session, "I'm with my friend Owen.", { ROOM_GUESTS: 'on' });
    expect(await teach(TAUGHT)).toBe('guest');
    expect(saved()).toEqual([]);
  });

  it.each([
    ['capitals in the respelling, which are lowered', { soundsLike: 'SHIV-awn' }, 'saved'],
    ['digits in the respelling', { soundsLike: 'shiv-4wn' }, 'unclear'],
    ['a name with digits', { name: 'S10bhan' }, 'unclear'],
    ['three words for a name', { name: 'Ana Maria Luz' }, 'unclear'],
  ])('handles %s', async (_label, change, outcome) => {
    expect(await teach({ ...TAUGHT, ...change })).toBe(outcome);
    if (outcome === 'saved') expect(saved()[0]?.[1]).toMatchObject({ soundsLike: 'shiv-awn' });
  });

  it('says it was not saved when there is no store', async () => {
    db.down = true;
    expect(await teach(TAUGHT)).toBe('not_saved');
  });
});
