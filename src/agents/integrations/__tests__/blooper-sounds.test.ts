/**
 * BLOOPER_SOUNDS: on a lucky call, one recorded sneeze or hiccup in a quiet
 * stretch, logged so Ferni says "oh, excuse me!" on the caller's next turn.
 * The clips come from a private folder (here a temp dir of generated WAVs).
 */
import { EventEmitter } from 'node:events';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { voice, llm } from '@livekit/agents';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const logged = vi.hoisted(() => [] as unknown[][]);
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const make = (): Record<string, unknown> => ({
    debug: () => undefined,
    info: (...args: unknown[]) => void logged.push(args),
    warn: (...args: unknown[]) => void logged.push(args),
    error: (...args: unknown[]) => void logged.push(args),
    trace: () => undefined,
    fatal: () => undefined,
    child: () => make(),
  });
  return { ...actual, createLogger: () => make(), getLogger: () => make() };
});

const { BLOOPER_EVERY_MS, forgetBloopers, startBlooper } = await import('../blooper-sounds.js');
const { startVoicedPresence } = await import('../voiced-presence.js');
const { quirkEvents, takeQuirks } = await import('../../../services/session/quirk-log.js');
const { quirkTurnNote } = await import('../../personas/quirk-note.js');
const { noteCrisisRisk, resetCrisisCallRisk } =
  await import('../../../services/safety/crisis-call-risk.js');
const { noteCallerWords, resetMinorCare } = await import('../../../utils/minor-care.js');
type BlooperDeps = import('../blooper-sounds.js').BlooperDeps;
type PresenceDeps = import('../presence-watcher.js').PresenceDeps;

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
let locked = '';
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'bloopers-'));
  mkdirSync(join(dir, 'bloopers'));
  writeFileSync(join(dir, 'bloopers', 'sneeze-81009.wav'), wav(300));
  writeFileSync(join(dir, 'bloopers', 'notes.wav'), wav(300)); // not a blooper: ignored
  locked = mkdtempSync(join(tmpdir(), 'bloopers-locked-'));
  mkdirSync(join(locked, 'bloopers'));
  writeFileSync(join(locked, 'bloopers', 'sneeze-1.wav'), wav(300));
  chmodSync(join(locked, 'bloopers', 'sneeze-1.wav'), 0o000);
});
afterAll(() => {
  chmodSync(join(locked, 'bloopers', 'sneeze-1.wav'), 0o600);
  rmSync(dir, { recursive: true, force: true });
  rmSync(locked, { recursive: true, force: true });
});

let n = 0;
const ids: string[] = [];
afterEach(() => {
  ids.splice(0).forEach((id) => takeQuirks(id));
  forgetBloopers();
  resetCrisisCallRisk();
  resetMinorCare();
  logged.length = 0;
  vi.useRealTimers();
});

const ON = { BLOOPER_SOUNDS: 'on', QUIRK_AWARENESS: 'on' };

interface Opts {
  luck?: number;
  user?: string;
  refuse?: boolean;
}

