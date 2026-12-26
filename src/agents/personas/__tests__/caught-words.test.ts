/**
 * CAUGHT_WORDS: a colourful word the caller said earlier is offered back once,
 * on a light turn, from Ferni's fourth reply, and never once he has used it.
 * Wired through friendNotes, the builder turn-request.ts already calls.
 */
import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';

const logged = vi.hoisted(() => [] as unknown[][]);
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const make = (): Record<string, unknown> => ({
    debug: () => undefined,
    info: (...args: unknown[]) => void logged.push(args),
    warn: () => undefined,
    error: () => undefined,
    trace: () => undefined,
    fatal: () => undefined,
    child: () => make(),
  });
  return { ...actual, createLogger: () => make(), getLogger: () => make() };
});

const { caughtWordNote } = await import('../caught-words.js');
const { friendNotes } = await import('../friend-tease.js');
const { noteCrisisRisk, resetCrisisCallRisk } =
  await import('../../../services/safety/crisis-call-risk.js');
const { forgetRoom, guestOnCall, updateRoom } = await import('../room-guests.js');
const { noteCallerWords, resetMinorCare } = await import('../../../utils/minor-care.js');
type CaughtTurn = import('../caught-words.js').CaughtTurn;

let n = 0;
const ids: string[] = [];
afterEach(() => {
  ids.splice(0).forEach(forgetRoom);
  resetCrisisCallRisk();
  resetMinorCare();
  logged.length = 0;
});
/** A session the call-wide holds can read. */
function session(): { id: string; s: object } {
  const id = `caught-${++n}`;
  ids.push(id);
  return { id, s: { userData: { services: { sessionId: id } } } };
}

const ON = { CAUGHT_WORDS: 'on' };
const REPLIES = ['Hey you.', 'Oh no, really?', 'Then what?'];

function turn(callerTurns: string[], over: Partial<CaughtTurn> = {}): CaughtTurn {
  return { callerTurns, replies: REPLIES, light: true, hardLine: () => false, ...over };
}

describe('caughtWordNote', () => {
  it('offers a colourful word from an earlier turn', () => {
    const note = caughtWordNote(
      {},
      turn(['work was bonkers today', 'my boss called twice', 'anyway, how are you'], {}),
      ON
    );
    expect(note).toContain('"bonkers"');
    expect(note).toContain('borrow it back once');
  });

  it('a phrase with a hyphen or a space matches either way', () => {
    expect(caughtWordNote({}, turn(['it was low key the best day', 'yeah']), ON)).toContain(
      '"low-key"'
    );
    expect(caughtWordNote({}, turn(['a whole saga, honestly', 'so']), ON)).toContain(
      '"a whole saga"'
    );
  });

  it('never the turn being answered, a word inside another, or a heavy turn', () => {
    expect(caughtWordNote({}, turn(['hi', 'work was bonkers']), ON)).toBe('');
    expect(caughtWordNote({}, turn(['we saw wildlife', 'nice']), ON)).toBe('');
    expect(caughtWordNote({}, turn(['bonkers day', 'ok'], { light: false }), ON)).toBe('');
  });

  it('not before his fourth reply, and not a word he already says', () => {
    expect(caughtWordNote({}, turn(['bonkers day', 'ok'], { replies: ['Hi.', 'Oh?'] }), ON)).toBe(
      ''
    );
    const his = ['Hey.', 'That sounds bonkers.', 'Go on.'];
    expect(caughtWordNote({}, turn(['bonkers day', 'ok'], { replies: his }), ON)).toBe('');
  });

  it('the same reply asked twice counts once; at most two offers; none after he used one', () => {
    const call = {};
    const said = ['bonkers day', 'such shenanigans', 'ok'];
    const first = caughtWordNote(call, turn(said), ON);
    expect(first).toContain('"shenanigans"');
    expect(caughtWordNote(call, turn(said), ON)).toBe(first); // preemptive, then final
    const used = [...REPLIES, 'Classic shenanigans.'];
    expect(caughtWordNote(call, turn([...said, 'yes'], { replies: used }), ON)).toBe('');

    const other = {};
    caughtWordNote(other, turn(said), ON);
    const second = caughtWordNote(
      other,
      turn([...said, 'mm'], { replies: [...REPLIES, 'Ha.'] }),
      ON
    );
    expect(second).toContain('"bonkers"');
    const third = turn([...said, 'mm', 'yikes'], { replies: [...REPLIES, 'Ha.', 'Right.'] });
    third.callerTurns = [...third.callerTurns, 'oof'];
    expect(caughtWordNote(other, third, ON)).toBe('');
  });

  it('crisis risk noted between the two asks for one reply: the second gets nothing', () => {
    const call = session();
    const said = ['work was bonkers today', 'my boss called twice', 'anyway, how are you'];
    const t = turn(said, { sessionId: call.id });
    expect(caughtWordNote(call.s, t, ON)).toContain('"bonkers"'); // preemptive
    noteCrisisRisk(call.id);
    expect(caughtWordNote(call.s, t, ON)).toBe(''); // final, same reply
  });

  it('off and shadow add nothing', () => {
    const said = ['bonkers day', 'ok'];
    expect(caughtWordNote({}, turn(said), {})).toBe('');
    expect(caughtWordNote({}, turn(said), { CAUGHT_WORDS: 'shadow' })).toBe('');
  });
});

