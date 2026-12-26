/**
 * LiveKit says "listening" when it pauses a reply for the caller's voice
 * (interruptByAudioActivity), not only when the reply is over. Prod
 * 2026-10-14..17: 9 of 12 REPLY_NOT_RECORDED fired at that pause, and each of
 * those replies reached the history once it resumed or was cut (the next
 * request carried it). These drive the recorder through the same events; the
 * real-SDK version is reply-receipt-pause.sdk.test.ts.
 */
import { EventEmitter } from 'node:events';
import { llm } from '@livekit/agents';
import { describe, expect, it } from 'vitest';
import type { TurnReceipt } from '../turn-receipt.js';
import { attachTurnReceipts } from '../turn-receipt-session.js';

function call(now: () => number = Date.now) {
  const activity: { pausedSpeech?: unknown } = {};
  const session = Object.assign(new EventEmitter(), { _activity: activity });
  const receipts: TurnReceipt[] = [];
  const detach = attachTurnReceipts(session as never, {
    sessionId: 'RM_pause',
    userId: 'u1',
    persona: () => 'ferni',
    emit: (r) => receipts.push(r),
    now,
    env: {},
  });
  const state = (newState: string, oldState?: string) =>
    session.emit('agent_state_changed', { oldState, newState });
  const commit = () =>
    session.emit('conversation_item_added', {
      item: llm.ChatMessage.create({ role: 'user', content: 'a question' }),
    });
  const item = (content: string, interrupted = false) =>
    session.emit('conversation_item_added', {
      item: llm.ChatMessage.create({ role: 'assistant', content, interrupted }),
    });
  /** interruptByAudioActivity: pausedSpeech is set, then the state goes to listening. */
  const pause = () => {
    activity.pausedSpeech = { handle: {} };
    state('listening', 'speaking');
  };
  const unpause = () => (activity.pausedSpeech = undefined);
  const reply = (content = 'Sure thing.') => {
    state('speaking', 'thinking');
    item(content);
    state('listening', 'speaking');
  };
  const view = () =>
    receipts.map((r) => ({
      endedBy: r.endedBy,
      messages: r.reply.messages,
      interrupted: r.reply.interrupted,
      unrecorded: r.reply.unrecorded,
    }));
  return { receipts, detach, state, commit, item, pause, unpause, reply, view };
}

const spoke = (messages: number, interrupted = false, endedBy = 'listening') => ({
  endedBy,
  messages,
  interrupted,
  unrecorded: false,
});

describe('turn receipt across a pause for the caller', () => {
  it('a paused reply that resumes is one turn, recorded', () => {
    const c = call();
    c.commit();
    c.state('speaking', 'thinking');
    c.pause();
    c.unpause(); // false interruption: LiveKit resumes the reply
    c.state('speaking', 'listening');
    c.item('Sure thing.');
    c.state('listening', 'speaking');
    expect(c.view()).toEqual([spoke(1)]);
  });

  it('a paused reply cut by the caller is credited when its item comes before the commit', () => {
    const c = call();
    c.commit();
    c.state('speaking', 'thinking');
    c.pause();
    c.unpause();
    c.item('Su', true);
    c.commit();
    c.reply();
    expect(c.view()).toEqual([spoke(1, true, 'superseded'), spoke(1)]);
  });

  it('a paused reply cut by the caller is credited when its item comes after the commit', () => {
    const c = call();
    c.commit();
    c.state('speaking', 'thinking');
    c.pause();
    c.unpause();
    c.commit();
    c.item('Su', true);
    c.reply();
    expect(c.view()).toEqual([spoke(1, true, 'superseded'), spoke(1)]);
  });

  it('a paused reply cut before a word was heard is emitted when the next reply speaks', () => {
    const c = call();
    c.commit();
    c.state('speaking', 'thinking');
    c.pause();
    c.unpause();
    c.commit();
    c.state('speaking', 'thinking');
    expect(c.view()).toEqual([spoke(0, false, 'superseded')]);
    c.item('Sure thing.');
    c.state('listening', 'speaking');
    expect(c.view()).toEqual([spoke(0, false, 'superseded'), spoke(1)]);
  });

  // Prod 2026-10-14 (eval calls): a reply cut seconds in left no item at all.
  it('flags a reply paused after a second of audio, then cut, that left no item', () => {
    let t = 0;
    const c = call(() => t);
    c.commit();
    c.state('speaking', 'thinking');
    t += 1500;
    c.pause();
    c.unpause();
    c.commit();
    c.reply();
    expect(c.view()).toEqual([{ ...spoke(0, false, 'superseded'), unrecorded: true }, spoke(1)]);
  });

  it('a call that ends during the pause emits the turn once', () => {
    const c = call();
    c.commit();
    c.state('speaking', 'thinking');
    c.pause();
    c.detach();
    expect(c.view()).toEqual([
      { endedBy: 'session_end', messages: 0, interrupted: false, unrecorded: false },
    ]);
  });

  it('still flags a reply that ended with nothing added to the history', () => {
    const c = call();
    c.commit();
    c.state('speaking', 'thinking');
    c.state('listening', 'speaking');
    expect(c.view()).toEqual([{ ...spoke(0), unrecorded: true }]);
  });
});

