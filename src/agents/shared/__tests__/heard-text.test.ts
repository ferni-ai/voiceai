/**
 * A cut reply is committed as only what played, marked (HEARD_TEXT_ONLY, #4663).
 * Driven through a real SDK Agent, SpeechHandle and ChatMessage: the session's agent
 * state and current speech move as LiveKit moves them, and each commit is what
 * agent_activity.js does (insert into the agent's chat, then conversation_item_added).
 * Playout is measured on the clock (Date only faked), at LiveKit's caption pace.
 */
import { EventEmitter } from 'node:events';
import { llm, voice } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CUT_REPLY_EXTRA,
  CUT_REST_MARK,
  attachCutReplyHistory,
  noteGeneratedForCut,
} from '../cut-reply-history.js';
import { attachHeardText, heardTextOf } from '../heard-text.js';
import { setPlayoutHeld } from '../playout-hold.js';

const logged = vi.hoisted(() => ({ info: vi.fn() }));
vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => ({ info: logged.info, warn: vi.fn(), debug: vi.fn(), error: vi.fn() }),
}));

/** What the model, TOLD_THIS_CALL and the transcript read at the end of a cut reply. */
const HEARD_MARK = '[cut off]';
/**
 * LiveKit's caption pace, syllables a second (agents transcription/synchronizer.js
 * STANDARD_SPEECH_RATE, not exported). The commit must count words at this pace; the rows
 * below pin it.
 */
const CAPTION_SYLLABLES_PER_SEC = 3.83;

const ON = { HEARD_TEXT_ONLY: 'on' };
const BOTH = { HEARD_TEXT_ONLY: 'on', CUT_REPLY_IN_HISTORY: 'on' };
/** Twenty one-syllable words (fictional reply). */
const TWENTY = 'we can go to the park and sit by the lake for a bit if the sun is out now';
const WORDS = TWENTY.split(' ');
const first = (n: number) => WORDS.slice(0, n).join(' ');
/** Playout that covers exactly `n` one-syllable words at the caption pace. */
const msFor = (n: number) => Math.ceil((n * 1000) / CAPTION_SYLLABLES_PER_SEC);

function callSession(env: Record<string, string> = ON) {
  const agent = new voice.Agent({ instructions: 'You are Maya.' });
  const session = Object.assign(new EventEmitter(), {
    currentAgent: agent,
    agentState: 'listening',
    _activity: { currentSpeech: undefined as unknown },
  });
  const detachCut = attachCutReplyHistory(session as never, { sessionId: 's1' }, env);
  const detach = attachHeardText(session as never, { sessionId: 's1' }, env);
  const setAgent = (state: string) => {
    session.agentState = state;
    session.emit(voice.AgentSessionEventTypes.AgentStateChanged, { newState: state });
  };
  return { agent, session, setAgent, detach: () => (detach(), detachCut()) };
}
type Call = ReturnType<typeof callSession>;

/** A speech LiveKit is playing for `ms`; returns its handle (still current). */
function play(s: Call, ms: number, handle = voice.SpeechHandle.create()) {
  s.session.emit('speech_created', { speechHandle: handle, createdAt: Date.now() });
  s.session._activity.currentSpeech = handle;
  s.setAgent('speaking');
  vi.setSystemTime(Date.now() + ms);
  return handle;
}

/** What agent_activity.js does at the commit: the agent's chat, then the event. */
function commit(s: Call, text: string, interrupted: boolean, handle?: voice.SpeechHandle) {
  const item = llm.ChatMessage.create({
    role: 'assistant',
    content: text,
    interrupted,
    id: 'item_1',
    createdAt: 1500,
  });
  (s.agent as unknown as { _chatCtx: llm.ChatContext })._chatCtx.insert(item);
  handle?._itemAdded([item]); // the LLM path; say() adds none
  s.session.emit(voice.AgentSessionEventTypes.ConversationItemAdded, { item });
  return item;
}