function deps(env: Record<string, string>, opts: Opts = {}) {
  const sessionId = `blooper-${++n}`;
  ids.push(sessionId);
  const played: string[] = [];
  const stops: number[] = [];
  let sound: Pick<PresenceDeps, 'play' | 'stop'> | undefined;
  const d: BlooperDeps = {
    watch: (s) => {
      sound = s;
      return () => undefined;
    },
    play: (_pcm, label) => !opts.refuse && (played.push(label), true),
    stop: () => void stops.push(Date.now()),
    sessionId: () => sessionId,
    userId: () => opts.user ?? `user-${n}`,
    personaId: () => 'ferni',
    env: { BLOOPER_SOUND_DIR: dir, ...env },
    rng: () => opts.luck ?? 0.1,
  };
  return { d, played, stops, sessionId, sound: () => sound };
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
    const unlucky = deps(ON, { luck: 0.5 });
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

  it('a refused play logs no quirk, so no "excuse me" for a sneeze nobody heard', () => {
    const c = deps(ON, { refuse: true });
    startBlooper(c.d);
    expect(c.sound()?.play(9000)).toBe(false);
    expect(quirkEvents(c.sessionId)).toEqual([]);
    const ctx = llm.ChatContext.empty();
    ctx.addMessage({ role: 'assistant', content: 'Take your time.' });
    expect(quirkTurnNote(c.sessionId, ctx, 'anyway', {}, ON)).not.toContain('excuse me');
  });

  it('one per caller in three days, across calls', () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const first = deps(ON, { user: 'u-same' });
    startBlooper(first.d);
    expect(first.sound()?.play(9000)).toBe(true);
    const again = deps(ON, { user: 'u-same' });
    startBlooper(again.d);
    expect(again.sound()?.play(9000)).toBe(false);
    const other = deps(ON, { user: 'u-other' });
    startBlooper(other.d);
    expect(other.sound()?.play(9000)).toBe(true);
    vi.setSystemTime(1_000_000 + BLOOPER_EVERY_MS + 1);
    const later = deps(ON, { user: 'u-same' });
    startBlooper(later.d);
    expect(later.sound()?.play(9000)).toBe(true);
    expect([again.played, quirkEvents(again.sessionId)]).toEqual([[], []]);
  });

  it('stop cuts the track only while its own 300 ms clip is still playing', () => {
    vi.useFakeTimers({ now: 5_000 });
    const during = deps(ON);
    startBlooper(during.d);
    during.sound()?.play(9000);
    vi.advanceTimersByTime(290);
    during.sound()?.stop();
    expect(during.stops).toHaveLength(1);
    const after = deps(ON);
    startBlooper(after.d);
    after.sound()?.play(9000);
    vi.advanceTimersByTime(310);
    after.sound()?.stop();
    expect(after.stops).toEqual([]);
  });

  it('an unreadable clip, or a path that is not a folder: silence, no throw, no path logged', () => {
    const unreadable = deps({ ...ON, BLOOPER_SOUND_DIR: locked });
    expect(() => startBlooper(unreadable.d)).not.toThrow();
    expect(unreadable.sound()).toBeUndefined();
    const file = join(dir, 'bloopers', 'notes.wav');
    const notDir = deps({ ...ON, BLOOPER_SOUND_DIR: file });
    expect(() => startBlooper(notDir.d)).not.toThrow();
    expect(notDir.sound()).toBeUndefined();
    const skips = logged.filter((args) => args.includes('BLOOPER_SOUNDS_SKIP'));
    expect(skips).toHaveLength(2);
    const all = JSON.stringify(logged);
    expect(all).not.toContain(locked);
    expect(all).not.toContain(dir);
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

  it('"bless you!" counts as asked, and never invites a made-up cause (VOICED_QUIRKS off)', () => {
    const c = deps(ON);
    startBlooper(c.d);
    c.sound()?.play(9000);
    const note = quirkTurnNote(c.sessionId, chat(), 'bless you!', {}, ON);
    expect(note).toContain('asking about it');
    expect(note).toContain("don't deny it or make up a cause");
    expect(note).not.toContain('say why');
  });

  it('not on a hard turn', () => {
    const c = deps(ON);
    startBlooper(c.d);
    c.sound()?.play(9000);
    const note = quirkTurnNote(c.sessionId, chat(), 'my dad passed away', { careful: true }, ON);
    expect(note).not.toContain('excuse me');
  });

  it('"did you just sneeze?": no note with the flag off (as before); "it wasn\'t" with it on', () => {
    const base = { QUIRK_AWARENESS: 'on', VOICED_QUIRKS: 'on' };
    const off = deps(base);
    expect(quirkTurnNote(off.sessionId, chat(), 'did you just sneeze?', {}, base)).toBe('');
    const env = { ...base, BLOOPER_SOUNDS: 'on' };
    const on = deps(env);
    expect(quirkTurnNote(on.sessionId, chat(), 'did you just sneeze?', {}, env)).toContain(
      "it wasn't"
    );
  });
});

describe('voiced presence starts it, and its holds apply', () => {
  /** A call with voiced presence up; the caller's `said` lines in its history. */
  function call(said: readonly string[] = [], busy = false) {
    vi.useFakeTimers();
    const sessionId = `blooper-vp-${++n}`;
    ids.push(sessionId);
    const labels: string[] = [];
    const history = llm.ChatContext.empty();
    for (const line of said) history.addMessage({ role: 'user', content: line });
    const session = new EventEmitter() as EventEmitter & { userData: unknown; history: unknown };
    session.userData = { userId: `vp-user-${n}`, services: { sessionId } };
    session.history = history;
    const presence = startVoicedPresence({
      session: session as never,
      direct: { play: (_pcm, _vol, label) => (labels.push(label), true), stop: () => {} },
      mixerBusy: () => busy,
      getClip: () => null,
      personaId: () => 'ferni',
      env: { VOICED_PRESENCE: 'on', ...ON, BLOOPER_SOUND_DIR: dir },
      rng: () => 0.1,
    });
    const quiet = (): string[] => {
      for (let i = 0; i < 5; i++) {
        session.emit(voice.AgentSessionEventTypes.AgentStateChanged, { newState: 'speaking' });
        session.emit(voice.AgentSessionEventTypes.AgentStateChanged, { newState: 'listening' });
      }
      vi.advanceTimersByTime(15_000);
      return labels;
    };
    return { sessionId, presence, quiet };
  }

  it('a quiet stretch on a lucky call plays the recorded sneeze', () => {
    const c = call(['work was fine', 'ok']);
    expect(c.quiet()).toEqual(['blooper:sneeze-81009.wav']);
    c.presence?.close();
  });

  it.each([
    ['hard news this turn', ['my dad died this morning']],
    ['hard news six turns back', ['my dad died this morning', 'ok', 'yeah', 'mm', 'sure', 'right']],
  ])('%s: nothing plays', (_, said) => {
    const c = call(said);
    expect(c.quiet()).toEqual([]);
    c.presence?.close();
  });

  it('crisis risk noted, or a minor-held call: nothing plays', () => {
    const crisis = call(['work was fine']);
    noteCrisisRisk(crisis.sessionId);
    expect(crisis.quiet()).toEqual([]);
    crisis.presence?.close();
    const minor = call(['work was fine']);
    noteCallerWords(minor.sessionId, "i'm 14", { env: { MINOR_CARE: 'on' } });
    expect(minor.quiet()).toEqual([]);
    minor.presence?.close();
  });

  it('another clip playing: nothing plays over it', () => {
    const c = call(['work was fine'], true);
    expect(c.quiet()).toEqual([]);
    c.presence?.close();
  });

  it('closed before the quiet: nothing plays', () => {
    const c = call(['work was fine']);
    c.presence?.close();
    expect(c.quiet()).toEqual([]);
  });
});