// Prod 2026-10-16: a reply cut 0.1 s in was committed with the previous reply's
// 129 characters, byte for byte (livekit/agents-js#2566; ROTATED_SEGMENT_FIX).
describe('turn receipt: cut reply committed with the previous reply text', () => {
  const PREVIOUS = 'That makes sense, and I can call her for you if you want.';

  it('marks the cut reply that repeats the previous reply', () => {
    const c = call();
    c.commit();
    c.reply(PREVIOUS);
    c.commit();
    c.state('speaking', 'thinking');
    c.item(PREVIOUS, true);
    c.state('listening', 'speaking');
    expect(c.receipts.map((r) => r.reply.repeatsPrevious)).toEqual([false, true]);
  });

  it('leaves a cut reply with its own text, and a full repeat, unmarked', () => {
    const c = call();
    c.commit();
    c.reply(PREVIOUS);
    c.commit();
    c.state('speaking', 'thinking');
    c.item('That', true);
    c.state('listening', 'speaking');
    c.commit();
    c.reply('That');
    expect(c.receipts.map((r) => r.reply.repeatsPrevious)).toEqual([false, false, false]);
  });

  it('still marks a short cut reply committed with the previous reply text', () => {
    const c = call();
    c.commit();
    c.reply('Okay, calling her.');
    c.commit();
    c.state('speaking', 'thinking');
    c.item('Okay, calling her.', true);
    c.state('listening', 'speaking');
    expect(c.receipts.map((r) => r.reply.repeatsPrevious)).toEqual([false, true]);
  });
});

// Dev 2026-12-25: Ferni told a story, the caller said "yeah", and the next reply was
// the same story, uncut. Only a cut reply was marked, so the receipt and the live
// eval scored the retelling as a clean reply.
describe('turn receipt: a reply that says a recent reply again', () => {
  const STORY = 'My grandpa once drove his tractor all the way to town just to buy one lemon.';
  const OTHERS = [
    'The garden wants more compost before the spring planting starts.',
    'Your sister probably meant that kindly, even if it landed hard.',
    'A short walk after lunch usually helps the afternoon slump.',
  ];
  const repeats = (...replies: string[]) => {
    const c = call();
    for (const text of replies) {
      c.commit();
      c.reply(text);
    }
    return c.receipts.map((r) => r.reply.repeatsPrevious);
  };

  it('marks a clean repeat of the last reply', () => {
    expect(repeats(STORY, STORY)).toEqual([false, true]);
  });

  it('marks a near repeat of the last reply', () => {
    const retold = 'My grandpa once drove his tractor all the way into town, just to buy a lemon!';
    expect(repeats(STORY, retold)).toEqual([false, true]);
  });

  it('marks a repeat of a reply two back', () => {
    expect(repeats(STORY, OTHERS[0], STORY)).toEqual([false, false, true]);
  });

  it('forgets replies older than the last three', () => {
    expect(repeats(STORY, ...OTHERS, STORY)).toEqual([false, false, false, false, false]);
  });

  it('leaves a repeated short ack and a shared stock opener unmarked', () => {
    expect(
      repeats(
        'Sure thing.',
        'Sure thing.',
        'Oh, good question. The soil wants more compost before spring.',
        'Oh, good question. Your sister probably meant it kindly, honestly.'
      )
    ).toEqual([false, false, false, false]);
  });

  it('leaves an exact repeat under eight words unmarked', () => {
    const short = 'That sounds like a really lovely plan.';
    expect(repeats(short, short)).toEqual([false, false]);
  });

  it('leaves two different replies that share an opener unmarked', () => {
    expect(
      repeats(
        "Oh, it's so good to hear from you, how was the drive?",
        "Oh, it's so good to hear from you, I was just thinking about your garden plans today."
      )
    ).toEqual([false, false]);
  });

  it('leaves a repeated safety line unmarked, said again exactly or nearly', () => {
    const help = 'If you ever feel unsafe tonight, please call a hotline or someone you trust.';
    expect(
      repeats(
        `That sounds really heavy. ${help} I'm here.`,
        `That sounds so heavy. ${help} I'm here.`
      )
    ).toEqual([false, false]);
    expect(repeats(help, help.replace('trust.', 'trust right away.'))).toEqual([false, false]);
  });

  it('marks a retold story that adds a sentence with a safety word', () => {
    const story =
      'My grandpa once drove his tractor to town. He did it to buy one lemon. Grandma laughed for years.';
    expect(repeats(story, `${story} Nobody got hurt.`)).toEqual([false, true]);
  });

  it('marks the same reply said again with its sentence breaks moved', () => {
    expect(
      repeats(
        'We drove out to the lake on Sunday. The water was cold, but the kids swam anyway and laughed the whole time.',
        'We drove out to the lake on Sunday, the water was cold. But the kids swam anyway and laughed the whole time.'
      )
    ).toEqual([false, true]);
  });
});
