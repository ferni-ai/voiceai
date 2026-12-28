/**
 * DIRECTOR_NOTES_BEFORE_WORDS (#1416), on the real injection path (Director.observe ->
 * withTurnReminder): the director's note is written before the caller speaks again, so with the
 * flag on the request says so and lets the caller's new topic win; off, the note reads as before.
 * The call is synthetic, shaped like the dev nightly of 2026-12-07 (follow-through).
 */
import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Director, setDirector, type Line } from '../director-notes.js';
import { formatNotes } from '../notes-before-words.js';
import { withTurnReminder } from '../turn-request.js';

afterEach(() => vi.unstubAllEnvs());

const CALL: Line[] = [
  { speaker: 'user', text: 'I did send the application. Wednesday night. Nothing back yet.' },
  { speaker: 'ferni', text: 'Five days after hitting send is the longest kind of quiet.' },
];
const NOTE = 'They are anxious about the application they sent; stay with that wait.';
const MOVED_ON = 'The swimming, not so much. Once, maybe.';

async function nextRequest(): Promise<string> {
  const session = { userData: { services: { sessionId: 'notes-before-words' } } };
  const director = new Director({ sessionId: 's', writer: async () => NOTE });
  setDirector(session, director);
  await director.observe(CALL);
  const chat = llm.ChatContext.empty();
  for (const l of CALL)
    chat.addMessage({ role: l.speaker === 'user' ? 'user' : 'assistant', content: l.text });
  chat.addMessage({ role: 'user', content: MOVED_ON });
  const request = withTurnReminder(chat, session);
  setDirector(session, null);
  return request.items.map((i) => (i as { textContent?: string }).textContent ?? '').join('\n');
}

describe('DIRECTOR_NOTES_BEFORE_WORDS', () => {
  it('off: the note reaches the request exactly as before', async () => {
    vi.stubEnv('DIRECTOR_NOTES', 'on');
    vi.stubEnv('DIRECTOR_NOTES_BEFORE_WORDS', 'off');
    const text = await nextRequest();
    expect(text).toContain(`[Director: ${NOTE}]`);
    expect(text).not.toContain('before their latest words');
  });

  it('on: the note says it predates their latest words, and that they win if they moved on', async () => {
    vi.stubEnv('DIRECTOR_NOTES', 'on');
    vi.stubEnv('DIRECTOR_NOTES_BEFORE_WORDS', 'on');
    const text = await nextRequest();
    expect(text).toContain(
      `[Director, written before their latest words; if they have moved on, follow them, not this: ${NOTE}]`
    );
    expect(text).not.toContain(`[Director: ${NOTE}]`);
  });

  it('no notes is no text, either way', () => {
    expect(formatNotes([], { DIRECTOR_NOTES_BEFORE_WORDS: 'on' })).toBe('');
    expect(formatNotes([], { DIRECTOR_NOTES_BEFORE_WORDS: 'off' })).toBe('');
  });

  it('several notes keep their order and separator', () => {
    expect(formatNotes(['a', 'b'], { DIRECTOR_NOTES_BEFORE_WORDS: 'on' })).toMatch(
      /not this: a \/ b\]$/
    );
    expect(formatNotes(['a', 'b'], {})).toBe('[Director: a / b]');
  });
});