const assistantTexts = (agent: voice.Agent) =>
  agent.chatCtx.items.flatMap((i) =>
    i.type === 'message' && i.role === 'assistant' ? [i.textContent ?? ''] : []
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(100_000);
  logged.info.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('heard words', () => {
  it('a word counts only once all of it played, and the punctuation is kept', () => {
    const text = 'Okay, so honestly, the plan works.';
    // Okay(2) so(1) hon-est-ly(3): 3.5 syllables of playout covers "Okay, so" only.
    const cut = (ms: number) => {
      const s = callSession();
      play(s, ms);
      return commit(s, text, true).textContent;
    };
    expect(cut((3.5 * 1000) / CAPTION_SYLLABLES_PER_SEC)).toBe(`Okay, so ${HEARD_MARK}`);
    expect(cut(0)).toBe(HEARD_MARK);
    expect(cut(60_000)).toBe(`${text} ${HEARD_MARK}`);
  });
});

describe('attachHeardText', () => {
  it('say() cut at word 5 of 20: the history holds words 1 to 5 plus the marker', () => {
    const s = callSession();
    const handle = play(s, msFor(5));
    const item = commit(s, TWENTY, true); // say(): LiveKit commits the whole text
    expect(item.textContent).toBe(`${first(5)} ${HEARD_MARK}`);
    expect(heardTextOf(item)).toBe(first(5)); // marked as cut: the heard part reads back unmarked
    expect(assistantTexts(s.agent)).toEqual([`${first(5)} ${HEARD_MARK}`]);
    expect(handle.chatItems).toHaveLength(0);
  });

  it('the caption ran ahead of the playout: the commit follows the playout', () => {
    const s = callSession();
    const handle = play(s, msFor(5));
    // forwardedTextFor: the caption pacer had shown 12 words when 5 had played.
    const item = commit(s, first(12), true, handle);
    expect(item.textContent).toBe(`${first(5)} ${HEARD_MARK}`);
  });

  it('a soft-paused stretch is not heard', () => {
    const s = callSession();
    const handle = play(s, msFor(3));
    setPlayoutHeld(s.session, true);
    vi.setSystemTime(Date.now() + 5000);
    setPlayoutHeld(s.session, false);
    vi.setSystemTime(Date.now() + msFor(2));
    expect(commit(s, TWENTY, true, handle).textContent).toBe(`${first(5)} ${HEARD_MARK}`);
  });

  it('an earlier reply playout does not count toward this one', () => {
    const s = callSession();
    play(s, 60_000);
    commit(s, 'Sure thing.', false);
    s.setAgent('listening');
    const handle = play(s, msFor(5));
    expect(commit(s, TWENTY, true, handle).textContent).toBe(`${first(5)} ${HEARD_MARK}`);
  });

  it('a reader attached before it still reads only the heard text', () => {
    const agent = new voice.Agent({ instructions: 'You are Maya.' });
    const session = Object.assign(new EventEmitter(), {
      currentAgent: agent,
      agentState: 'listening',
      _activity: { currentSpeech: undefined as unknown },
    });
    const seen: string[] = [];
    session.on(
      voice.AgentSessionEventTypes.ConversationItemAdded,
      (ev: { item: llm.ChatMessage }) => seen.push(ev.item.textContent ?? '')
    );
    attachHeardText(session as never, { sessionId: 's1' }, ON);
    const s = {
      agent,
      session,
      setAgent: (state: string) => {
        session.agentState = state;
        session.emit(voice.AgentSessionEventTypes.AgentStateChanged, { newState: state });
      },
      detach: () => {},
    };
    play(s, msFor(5));
    commit(s, TWENTY, true);
    expect(seen).toEqual([`${first(5)} ${HEARD_MARK}`]);
  });

  it('cut while a soft pause held it from the start: nothing played, the marker alone', () => {
    const s = callSession();
    setPlayoutHeld(s.session, true);
    const handle = play(s, 4000); // LiveKit reads speaking, the audio never left the hold
    const item = commit(s, TWENTY, true, handle);
    setPlayoutHeld(s.session, false);
    expect(item.textContent).toBe(HEARD_MARK);
  });

  it('cut before a word played: the marker alone', () => {
    const s = callSession();
    play(s, msFor(0.5));
    expect(commit(s, TWENTY, true).textContent).toBe(HEARD_MARK);
  });

  it('a reply that played in full is unchanged', () => {
    const s = callSession();
    play(s, msFor(20));
    const item = commit(s, TWENTY, false);
    expect(item.content).toEqual([TWENTY]);
    expect(item.extra).toEqual({});
    expect(logged.info).not.toHaveBeenCalled();
  });

  it('flag off: nothing attached, the committed message byte-identical', () => {
    const s = callSession({ HEARD_TEXT_ONLY: 'off' });
    expect(s.session.listenerCount(voice.AgentSessionEventTypes.ConversationItemAdded)).toBe(0);
    play(s, msFor(5));
    const before = JSON.stringify(
      llm.ChatMessage.create({
        role: 'assistant',
        content: TWENTY,
        interrupted: true,
        id: 'item_1',
        createdAt: 1500,
      })
    );
    const item = commit(s, TWENTY, true);
    expect(JSON.stringify(item)).toBe(before);
    expect(assistantTexts(s.agent)).toEqual([TWENTY]);
  });

  it('both flags on: the unheard rest appears once, the heard part once', async () => {
    const s = callSession(BOTH);
    const handle = play(s, msFor(5));
    noteGeneratedForCut(s.session, TWENTY);
    commit(s, TWENTY, true); // say(): not in chatItems
    handle.interrupt();
    handle._markDone();
    await Promise.resolve();
    const texts = assistantTexts(s.agent);
    expect(texts).toEqual([
      `${first(5)} ${HEARD_MARK}`,
      `${CUT_REST_MARK} ${WORDS.slice(5).join(' ')}`,
    ]);
    const said = texts
      .join(' ')
      .replace(HEARD_MARK, '')
      .replace(CUT_REST_MARK, '')
      .split(/\s+/)
      .filter(Boolean);
    expect(said).toEqual(WORDS); // every word exactly once, in order
    const notes = s.agent.chatCtx.items.filter(
      (i) => i.type === 'message' && i.extra?.[CUT_REPLY_EXTRA]
    );
    expect(notes).toHaveLength(1);
  });

  it('logs lengths only, never the reply text', () => {
    const s = callSession();
    play(s, msFor(5));
    commit(s, TWENTY, true);
    expect(logged.info).toHaveBeenCalledTimes(1);
    const [fields, msg] = logged.info.mock.calls[0];
    expect(msg).toBe('HEARD_TEXT_ONLY');
    expect(Object.keys(fields).sort()).toEqual([
      'fullChars',
      'heardChars',
      'playedMs',
      'sessionId',
    ]);
    expect(fields).toMatchObject({ fullChars: TWENTY.length, heardChars: first(5).length });
    for (const word of ['park', 'lake', 'sun'])
      expect(JSON.stringify(logged.info.mock.calls)).not.toContain(word);
  });

  it('detach stops the cut', () => {
    const s = callSession();
    s.detach();
    play(s, msFor(5));
    expect(commit(s, TWENTY, true).textContent).toBe(TWENTY);
  });
});
