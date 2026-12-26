/**
 * BLOOPER_SOUNDS: on a lucky call, one recorded sneeze or hiccup in a quiet
 * stretch, logged so Ferni says "oh, excuse me!" on the caller's next turn.
 * The clips come from a private folder (here a temp dir of generated WAVs).
 */
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { voice, llm } from '@livekit/agents';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startBlooper, type BlooperDeps } from '../blooper-sounds.js';
import { startVoicedPresence } from '../voiced-presence.js';
import { quirkEvents, takeQuirks } from '../../../services/session/quirk-log.js';
import { quirkTurnNote } from '../../personas/quirk-note.js';
import type { PresenceDeps } from '../presence-watcher.js';

/** A 24 kHz mono 16-bit WAV of `ms` of a quiet tone. */
function wav(ms: number): Buffer {
  const samples = (24_000 * ms) / 1000;
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) data.writeInt16LE(Math.round(800 * Math.sin(i / 20)), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(24_000, 24);
  h.writeUInt32LE(48_000, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

let dir = '';
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'bloopers-'));
  mkdirSync(join(dir, 'bloopers'));
  writeFileSync(join(dir, 'bloopers', 'sneeze-81009.wav'), wav(300));
  writeFileSync(join(dir, 'bloopers', 'notes.wav'), wav(300)); // not a blooper: ignored
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let n = 0;
const ids: string[] = [];
afterEach(() => {
  ids.splice(0).forEach((id) => takeQuirks(id));
  vi.useRealTimers();
});

const ON = { BLOOPER_SOUNDS: 'on', QUIRK_AWARENESS: 'on' };

function deps(env: Record<string, string>, luck = 0.1) {
  const sessionId = `blooper-${++n}`;
  ids.push(sessionId);
  const played: string[] = [];
  let sound: Pick<PresenceDeps, 'play' | 'stop'> | undefined;
  const d: BlooperDeps = {
    watch: (s) => {
      sound = s;
      return () => undefined;
    },
    play: (_pcm, label) => (played.push(label), true),
    stop: () => undefined,
    sessionId: () => sessionId,
    personaId: () => 'ferni',
    env: { BLOOPER_SOUND_DIR: dir, ...env },
    rng: () => luck,
  };
  return { d, played, sessionId, sound: () => sound };
}

describe('startBlooper', () => {
  it('a lucky call plays one sneeze, once, and logs it for "excuse me"', () => {
    const c = deps(ON);
    startBlooper(c.d);
    expect(c.sound()?.play(9000)).toBe(true);
    expect(c.sound()?.play(9000)).toBe(false);
    expect(c.played).toEqual(['blooper:sneeze-81009.wav']);
    expect(quirkEvents(c.sessionId)).toMatchObject([{ kind: 'sneeze', ownIt: true }]);
  });

  it('most calls get none: an unlucky roll, off, or no clips never arm the watch', () => {
    const unlucky = deps(ON, 0.5);
    startBlooper(unlucky.d);
    expect(unlucky.sound()).toBeUndefined();
    const off = deps({ QUIRK_AWARENESS: 'on' });
    startBlooper(off.d);
    expect(off.sound()).toBeUndefined();
    const none = deps(ON);
    startBlooper({ ...none.d, env: { ...ON, BLOOPER_SOUND_DIR: join(dir, 'missing') } });
    expect(none.sound()).toBeUndefined();
  });

  it('shadow logs and plays nothing', () => {
    const c = deps({ ...ON, BLOOPER_SOUNDS: 'shadow' });
    startBlooper(c.d);
    expect(c.sound()?.play(9000)).toBe(false);
    expect(c.played).toEqual([]);
    expect(quirkEvents(c.sessionId)).toEqual([]);
  });
});

describe('he owns it on their next turn', () => {
  const chat = (): llm.ChatContext => {
    const ctx = llm.ChatContext.empty();
    ctx.addMessage({ role: 'assistant', content: 'Take your time.' });
    return ctx;
  };

  it('"oh, excuse me!" once, before answering', () => {
    const c = deps(ON);
    startBlooper(c.d);
    c.sound()?.play(9000);
    const note = quirkTurnNote(c.sessionId, chat(), 'anyway, where was I', {}, ON);
    expect(note).toContain('You sneezed in the quiet');
    expect(note).toContain('excuse me');
    const next = quirkTurnNote(c.sessionId, chat(), 'so yeah', {}, ON);
    expect(next).not.toContain('excuse me');
  });

  it('"bless you!" counts as them bringing it up', () => {
    const c = deps(ON);
    startBlooper(c.d);
    c.sound()?.play(9000);
    const note = quirkTurnNote(c.sessionId, chat(), 'bless you!', {}, ON);
    expect(note).toContain('asking about it');
  });

  it('not on a hard turn', () => {
    const c = deps(ON);
    startBlooper(c.d);
    c.sound()?.play(9000);
    const note = quirkTurnNote(c.sessionId, chat(), 'my dad passed away', { careful: true }, ON);
    expect(note).not.toContain('excuse me');
  });
});

describe('voiced presence starts it', () => {
  it('a quiet stretch on a lucky call plays the recorded sneeze', () => {
    vi.useFakeTimers();
    const labels: string[] = [];
    const session = new EventEmitter() as EventEmitter & { userData: unknown };
    session.userData = { services: { sessionId: `blooper-vp-${++n}` } };
    const presence = startVoicedPresence({
      session: session as never,
      direct: { play: (_pcm, _vol, label) => (labels.push(label), true), stop: () => {} },
      mixerBusy: () => false,
      getClip: () => null,
      personaId: () => 'ferni',
      env: { VOICED_PRESENCE: 'on', ...ON, BLOOPER_SOUND_DIR: dir },
      rng: () => 0.1,
    });
    for (let i = 0; i < 5; i++) {
      session.emit(voice.AgentSessionEventTypes.AgentStateChanged, { newState: 'speaking' });
      session.emit(voice.AgentSessionEventTypes.AgentStateChanged, { newState: 'listening' });
    }
    vi.advanceTimersByTime(15_000);
    presence?.close();
    expect(labels).toEqual(['blooper:sneeze-81009.wav']);
  });
});
