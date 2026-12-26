/**
 * CAUGHT_WORDS: a colourful word the caller said earlier is offered back once,
 * on a light turn, from Ferni's fourth reply, and never once he has used it.
 * Wired through friendNotes, the builder turn-request.ts already calls.
 */
import { llm } from '@livekit/agents';
import { describe, expect, it } from 'vitest';
import { caughtWordNote, type CaughtTurn } from '../caught-words.js';
import { friendNotes } from '../friend-tease.js';

const ON = { CAUGHT_WORDS: 'on' };
const REPLIES = ['Hey you.', 'Oh no, really?', 'Then what?'];

function turn(callerTurns: string[], over: Partial<CaughtTurn> = {}): CaughtTurn {
  return { callerTurns, replies: REPLIES, light: true, ...over };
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

  it('off and shadow add nothing', () => {
    const said = ['bonkers day', 'ok'];
    expect(caughtWordNote({}, turn(said), {})).toBe('');
    expect(caughtWordNote({}, turn(said), { CAUGHT_WORDS: 'shadow' })).toBe('');
  });
});

describe('friendNotes carries the caught word', () => {
  const ctx = (): llm.ChatContext => {
    const chat = llm.ChatContext.empty();
    const said = ['the move was a whole saga', 'boxes everywhere', 'anyway'];
    said.forEach((text, i) => {
      chat.addMessage({ role: 'user', content: text });
      chat.addMessage({ role: 'assistant', content: REPLIES[i] ?? 'Mm.' });
    });
    chat.addMessage({ role: 'user', content: 'so how was your week' });
    return chat;
  };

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
});