describe('friendNotes carries the caught word', () => {
  /** A call: the caller's earlier lines, each answered, then `now` being answered. */
  const ctx = (
    said: readonly string[] = ['the move was a whole saga', 'boxes everywhere', 'anyway'],
    now = 'so how was your week'
  ): llm.ChatContext => {
    const chat = llm.ChatContext.empty();
    said.forEach((text, i) => {
      chat.addMessage({ role: 'user', content: text });
      chat.addMessage({ role: 'assistant', content: REPLIES[i] ?? 'Mm.' });
    });
    chat.addMessage({ role: 'user', content: now });
    return chat;
  };
  const LIGHT = ['ok', 'ha, true', 'mm hm', 'sure'];

  it.each([
    ['FRIEND_TEASE off', ON],
    ['FRIEND_TEASE on (prod)', { ...ON, FRIEND_TEASE: 'on' }],
  ])('on, %s: the note rides the friend notes', (_, env) => {
    const notes = friendNotes(ctx(), {}, 'so how was your week', false, env);
    expect(notes.join('\n')).toContain('"a whole saga"');
  });

  it('off: no caught word', () => {
    const off = friendNotes(ctx(), {}, 'so how was your week', false, {});
    expect(off.join('\n')).not.toContain('saga');
  });

  it('never with crisis guidance', () => {
    const crisis = friendNotes(ctx(), {}, 'so how was your week', true, ON);
    expect(crisis.join('\n')).not.toContain('saga');
  });

  it('a heavy turn being answered, or the word also in it: no note', () => {
    const heavy = friendNotes(
      ctx(undefined, 'my dad passed away last week'),
      {},
      'my dad passed away last week',
      false,
      ON
    );
    expect(heavy.join('\n')).not.toContain('saga');
    const again = "honestly it's still a whole saga";
    const echo = friendNotes(
      ctx(['it was a whole saga', 'ok', 'anyway'], again),
      {},
      again,
      false,
      ON
    );
    expect(echo.join('\n')).not.toContain('"a whole saga"');
  });

  it('never a word from a hard line, even turns later', () => {
    const said = ['my life is bonkers and i want to end it all', ...LIGHT];
    const notes = friendNotes(ctx(said), {}, 'so how was your week', false, ON);
    expect(notes.join('\n')).not.toContain('bonkers');
    // the same word on a light line is caught: the row above is not vacuous
    const light = friendNotes(
      ctx(['work was bonkers', ...LIGHT]),
      {},
      'so how was your week',
      false,
      ON
    );
    expect(light.join('\n')).toContain('"bonkers"');
  });

  it('crisis risk noted earlier: held for the rest of the call', () => {
    const before = session();
    noteCrisisRisk(before.id);
    const notes = friendNotes(
      ctx(['work was bonkers', ...LIGHT]),
      before.s,
      'so how was your week',
      false,
      ON
    );
    expect(notes.join('\n')).not.toContain('bonkers');

    const after = session();
    const said = ['work was bonkers', 'total shenanigans', ...LIGHT];
    const first = friendNotes(ctx(said), after.s, 'so how was your week', false, ON);
    expect(first.join('\n')).toContain('"shenanigans"');
    noteCrisisRisk(after.id);
    const later = friendNotes(
      ctx([...said, 'so how was your week', 'ok']),
      after.s,
      'right',
      false,
      ON
    );
    expect(later.join('\n')).not.toContain('"bonkers"');
  });

  it('a guest on the call: their words are not caught', () => {
    const guest = session();
    updateRoom(guest.id, "i'm here with my friend Ana");
    const env = { ...ON, ROOM_GUESTS: 'on' };
    const said = ['ana says hi, she thinks you are bonkers', ...LIGHT];
    const notes = friendNotes(ctx(said), guest.s, 'so how was your week', false, env);
    expect(notes.join('\n')).not.toContain('bonkers');
  });

  it('a guest who has left: the hold stays for the rest of the call', () => {
    const room = session();
    const env = { ...ON, ROOM_GUESTS: 'on' };
    updateRoom(room.id, 'i am here with my friend Ana');
    const said = ['i am here with my friend Ana', 'this is all bonkers', ...LIGHT];
    friendNotes(ctx(said), room.s, 'so how was your week', false, env);
    updateRoom(room.id, 'Ana just left');
    expect(guestOnCall(room.id, env)).toBe(false); // only the sticky hold is left
    const later = [...said, 'Ana just left', 'ok', 'ha, true'];
    const notes = friendNotes(ctx(later), room.s, 'anyway', false, env);
    expect(notes.join('\n')).not.toContain('bonkers');
  });

  it('a venting line: no word from it, even turns later', () => {
    const said = ['so stressed, work was bonkers', ...LIGHT];
    const notes = friendNotes(ctx(said), {}, 'so how was your week', false, ON);
    expect(notes.join('\n')).not.toContain('bonkers');
  });

  it('a minor hold: nothing is caught', () => {
    const minor = session();
    const env = { ...ON, MINOR_CARE: 'on' };
    noteCallerWords(minor.id, "i'm 14", { env });
    const notes = friendNotes(
      ctx(['school was bonkers', ...LIGHT]),
      minor.s,
      'so how was your week',
      false,
      env
    );
    expect(notes.join('\n')).not.toContain('bonkers');
  });

  it('the log says a word was caught, never which', () => {
    const notes = friendNotes(
      ctx(['work was bonkers', ...LIGHT]),
      {},
      'so how was your week',
      false,
      ON
    );
    expect(notes.join('\n')).toContain('"bonkers"');
    const caught = logged.filter((args) => args.includes('CAUGHT_WORDS'));
    expect(caught).toHaveLength(1);
    expect(JSON.stringify(caught)).not.toContain('bonkers');
  });
});
